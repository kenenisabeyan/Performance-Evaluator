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
import { isValidObjectId, sanitizeString } from '@/lib/validation';
import {
  validateTemplateStructure,
  ScoringValidationError,
} from '@/lib/evaluation/scoringEngine';

export async function GET(request, { params }) {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid template ID');
    }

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

    const template = await EvaluationTemplate.findById(id).lean();
    if (!template || !template.isActive) {
      return apiError(404, 'EvaluationTemplate not found');
    }

    if (!orgScope.isAdmin && template.status !== 'published') {
      return apiError(403, 'Only administrators may view unpublished templates');
    }

    return NextResponse.json(template);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request, { params }) {
  try {
    const auth = await requireAuth({ roles: ['admin'] });
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidObjectId(id)) {
      return apiError(400, 'Invalid template ID');
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return apiError(400, 'Invalid JSON request body');
    }

    const { lockVersion } = body || {};
    if (!Number.isInteger(lockVersion)) {
      return apiError(400, 'Integer lockVersion is required for optimistic concurrency');
    }

    await connectDB();

    const template = await EvaluationTemplate.findById(id);
    if (!template || !template.isActive) {
      return apiError(404, 'EvaluationTemplate not found');
    }

    if (template.status !== 'draft') {
      return apiError(409, 'Published or retired templates are immutable; clone a new draft version');
    }

    if (template.lockVersion !== lockVersion) {
      return apiError(409, 'Template was modified concurrently; refresh and retry');
    }

    const beforeSnapshot = {
      name: template.name,
      applicableCategories: template.applicableCategories,
      missingComponentPolicy: template.missingComponentPolicy,
    };

    if (body.name !== undefined) template.name = sanitizeString(body.name, 200);
    if (body.description !== undefined) template.description = sanitizeString(body.description, 1000);
    if (body.applicableCategories !== undefined) template.applicableCategories = body.applicableCategories;
    if (body.applicableEmploymentTypes !== undefined) {
      template.applicableEmploymentTypes = body.applicableEmploymentTypes;
    }
    if (body.applicableUnitTypes !== undefined) template.applicableUnitTypes = body.applicableUnitTypes;
    if (body.ratingScale !== undefined) template.ratingScale = body.ratingScale;
    if (body.components !== undefined) template.components = body.components;
    if (body.performanceBands !== undefined) template.performanceBands = body.performanceBands;
    if (body.missingComponentPolicy !== undefined) {
      template.missingComponentPolicy = body.missingComponentPolicy;
    }
    if (body.approvalChainTemplate !== undefined) {
      template.approvalChainTemplate = body.approvalChainTemplate;
    }

    try {
      validateTemplateStructure(template, { forPublish: false });
    } catch (err) {
      if (err instanceof ScoringValidationError) {
        return apiError(err.status, err.message, err.details);
      }
      throw err;
    }

    template.lockVersion += 1;
    await template.save();

    await recordAudit({
      actor: auth.user,
      action: 'EVALUATION_TEMPLATE_UPDATED',
      targetEntity: 'EvaluationTemplate',
      targetId: template._id,
      summary: `Updated draft EvaluationTemplate ${template.templateKey} v${template.version}`,
      changes: {
        before: beforeSnapshot,
        after: {
          name: template.name,
          applicableCategories: template.applicableCategories,
          missingComponentPolicy: template.missingComponentPolicy,
          lockVersion: template.lockVersion,
        },
      },
      correlationId: getCorrelationId(request),
    });

    return NextResponse.json(template);
  } catch (error) {
    return handleApiError(error);
  }
}
