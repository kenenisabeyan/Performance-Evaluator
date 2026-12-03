import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import EvaluationTemplate from '@/models/EvaluationTemplate';
import {
  apiError,
  handleApiError,
  requireAuth,
  resolveActorOrgScope,
} from '@/lib/authz';
import { recordAudit, getCorrelationId } from '@/lib/audit';
import { sanitizeString } from '@/lib/validation';
import {
  validateTemplateStructure,
  ScoringValidationError,
} from '@/lib/evaluation/scoringEngine';
import {
  buildPaginationMeta,
  parsePaginationParams,
} from '@/lib/evaluation/privacy';

export async function GET(request) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    await connectDB();

    const actor = auth.user;
    const orgScope = await resolveActorOrgScope(actor);
    const isUnitManager =
      actor.role === 'team-leader' ||
      orgScope.managedDepartmentIds.length > 0 ||
      orgScope.ledTeamIds.length > 0;

    if (!orgScope.isAdmin && !isUnitManager) {
      return apiError(403, 'Forbidden');
    }

    const { searchParams } = new URL(request.url);
    const { page, limit, skip } = parsePaginationParams(searchParams);
    const status = searchParams.get('status');
    const category = searchParams.get('category');

    const query = { isActive: true };

    if (!orgScope.isAdmin) {
      query.status = 'published';
    } else if (status) {
      if (!['draft', 'published', 'retired'].includes(status)) {
        return apiError(400, 'Invalid template status filter');
      }
      query.status = status;
    }

    if (category) {
      query.applicableCategories = category;
    }

    const [items, total] = await Promise.all([
      EvaluationTemplate.find(query)
        .select(
          'templateKey version name description applicableCategories applicableEmploymentTypes applicableUnitTypes status missingComponentPolicy components.componentKey components.label components.evaluationType components.weight components.enabled ratingScale.scaleType ratingScale.min ratingScale.max ratingScale.normalizationMode performanceBands approvalChainTemplate lockVersion publishedAt createdAt updatedAt'
        )
        .sort({ templateKey: 1, version: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      EvaluationTemplate.countDocuments(query),
    ]);

    return NextResponse.json({
      items,
      pagination: buildPaginationMeta(page, limit, total),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    let body;
    try {
      body = await request.json();
    } catch {
      return apiError(400, 'Invalid JSON request body');
    }

    const {
      templateKey,
      name,
      description,
      applicableCategories = [],
      applicableEmploymentTypes = [],
      applicableUnitTypes = [],
      ratingScale,
      components = [],
      performanceBands = [],
      missingComponentPolicy = 'fail_completeness',
      approvalChainTemplate = [],
    } = body || {};

    const cleanKey = sanitizeString(templateKey, 80).toUpperCase();
    const cleanName = sanitizeString(name, 200);
    if (!cleanKey || !cleanName) {
      return apiError(400, 'templateKey and name are required');
    }

    const candidate = {
      templateKey: cleanKey,
      name: cleanName,
      description: sanitizeString(description || '', 1000),
      applicableCategories: Array.isArray(applicableCategories) ? applicableCategories : [],
      applicableEmploymentTypes: Array.isArray(applicableEmploymentTypes)
        ? applicableEmploymentTypes
        : [],
      applicableUnitTypes: Array.isArray(applicableUnitTypes) ? applicableUnitTypes : [],
      ratingScale,
      components: Array.isArray(components) ? components : [],
      // Keep grading bands & approval chain unconfigured ([]) unless explicitly supplied
      performanceBands: Array.isArray(performanceBands) ? performanceBands : [],
      missingComponentPolicy,
      approvalChainTemplate: Array.isArray(approvalChainTemplate) ? approvalChainTemplate : [],
    };

    try {
      validateTemplateStructure(candidate, { forPublish: false });
    } catch (err) {
      if (err instanceof ScoringValidationError) {
        return apiError(err.status, err.message, err.details);
      }
      throw err;
    }

    await connectDB();

    const latest = await EvaluationTemplate.findOne({ templateKey: cleanKey })
      .sort({ version: -1 })
      .select('version')
      .lean();
    const nextVersion = (latest?.version || 0) + 1;

    const doc = new EvaluationTemplate({
      ...candidate,
      version: nextVersion,
      status: 'draft',
      createdBy: auth.user._id,
    });

    await doc.save();

    await recordAudit({
      actor: auth.user,
      action: 'EVALUATION_TEMPLATE_CREATED',
      targetEntity: 'EvaluationTemplate',
      targetId: doc._id,
      summary: `Created EvaluationTemplate ${doc.templateKey} v${doc.version}`,
      changes: {
        after: {
          templateKey: doc.templateKey,
          version: doc.version,
          status: doc.status,
          applicableCategories: doc.applicableCategories,
        },
      },
      correlationId: getCorrelationId(request),
    });

    return NextResponse.json(doc, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
