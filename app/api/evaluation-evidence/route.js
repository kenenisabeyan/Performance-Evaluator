import { NextResponse } from 'next/server';
import path from 'node:path';
import connectDB from '@/lib/mongodb';
import EvaluationEvidence from '@/models/EvaluationEvidence';
import EvaluationAssignment from '@/models/EvaluationAssignment';
import Evaluation from '@/models/Evaluation';
import EvaluationCycle from '@/models/EvaluationCycle';
import {
  apiError,
  assertEvaluationAssignmentScope,
  checkOrgSnapshotManagementScope,
  handleApiError,
  requireAuth,
  toIdString,
} from '@/lib/authz';
import { recordAudit, getCorrelationId } from '@/lib/audit';
import { isValidObjectId, sanitizeString } from '@/lib/validation';
import {
  filterAndRedactEvidenceForActor,
  sanitizeAuditContext,
} from '@/lib/evaluation/privacy';
import {
  EvidenceValidationError,
  MAX_ASSIGNMENT_EVIDENCE_COUNT,
  buildQuarantineStorageKey,
  getEvidenceStorageProvider,
  isEvidenceScanApproved,
  runMalwareScanHook,
  validateEvidenceBuffer,
} from '@/lib/storage/evidenceStorage';

/**
 * Lists authorized evidence metadata for an EvaluationAssignment.
 * Strictly blocks evaluatees from seeing peer-uploaded evidence records (DEC-03 / THREAT-08).
 */
