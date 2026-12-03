import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import EvaluationTemplate from '@/models/EvaluationTemplate';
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

    await connectDB();

    const source = await EvaluationTemplate.findById(id).lean();
    if (!source || !source.isActive) {
      return apiError(404, 'Source EvaluationTemplate not found');
    }

    const latest = await EvaluationTemplate.findOne({ templateKey: source.templateKey })
      .sort({ version: -1 })
      .select('version')
      .lean();
    const nextVersion = (latest?.version || 0) + 1;

    const cloned = new EvaluationTemplate({
      templateKey: source.templateKey,
      version: nextVersion,
      name: source.name,
      description: source.description,
      applicableCategories: source.applicableCategories || [],
      applicableEmploymentTypes: source.applicableEmploymentTypes || [],
      applicableUnitTypes: source.applicableUnitTypes || [],
      ratingScale: source.ratingScale,
      components: source.components || [],
      performanceBands: source.performanceBands || [],
      missingComponentPolicy: source.missingComponentPolicy,
      approvalChainTemplate: source.approvalChainTemplate || [],
      status: 'draft',
      createdBy: auth.user._id,
    });

    await cloned.save();

    await recordAudit({
      actor: auth.user,
      action: 'EVALUATION_TEMPLATE_CREATED',
      targetEntity: 'EvaluationTemplate',
      targetId: cloned._id,
      summary: `Cloned ${source.templateKey} v${source.version} -> v${cloned.version} (draft)`,
      changes: {
        after: {
          templateKey: cloned.templateKey,
          version: cloned.version,
          clonedFromId: source._id,
          clonedFromVersion: source.version,
        },
      },
      correlationId: getCorrelationId(request),
    });

    return NextResponse.json(cloned, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
