import { NextResponse } from 'next/server';
import path from 'node:path';
import connectDB from '@/lib/mongodb';
import EvaluationEvidence from '@/models/EvaluationEvidence';
import EvaluationAssignment from '@/models/EvaluationAssignment';
import Evaluation from '@/models/Evaluation';
import {
  apiError,
  assertEvaluationAssignmentScope,
  handleApiError,
  requireAuth,
  toIdString,
} from '@/lib/authz';
import { recordAudit, getCorrelationId } from '@/lib/audit';
import { isValidObjectId, sanitizeString } from '@/lib/validation';
import { sanitizeAuditContext } from '@/lib/evaluation/privacy';
import {
  EvidenceValidationError,
  MAX_ASSIGNMENT_EVIDENCE_COUNT,
  getEvidenceStorageProvider,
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
    const assignment = await EvaluationAssignment.findById(assignmentId).lean();
    if (!assignment || !assignment.isActive) {
      return apiError(404, 'EvaluationAssignment not found');
    }

    const scopeCheck = await assertEvaluationAssignmentScope(auth.user, assignment, 'view');
    if (!scopeCheck.ok) return scopeCheck.response;

    const actorId = toIdString(auth.user._id);
    const isAdmin = auth.user.role === 'admin';
    const isEvaluatee = toIdString(assignment.evaluatee) === actorId;

    const allEvidence = await EvaluationEvidence.find({
      evaluationAssignment: assignment._id,
      isActive: true,
    })
      .sort({ createdAt: -1 })
      .lean();

    let visible = allEvidence;
    if (isEvaluatee && !isAdmin) {
      // Evaluatees see strictly their own uploaded attachments (self/appeal), never peer/supervisor evidence
      visible = allEvidence.filter((ev) => toIdString(ev.uploadedBy) === actorId);
    }

    // Never expose internal storage filesystem paths or raw storageKey outside admin audit
    const safeItems = visible.map((ev) => ({
      _id: ev._id,
      cycle: ev.cycle,
      evaluationAssignment: ev.evaluationAssignment,
      evaluation: ev.evaluation,
      criterionKey: ev.criterionKey,
      uploadedBy: ev.uploadedBy,
      originalName: ev.originalName,
      mimeType: ev.mimeType,
      sizeBytes: ev.sizeBytes,
      sha256: ev.sha256,
      scanStatus: ev.scanStatus,
      scanEngine: ev.scanEngine,
      createdAt: ev.createdAt,
    }));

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

    const actorId = toIdString(auth.user._id);
    const isEvaluatee = toIdString(assignment.evaluatee) === actorId;
    const isRater = (assignment.raters || []).some(
      (r) => toIdString(r.evaluator) === actorId && r.status !== 'exempt'
    );
    if (!isEvaluatee && !isRater && auth.user.role !== 'admin') {
      return apiError(403, 'Only assigned raters, evaluatees, or admins may attach supporting evidence');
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

    const scanResult = await runMalwareScanHook(buffer, {
      mimeType: validated.mimeType,
      assignmentId: assignment._id,
    });

    provider = getEvidenceStorageProvider();
    storedKey = provider.buildStorageKey({
      assignmentId: toIdString(assignment._id),
      ext: validated.ext,
    });
    const stored = await provider.putObject({ storageKey: storedKey, buffer });

    const cleanName = sanitizeString(path.basename(file.name || `evidence.${validated.ext}`), 255) ||
      `evidence.${validated.ext}`;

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
