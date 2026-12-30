import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import EvaluationEvidence from '@/models/EvaluationEvidence';
import EvaluationAssignment from '@/models/EvaluationAssignment';
import Evaluation from '@/models/Evaluation';
import {
  apiError,
  assertEvaluationAssignmentScope,
  checkOrgSnapshotManagementScope,
  handleApiError,
  requireAuth,
  toIdString,
} from '@/lib/authz';
import { recordAudit, getCorrelationId } from '@/lib/audit';
import { isValidObjectId } from '@/lib/validation';
import {
  canActorAccessEvidenceBinary,
  sanitizeAuditContext,
} from '@/lib/evaluation/privacy';
import {
  EvidenceValidationError,
  getEvidenceStorageProvider,
  isEvidenceScanApproved,
} from '@/lib/storage/evidenceStorage';

export async function GET(request, { params }) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid evidence ID');
    }

    await connectDB();

    const evidence = await EvaluationEvidence.findById(id).lean();
    if (!evidence || !evidence.isActive) {
      return apiError(404, 'EvaluationEvidence not found');
    }

    const assignment = await EvaluationAssignment.findById(evidence.evaluationAssignment).lean();
    if (!assignment || !assignment.isActive) {
      return apiError(404, 'Parent EvaluationAssignment not found');
    }

    const mgmtScope = await checkOrgSnapshotManagementScope(auth.user, assignment.orgSnapshot, {
      effectiveSupervisorId: assignment.supervisorOverride?.supervisor,
    });
    const accessCheck = canActorAccessEvidenceBinary({
      evidence,
      actor: auth.user,
      assignment,
      mgmtScope,
    });
    if (!accessCheck.allowed) {
      return apiError(403, accessCheck.reason);
    }

    if (['quarantined', 'rejected'].includes(evidence.scanStatus)) {
      return apiError(422, 'Quarantined or rejected evidence files cannot be downloaded');
    }
    if (['upload_pending', 'pending', 'scan_pending', 'scan_failed'].includes(evidence.scanStatus)) {
      return apiError(422, 'Unscanned or scan-failed evidence files cannot be downloaded until malware scan passes');
    }
    if (!isEvidenceScanApproved(evidence.scanStatus)) {
      return apiError(422, 'Development-bypassed evidence cannot be downloaded in production without verified AV scan');
    }

    const provider = getEvidenceStorageProvider(evidence.storageProvider);
    const head = await provider.headObject({ storageKey: evidence.storageKey });
    if (!head.exists) {
      return apiError(404, 'Evidence binary object not found in private storage');
    }

    const { stream, sizeBytes } = await provider.getObjectStream({ storageKey: evidence.storageKey });

    await recordAudit({
      actor: auth.user,
      action: 'EVALUATION_EVIDENCE_ACCESSED',
      targetEntity: 'EvaluationEvidence',
      targetId: evidence._id,
      summary: `Streamed private evidence attachment (${evidence.originalName})`,
      changes: {
        orgContext: sanitizeAuditContext(assignment.orgSnapshot, assignment.cycle),
        after: { criterionKey: evidence.criterionKey },
      },
      correlationId: getCorrelationId(request),
    });

    const rawFileName = String(evidence.originalName || 'evidence').replace(/[\r\n]/g, '_');
    const asciiFallback =
      rawFileName
        .replace(/[^\x20-\x7E]/g, '_')
        .replace(/["\\;]/g, '_')
        .trim() || 'evidence';
    const utf8Encoded = encodeURIComponent(rawFileName);

    return new NextResponse(stream, {
      status: 200,
      headers: {
        'Content-Type': evidence.mimeType || 'application/octet-stream',
        'Content-Length': String(sizeBytes),
        'Content-Disposition': `attachment; filename="${asciiFallback}"; filename*=UTF-8''${utf8Encoded}`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store, private',
      },
    });
  } catch (error) {
    if (error instanceof EvidenceValidationError) {
      return apiError(error.status, error.message, error.details);
    }
    return handleApiError(error);
  }
}

export async function DELETE(request, { params }) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid evidence ID');
    }

    await connectDB();

    const evidence = await EvaluationEvidence.findById(id);
    if (!evidence || !evidence.isActive) {
      return apiError(404, 'EvaluationEvidence not found');
    }

    const assignment = await EvaluationAssignment.findById(evidence.evaluationAssignment).lean();
    if (!assignment || !assignment.isActive) {
      return apiError(404, 'Parent EvaluationAssignment not found');
    }

    const actorId = toIdString(auth.user._id);
    if (toIdString(evidence.uploadedBy) !== actorId && auth.user.role !== 'admin') {
      return apiError(403, 'Only the uploader or an administrator may archive evidence');
    }

    if (['finalized', 'appealed', 'appeal_resolved'].includes(assignment.overallStatus)) {
      return apiError(409, 'Evidence cannot be removed once the evaluation assignment is finalized');
    }

    if (evidence.evaluation) {
      const linkedEval = await Evaluation.findById(evidence.evaluation).lean();
      if (linkedEval && !['draft', 'revision_requested'].includes(linkedEval.status)) {
        return apiError(409, 'Evidence attached to a submitted or approved evaluation cannot be removed');
      }
    } else {
      const submittedRef = await Evaluation.findOne({
        evaluationAssignment: assignment._id,
        'criteria.evidenceIds': evidence._id,
        status: { $nin: ['draft', 'revision_requested'] },
        isActive: true,
        superseded: false,
      })
        .select('_id')
        .lean();
      if (submittedRef) {
        return apiError(409, 'Evidence referenced by a submitted or approved evaluation cannot be removed');
      }
    }

    // Soft-archive metadata (pre-hook preserves immutability against physical deleteOne)
    evidence.isActive = false;
    evidence.deletedBy = auth.user._id;
    evidence.deletedAt = new Date();
    await evidence.save();

    // Remove the unreferenced private binary so deleted draft uploads are not stranded
    await getEvidenceStorageProvider(evidence.storageProvider)
      .deleteObject({ storageKey: evidence.storageKey })
      .catch(() => {});

    await recordAudit({
      actor: auth.user,
      action: 'EVALUATION_EVIDENCE_DELETED',
      targetEntity: 'EvaluationEvidence',
      targetId: evidence._id,
      summary: `Archived private evidence attachment (${evidence.originalName})`,
      changes: {
        orgContext: sanitizeAuditContext(assignment.orgSnapshot, assignment.cycle),
        after: { isActive: false, criterionKey: evidence.criterionKey },
      },
      correlationId: getCorrelationId(request),
    });

    return NextResponse.json({ message: 'Evidence attachment archived', _id: evidence._id });
  } catch (error) {
    return handleApiError(error);
  }
}
