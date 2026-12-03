import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import EvaluationTemplate from '@/models/EvaluationTemplate';
import { apiError, handleApiError, requireAuth } from '@/lib/authz';
import { recordAudit, getCorrelationId } from '@/lib/audit';
import { isValidObjectId } from '@/lib/validation';
import {
  validateTemplateStructure,
  ScoringValidationError,
} from '@/lib/evaluation/scoringEngine';

export async function POST(request, { params }) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid template ID');
    }

    let body = {};
    try {
      body = await request.json();
    } catch {
      return apiError(400, 'Invalid JSON request body');
    }

    if (!Number.isInteger(body?.lockVersion)) {
      return apiError(400, 'Integer lockVersion is required');
    }

    await connectDB();

    const template = await EvaluationTemplate.findById(id);
    if (!template || !template.isActive) {
      return apiError(404, 'EvaluationTemplate not found');
    }

    if (template.status !== 'draft') {
      return apiError(409, `Template is already ${template.status}`);
    }

    if (template.lockVersion !== body.lockVersion) {
      return apiError(409, 'Template lockVersion conflict');
    }

    try {
      validateTemplateStructure(template, { forPublish: true });
    } catch (err) {
      if (err instanceof ScoringValidationError) {
        return apiError(err.status, err.message, err.details);
      }
      throw err;
    }

    template.status = 'published';
    template.publishedBy = auth.user._id;
    template.publishedAt = new Date();
    template.lockVersion += 1;

    await template.save();

    await recordAudit({
      actor: auth.user,
      action: 'EVALUATION_TEMPLATE_PUBLISHED',
      targetEntity: 'EvaluationTemplate',
      targetId: template._id,
      summary: `Published EvaluationTemplate ${template.templateKey} v${template.version}`,
      changes: {
        after: {
          templateKey: template.templateKey,
          version: template.version,
          status: template.status,
          hasPerformanceBands: (template.performanceBands || []).length > 0,
          hasApprovalChain: (template.approvalChainTemplate || []).length > 0,
        },
      },
      correlationId: getCorrelationId(request),
    });

    return NextResponse.json(template);
  } catch (error) {
    return handleApiError(error);
  }
}
