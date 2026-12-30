import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import EvaluationTemplate from '@/models/EvaluationTemplate';
import EvaluationCycle from '@/models/EvaluationCycle';
import { apiError, handleApiError, requireAuth } from '@/lib/authz';
import { recordAudit, getCorrelationId } from '@/lib/audit';
import { isValidObjectId } from '@/lib/validation';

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

    if (template.status !== 'published') {
      return apiError(
        409,
        `Only published templates can be retired (current status: "${template.status}")`
      );
    }

    if (template.lockVersion !== body.lockVersion) {
      return apiError(409, 'Template lockVersion conflict');
    }

    const unlaunchedBinding = await EvaluationCycle.exists({
      isActive: true,
      status: { $in: ['draft', 'scheduled'] },
      'templateBindings.templateId': template._id,
    });
    if (unlaunchedBinding) {
      return apiError(
        409,
        'Cannot retire a template while an unlaunched draft or scheduled cycle explicitly binds to it'
      );
    }

    template.status = 'retired';
    template.retiredAt = new Date();
    template.lockVersion += 1;

    await template.save();

    await recordAudit({
      actor: auth.user,
      action: 'EVALUATION_TEMPLATE_RETIRED',
      targetEntity: 'EvaluationTemplate',
      targetId: template._id,
      summary: `Retired EvaluationTemplate ${template.templateKey} v${template.version}`,
      changes: {
        before: { status: 'published' },
        after: {
          templateKey: template.templateKey,
          version: template.version,
          status: template.status,
          retiredAt: template.retiredAt,
        },
      },
      correlationId: getCorrelationId(request),
    });

    return NextResponse.json(template);
  } catch (error) {
    return handleApiError(error);
  }
}