export async function GET(request) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const assignmentId = searchParams.get('assignmentId');
    if (!isValidObjectId(String(assignmentId || ''))) {
      return apiError(400, 'Valid assignmentId is required');
    }

    await connectDB();
    const assignment = await EvaluationAssignment.findById(assignmentId)
      .populate('cycle', 'visibilityPolicy')
      .lean();
    if (!assignment || !assignment.isActive) {
      return apiError(404, 'EvaluationAssignment not found');
    }

    const scopeCheck = await assertEvaluationAssignmentScope(auth.user, assignment, 'view');
    if (!scopeCheck.ok) return scopeCheck.response;

    const mgmtScope = await checkOrgSnapshotManagementScope(auth.user, assignment.orgSnapshot, {
      effectiveSupervisorId: assignment.supervisorOverride?.supervisor,
    });

    const allEvidence = await EvaluationEvidence.find({
      evaluationAssignment: assignment._id,
      isActive: true,
    })
      .sort({ createdAt: -1 })
      .lean();

    // Server-side evidence visibility matrix (F-04D-01): blocks peer-rater metadata enumeration
    // and enforces peer anonymity protections before returning any item or count.
    const safeItems = filterAndRedactEvidenceForActor({
      evidenceDocs: allEvidence,
      assignment,
      actor: auth.user,
      mgmtScope,
      visibilityPolicy: assignment.cycle?.visibilityPolicy || {},
    });

    return NextResponse.json({ items: safeItems });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request) {
  let provider;
  let storedKey = null;
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    let formData;
    try {
      formData = await request.formData();
    } catch {
      return apiError(400, 'Multipart form-data payload is required');
    }

    const file = formData.get('file');
    const assignmentId = String(formData.get('assignmentId') || '');
    const evaluationId = formData.get('evaluationId') ? String(formData.get('evaluationId')) : null;
    const criterionKey = sanitizeString(String(formData.get('criterionKey') || ''), 100);

    if (!isValidObjectId(assignmentId) || !criterionKey) {
      return apiError(400, 'Valid assignmentId and criterionKey are required');
    }
    if (evaluationId && !isValidObjectId(evaluationId)) {
      return apiError(400, 'Invalid evaluationId format');
    }
    if (!file || typeof file.arrayBuffer !== 'function') {
      return apiError(400, 'File upload field "file" is required');
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const validated = validateEvidenceBuffer(file, buffer);

    await connectDB();

    const assignment = await EvaluationAssignment.findById(assignmentId).lean();
    if (!assignment || !assignment.isActive) {
      return apiError(404, 'EvaluationAssignment not found');
    }

    const cycle = await EvaluationCycle.findById(assignment.cycle)
      .select('status isActive appealConfig')
      .lean();
    if (!cycle || !cycle.isActive || ['closed', 'archived'].includes(cycle.status)) {
      return apiError(409, 'Cannot upload evidence when the evaluation cycle is closed or archived');
    }

    const actorId = toIdString(auth.user._id);
    const isEvaluatee = toIdString(assignment.evaluatee) === actorId;
    const isRater = (assignment.raters || []).some(
      (r) => toIdString(r.evaluator) === actorId && r.status !== 'exempt'
    );
    if (!isEvaluatee && !isRater && auth.user.role !== 'admin') {
      return apiError(403, 'Only assigned raters, evaluatees, or admins may attach supporting evidence');
    }

    if (['appealed', 'appeal_resolved', 'exempt'].includes(assignment.overallStatus)) {
      return apiError(
        409,
        `Cannot upload evidence while assignment is in "${assignment.overallStatus}" status`
      );
    }

    if (['approved', 'finalized'].includes(assignment.overallStatus)) {
      const canUploadAppealEvidence =
        assignment.overallStatus === 'finalized' &&
        isEvaluatee &&
        Boolean(cycle.appealConfig?.enabled) &&
        (!assignment.appeal?.status || assignment.appeal.status === 'none');
      if (!canUploadAppealEvidence) {
        return apiError(
          409,
          `Cannot upload evidence after assignment is ${assignment.overallStatus}`
        );
      }
      const finalizedAt = assignment.finalScoreSummary?.calculatedAt
        ? new Date(assignment.finalScoreSummary.calculatedAt)
        : null;
      if (finalizedAt && Number.isInteger(cycle.appealConfig?.windowDays)) {
        const deadlineMs =
          finalizedAt.getTime() + cycle.appealConfig.windowDays * 24 * 60 * 60 * 1000;
        if (Date.now() > deadlineMs) {
          return apiError(409, 'Appeal evidence upload window has expired');
        }
      }
    }

    if (evaluationId) {
      const evDoc = await Evaluation.findById(evaluationId).lean();
      if (
        !evDoc ||
        !evDoc.isActive ||
        toIdString(evDoc.evaluationAssignment) !== toIdString(assignment._id)
      ) {
        return apiError(404, 'Linked Evaluation not found for this assignment');
      }
      if (!['draft', 'revision_requested'].includes(evDoc.status)) {
        return apiError(409, 'Cannot attach evidence to an already submitted or finalized evaluation');
      }
      if (toIdString(evDoc.evaluator) !== actorId && auth.user.role !== 'admin') {
        return apiError(403, 'You can only attach evidence to your own evaluation draft');
      }
    }

    const existingCount = await EvaluationEvidence.countDocuments({
      evaluationAssignment: assignment._id,
      isActive: true,
    });
    if (existingCount >= MAX_ASSIGNMENT_EVIDENCE_COUNT) {
      return apiError(422, `Maximum evidence file quota (${MAX_ASSIGNMENT_EVIDENCE_COUNT}) reached for this assignment`);
    }

    let scanResult;
    try {
      scanResult = await runMalwareScanHook(buffer, {
        mimeType: validated.mimeType,
        assignmentId: assignment._id,
      });
    } catch (scanErr) {
      await recordAudit({
        actor: auth.user,
        action: 'EVALUATION_EVIDENCE_SCAN_FAILED',
        targetEntity: 'EvaluationAssignment',
        targetId: assignment._id,
        summary: 'Malware scan failed; evidence upload aborted before storage write',
        changes: {
          orgContext: sanitizeAuditContext(assignment.orgSnapshot, assignment.cycle),
          after: {
            criterionKey,
            mimeType: validated.mimeType,
            sizeBytes: validated.sizeBytes,
            sha256: validated.sha256,
            scanStatus: 'scan_failed',
            reason: String(scanErr?.message || 'Scan error').slice(0, 200),
          },
        },
        correlationId: getCorrelationId(request),
      }).catch(() => {});
      throw scanErr;
    }

    const cleanName =
      sanitizeString(path.basename(file.name || `evidence.${validated.ext}`), 255) ||
      `evidence.${validated.ext}`;

    if (scanResult.scanStatus === 'quarantined' || scanResult.scanStatus === 'rejected') {
      const retainQuarantine =
        String(process.env.EVIDENCE_QUARANTINE_RETENTION || '').toLowerCase() === 'true';
      let quarantineRetained = false;

      if (retainQuarantine) {
        provider = getEvidenceStorageProvider();
        const quarantineKey = buildQuarantineStorageKey({
          assignmentId: toIdString(assignment._id),
          ext: validated.ext,
        });
        storedKey = quarantineKey;
        await provider.putObject({ storageKey: quarantineKey, buffer });
        await EvaluationEvidence.create({
          cycle: assignment.cycle,
          evaluationAssignment: assignment._id,
          evaluation: evaluationId || null,
          criterionKey,
          uploadedBy: auth.user._id,
          originalName: cleanName,
          storageProvider: provider.providerName || 'local_private',
          storageKey: quarantineKey,
          mimeType: validated.mimeType,
          sizeBytes: validated.sizeBytes,
          sha256: validated.sha256,
          scanStatus: scanResult.scanStatus,
          scanEngine: scanResult.scanEngine,
          scannedAt: scanResult.scannedAt,
          isActive: false,
          deletedBy: auth.user._id,
          deletedAt: new Date(),
        });
        quarantineRetained = true;
      }

      await recordAudit({
        actor: auth.user,
        action: 'EVALUATION_EVIDENCE_QUARANTINED',
        targetEntity: 'EvaluationAssignment',
        targetId: assignment._id,
        summary: `Rejected infected/quarantined evidence upload (${validated.mimeType}, ${validated.sizeBytes}B)`,
        changes: {
          orgContext: sanitizeAuditContext(assignment.orgSnapshot, assignment.cycle),
          after: {
            criterionKey,
            mimeType: validated.mimeType,
            sizeBytes: validated.sizeBytes,
            sha256: validated.sha256,
            scanStatus: scanResult.scanStatus,
            scanEngine: scanResult.scanEngine,
            quarantineRetained,
          },
        },
        correlationId: getCorrelationId(request),
      }).catch(() => {});

      return apiError(422, 'Uploaded evidence rejected: file failed malware security scan');
    }

    if (!isEvidenceScanApproved(scanResult.scanStatus)) {
      return apiError(422, 'Uploaded evidence did not pass required security scan verification');
    }

    provider = getEvidenceStorageProvider();
    storedKey = provider.buildStorageKey({
      assignmentId: toIdString(assignment._id),
      ext: validated.ext,
    });
    const stored = await provider.putObject({ storageKey: storedKey, buffer });

    const doc = new EvaluationEvidence({
      cycle: assignment.cycle,
      evaluationAssignment: assignment._id,
      evaluation: evaluationId || null,
      criterionKey,
      uploadedBy: auth.user._id,
      originalName: cleanName,
      storageProvider: stored.storageProvider,
      storageKey: stored.storageKey,
      mimeType: validated.mimeType,
      sizeBytes: validated.sizeBytes,
      sha256: validated.sha256,
      scanStatus: scanResult.scanStatus,
      scanEngine: scanResult.scanEngine,
      scannedAt: scanResult.scannedAt,
    });
    await doc.save();

    await recordAudit({
      actor: auth.user,
      action: 'EVALUATION_EVIDENCE_UPLOADED',
      targetEntity: 'EvaluationEvidence',
      targetId: doc._id,
      summary: `Uploaded private evidence attachment (${validated.mimeType}, ${validated.sizeBytes}B)`,
      changes: {
        orgContext: sanitizeAuditContext(assignment.orgSnapshot, assignment.cycle),
        after: {
          assignmentId: assignment._id,
          criterionKey,
          mimeType: validated.mimeType,
          sizeBytes: validated.sizeBytes,
          scanStatus: doc.scanStatus,
        },
      },
      correlationId: getCorrelationId(request),
    });

    return NextResponse.json(
      {
        _id: doc._id,
        cycle: doc.cycle,
        evaluationAssignment: doc.evaluationAssignment,
        evaluation: doc.evaluation,
        criterionKey: doc.criterionKey,
        uploadedBy: doc.uploadedBy,
        originalName: doc.originalName,
        mimeType: doc.mimeType,
        sizeBytes: doc.sizeBytes,
        sha256: doc.sha256,
        scanStatus: doc.scanStatus,
        scanEngine: doc.scanEngine,
        createdAt: doc.createdAt,
      },
      { status: 201 }
    );
  } catch (error) {
    if (provider && storedKey) {
      // Compensating storage cleanup so failed DB persistence never orphans blobs (NFR-AVL-02)
      await provider.deleteObject({ storageKey: storedKey });
    }
    if (error instanceof EvidenceValidationError) {
      return apiError(error.status, error.message, error.details);
    }
    return handleApiError(error);
  }
}
