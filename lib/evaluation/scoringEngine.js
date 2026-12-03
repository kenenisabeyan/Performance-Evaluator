export const ENGINE_VERSION = '2.0.0';

export class ScoringValidationError extends Error {
  constructor(message, details = undefined, status = 422) {
    super(message);
    this.name = 'ScoringValidationError';
    this.status = status;
    this.details = details;
  }
}

/**
 * Deterministic half-up decimal rounding resilient to IEEE-754 binary artifacts
 * (e.g., roundHalfUp(1.005, 2) === 1.01).
 */
export function roundHalfUp(value, precision = 2) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ScoringValidationError('Score value must be a finite number');
  }
  const decimals = Number.isInteger(precision) ? Math.min(Math.max(precision, 0), 6) : 2;
  const sign = value < 0 ? -1 : 1;
  const abs = Math.abs(value);
  const shifted = Number(`${abs}e+${decimals}`);
  const rounded = Number.isFinite(shifted)
    ? Math.round(shifted)
    : Math.round(abs * 10 ** decimals);
  const result = Number(`${rounded}e-${decimals}`);
  return sign * (Number.isFinite(result) ? result : rounded / 10 ** decimals);
}

function collectFixedCriteria(component) {
  const list = [];
  for (const section of component.sections || []) {
    for (const criterion of section.criteria || []) {
      list.push({
        criterionKey: criterion.criterionKey,
        sectionKey: section.sectionKey,
        title: criterion.title,
        weight: Number(criterion.weight),
        requiresEvidence: Boolean(criterion.requiresEvidence),
      });
    }
  }
  return list;
}

/**
 * Validates template mathematical invariants prior to saving or publishing.
 * Leaves performanceBands and approvalChainTemplate optional/unconfigured when empty (DEC-07, COR-09).
 */
export function validateTemplateStructure(template, { forPublish = false } = {}) {
  const errors = [];

  if (!template?.ratingScale) {
    errors.push('ratingScale is required');
  } else {
    const { min, max, step, scaleType, normalizationMode } = template.ratingScale;
    if (typeof min !== 'number' || typeof max !== 'number' || max <= min) {
      errors.push('ratingScale max must be greater than min');
    }
    if (scaleType === 'discrete_likert' && (typeof step !== 'number' || step <= 0)) {
      errors.push('discrete_likert ratingScale requires positive step');
    }
    if (!['proportional_max', 'zero_anchored_range', 'percentage'].includes(normalizationMode)) {
      errors.push('Invalid ratingScale normalizationMode');
    }
    if (normalizationMode === 'proportional_max' && max <= 0) {
      errors.push('proportional_max normalization requires ratingScale.max > 0');
    }
    if (normalizationMode === 'percentage' && (min < 0 || max > 100)) {
      errors.push('percentage normalization requires ratingScale within [0, 100]');
    }
  }

  const components = Array.isArray(template?.components) ? template.components : [];
  if (forPublish && components.length === 0) {
    errors.push('At least one component is required to publish a template');
  }

  const seenCompKeys = new Set();
  let activeComponentWeightSum = 0;

  for (const comp of components) {
    if (!comp.componentKey) {
      errors.push('Each component requires componentKey');
      continue;
    }
    if (seenCompKeys.has(comp.componentKey)) {
      errors.push(`Duplicate componentKey "${comp.componentKey}"`);
    }
    seenCompKeys.add(comp.componentKey);

    const isEnabled = comp.enabled !== false && comp.evaluationType !== 'external_import';
    if (comp.enabled === true || isEnabled) {
      activeComponentWeightSum += Number(comp.weight || 0);
    }

    if (comp.ratingScale) {
      const { min, max, normalizationMode } = comp.ratingScale;
      if (max <= min) {
        errors.push(`Component "${comp.componentKey}" ratingScale max must be greater than min`);
      }
      if (normalizationMode === 'proportional_max' && max <= 0) {
        errors.push(`Component "${comp.componentKey}" proportional_max requires max > 0`);
      }
    }

    const fixedCriteria = collectFixedCriteria(comp);
    const seenCritKeys = new Set();
    let fixedWeightSum = 0;
    for (const c of fixedCriteria) {
      if (!c.criterionKey) {
        errors.push(`Component "${comp.componentKey}" has criterion missing criterionKey`);
      } else if (seenCritKeys.has(c.criterionKey)) {
        errors.push(`Component "${comp.componentKey}" has duplicate criterionKey "${c.criterionKey}"`);
      }
      seenCritKeys.add(c.criterionKey);
      fixedWeightSum += Number(c.weight || 0);
    }

    const goalAllowance = comp.allowCustomGoals ? Number(comp.maxCustomGoalWeight || 0) : 0;
    if (comp.allowCustomGoals && goalAllowance <= 0) {
      errors.push(`Component "${comp.componentKey}" with allowCustomGoals requires maxCustomGoalWeight > 0`);
    }

    if (forPublish && (comp.enabled === true || isEnabled)) {
      const totalCompCritWeight = roundHalfUp(fixedWeightSum + goalAllowance, 4);
      if (Math.abs(totalCompCritWeight - 100) > 1e-4) {
        errors.push(
          `Component "${comp.componentKey}" fixed criteria (${fixedWeightSum}%) + custom goal allowance (${goalAllowance}%) must equal 100%`
        );
      }
    }
  }

  if (forPublish && Math.abs(roundHalfUp(activeComponentWeightSum, 4) - 100) > 1e-4) {
    errors.push(`Enabled component weights must sum to 100% (got ${activeComponentWeightSum}%)`);
  }

  // Only validate performanceBands when configured; empty [] is valid per DEC-07 / COR-03
  const bands = Array.isArray(template?.performanceBands) ? template.performanceBands : [];
  if (bands.length > 0) {
    const sorted = [...bands].sort((a, b) => a.minScore - b.minScore);
    if (sorted[0].minScore !== 0) {
      errors.push('Configured performanceBands must start at 0');
    }
    if (sorted[sorted.length - 1].maxScore !== 100) {
      errors.push('Configured performanceBands must end at 100');
    }
    for (let i = 0; i < sorted.length; i++) {
      if (sorted[i].maxScore < sorted[i].minScore) {
        errors.push(`Performance band "${sorted[i].code}" has maxScore < minScore`);
      }
      if (i > 0 && sorted[i].minScore <= sorted[i - 1].maxScore) {
        errors.push(`Performance bands "${sorted[i - 1].code}" and "${sorted[i].code}" overlap`);
      }
    }
  }

  if (errors.length > 0) {
    throw new ScoringValidationError('Template validation failed', errors, 422);
  }
  return true;
}

/**
 * Normalizes a validated raw rating onto [0, 100] using template/component scale configuration.
 */
export function normalizeRawRating(rawRating, scale) {
  if (typeof rawRating !== 'number' || !Number.isFinite(rawRating)) {
    throw new ScoringValidationError('rawRating must be a finite number');
  }
  if (!scale || typeof scale.min !== 'number' || typeof scale.max !== 'number') {
    throw new ScoringValidationError('Valid ratingScale is required');
  }
  if (rawRating < scale.min || rawRating > scale.max) {
    throw new ScoringValidationError(
      `rawRating (${rawRating}) must be within [${scale.min}, ${scale.max}]`
    );
  }

  if (scale.scaleType === 'discrete_likert' && scale.step > 0) {
    const steps = (rawRating - scale.min) / scale.step;
    if (Math.abs(steps - Math.round(steps)) > 1e-6) {
      throw new ScoringValidationError(
        `rawRating (${rawRating}) does not align with step ${scale.step} from min ${scale.min}`
      );
    }
  }

  let normalized;
  switch (scale.normalizationMode) {
    case 'proportional_max':
      if (scale.max <= 0) throw new ScoringValidationError('scale.max must be > 0');
      normalized = (rawRating / scale.max) * 100;
      break;
    case 'zero_anchored_range': {
      const span = scale.max - scale.min;
      if (span <= 0) throw new ScoringValidationError('scale.max must exceed scale.min');
      normalized = ((rawRating - scale.min) / span) * 100;
      break;
    }
    case 'percentage':
      normalized = rawRating;
      break;
    default:
      throw new ScoringValidationError(`Unsupported normalizationMode: ${scale.normalizationMode}`);
  }

  return roundHalfUp(normalized, 6);
}

/**
 * Resolves a performance band only when bands are explicitly configured (DEC-07).
 * Returns null if unconfigured.
 */
export function resolvePerformanceBand(compositeScore, performanceBands = []) {
  if (!Array.isArray(performanceBands) || performanceBands.length === 0) {
    return null;
  }
  const sorted = [...performanceBands].sort((a, b) => a.minScore - b.minScore);
  for (let i = 0; i < sorted.length; i++) {
    const band = sorted[i];
    const isLast = i === sorted.length - 1;
    const inLower = compositeScore >= band.minScore;
    const inUpper = isLast
      ? compositeScore <= band.maxScore
      : compositeScore < (sorted[i + 1]?.minScore ?? band.maxScore);
    if (inLower && (compositeScore <= band.maxScore || inUpper)) {
      return band.label;
    }
  }
  return null;
}

/**
 * Authoritatively scores a single component evaluation against a frozen templateSnapshot
 * and approved customGoals (ignoring any client-supplied weights).
 */
export function scoreComponentSubmission({
  templateSnapshot,
  componentKey,
  customGoals = [],
  responses = [],
  allowPartialDraft = false,
}) {
  const component = (templateSnapshot?.components || []).find(
    (c) => c.componentKey === componentKey
  );
  if (!component) {
    throw new ScoringValidationError(`Component "${componentKey}" not found in templateSnapshot`);
  }

  const scale = component.ratingScale || templateSnapshot.ratingScale;
  const precision = scale?.roundingPrecision ?? 2;

  const authoritativeCriteria = [...collectFixedCriteria(component)];
  if (component.allowCustomGoals) {
    const approvedGoals = (customGoals || []).filter(
      (g) => g.componentKey === componentKey && ['approved', 'locked'].includes(g.status)
    );
    const goalWeightSum = roundHalfUp(
      approvedGoals.reduce((acc, g) => acc + Number(g.weight || 0), 0),
      4
    );
    if (!allowPartialDraft && Math.abs(goalWeightSum - Number(component.maxCustomGoalWeight || 0)) > 1e-4) {
      throw new ScoringValidationError(
        `Approved custom goals weight (${goalWeightSum}%) must match component custom goal allowance (${component.maxCustomGoalWeight}%)`
      );
    }
    for (const g of approvedGoals) {
      authoritativeCriteria.push({
        criterionKey: g.goalId,
        sectionKey: 'custom_goals',
        title: g.title,
        weight: Number(g.weight),
        requiresEvidence: false,
      });
    }
  }

  const responseByKey = new Map();
  for (const r of responses || []) {
    if (!r?.criterionKey) {
      throw new ScoringValidationError('Each response item must specify criterionKey');
    }
    if (r.weight !== undefined) {
      // Never trust client-supplied weight discrepancies
      const def = authoritativeCriteria.find((c) => c.criterionKey === r.criterionKey);
      if (def && Math.abs(Number(r.weight) - def.weight) > 1e-4) {
        throw new ScoringValidationError(
          `Client-supplied weight for "${r.criterionKey}" does not match template authority`
        );
      }
    }
    if (responseByKey.has(r.criterionKey)) {
      throw new ScoringValidationError(`Duplicate response for criterionKey "${r.criterionKey}"`);
    }
    responseByKey.set(r.criterionKey, r);
  }

  for (const key of responseByKey.keys()) {
    if (!authoritativeCriteria.some((c) => c.criterionKey === key)) {
      throw new ScoringValidationError(`Unknown criterionKey "${key}" for component "${componentKey}"`);
    }
  }

  const scoredCriteria = [];
  let weightedSum6 = 0;
  let scoredWeightSum = 0;

  for (const def of authoritativeCriteria) {
    const resp = responseByKey.get(def.criterionKey);
    const hasRating = resp && resp.rawRating !== undefined && resp.rawRating !== null;

    if (!hasRating) {
      if (!allowPartialDraft) {
        throw new ScoringValidationError(`Missing required rating for criterion "${def.criterionKey}"`);
      }
      scoredCriteria.push({
        criterionKey: def.criterionKey,
        sectionKey: def.sectionKey,
        criterion: def.title,
        weight: def.weight,
        rawRating: null,
        normalizedScore: null,
        score: null,
        comment: resp?.comment || '',
        evidenceIds: Array.isArray(resp?.evidenceIds) ? resp.evidenceIds : [],
      });
      continue;
    }

    if (
      !allowPartialDraft &&
      def.requiresEvidence &&
      (!Array.isArray(resp.evidenceIds) || resp.evidenceIds.length === 0)
    ) {
      throw new ScoringValidationError(
        `Supporting evidence attachment is required for criterion "${def.criterionKey}"`
      );
    }

    const norm6 = normalizeRawRating(Number(resp.rawRating), scale);
    const roundedCritNorm = roundHalfUp(norm6, precision);
    weightedSum6 = roundHalfUp(weightedSum6 + (norm6 * def.weight) / 100, 6);
    scoredWeightSum = roundHalfUp(scoredWeightSum + def.weight, 4);

    scoredCriteria.push({
      criterionKey: def.criterionKey,
      sectionKey: def.sectionKey,
      criterion: def.title,
      weight: def.weight,
      rawRating: Number(resp.rawRating),
      normalizedScore: roundedCritNorm,
      score: roundedCritNorm,
      comment: resp.comment || '',
      evidenceIds: Array.isArray(resp.evidenceIds) ? resp.evidenceIds : [],
    });
  }

  const overallScore =
    allowPartialDraft && scoredWeightSum === 0
      ? null
      : allowPartialDraft && scoredWeightSum > 0
      ? roundHalfUp((weightedSum6 / scoredWeightSum) * 100, precision)
      : roundHalfUp(weightedSum6, precision);

  return {
    criteria: scoredCriteria,
    overallScore,
    componentWeight: component.weight,
    scaleUsed: scale,
    criterionDefinitions: authoritativeCriteria,
    engineVersion: ENGINE_VERSION,
  };
}

/**
 * Computes the final reproducible composite score across component evaluations.
 */
export function computeCompositeScore({
  templateSnapshot,
  evaluations = [],
  exemptComponentKeys = [],
}) {
  const precision = templateSnapshot?.ratingScale?.roundingPrecision ?? 2;
  const policy = templateSnapshot?.missingComponentPolicy || 'fail_completeness';
  const exemptSet = new Set(exemptComponentKeys);

  const enabledComponents = (templateSnapshot?.components || []).filter(
    (c) => c.enabled !== false && (c.enabled === true || c.evaluationType !== 'external_import')
  );

  const evalsByComponent = new Map();
  for (const ev of evaluations) {
    if (!['approved', 'finalized'].includes(ev.status) || ev.isActive === false || ev.superseded) {
      continue;
    }
    const list = evalsByComponent.get(ev.componentKey) || [];
    list.push(ev);
    evalsByComponent.set(ev.componentKey, list);
  }

  const componentScores = [];
  let activeWeightSum = 0;
  let weightedTotal6 = 0;

  for (const comp of enabledComponents) {
    const compEvals = evalsByComponent.get(comp.componentKey) || [];
    const isExempt = exemptSet.has(comp.componentKey);

    if (compEvals.length === 0) {
      if (policy === 'fail_completeness' && comp.required && !isExempt) {
        throw new ScoringValidationError(
          `Cannot compute composite score: required component "${comp.componentKey}" has no approved evaluation`
        );
      }
      componentScores.push({
        componentKey: comp.componentKey,
        rawAverage: null,
        normalizedScore: policy === 'zero_fill' && !isExempt ? 0 : null,
        weight: comp.weight,
        weightedContribution: 0,
        count: 0,
        status: isExempt ? 'exempt' : policy === 'zero_fill' ? 'zero_filled' : 'missing',
        includedEvaluationIds: [],
      });
      if (policy === 'zero_fill' && !isExempt) {
        activeWeightSum += comp.weight;
      }
      continue;
    }

    if (comp.minRaters !== null && comp.minRaters !== undefined && compEvals.length < comp.minRaters && !isExempt) {
      if (policy === 'fail_completeness') {
        throw new ScoringValidationError(
          `Component "${comp.componentKey}" requires at least ${comp.minRaters} approved evaluation(s); found ${compEvals.length}`
        );
      }
    }

    const avg6 = roundHalfUp(
      compEvals.reduce((sum, ev) => sum + Number(ev.overallScore || 0), 0) / compEvals.length,
      6
    );
    const normScore = roundHalfUp(avg6, precision);
    const contrib6 = roundHalfUp((avg6 * comp.weight) / 100, 6);

    activeWeightSum += comp.weight;
    weightedTotal6 = roundHalfUp(weightedTotal6 + contrib6, 6);

    componentScores.push({
      componentKey: comp.componentKey,
      rawAverage: normScore,
      normalizedScore: normScore,
      weight: comp.weight,
      weightedContribution: roundHalfUp(contrib6, precision),
      count: compEvals.length,
      status: 'scored',
      includedEvaluationIds: compEvals.map((e) => e._id),
    });
  }

  let compositeScore;
  if (policy === 'renormalize') {
    if (activeWeightSum <= 0) {
      throw new ScoringValidationError('No scored components available to renormalize composite score');
    }
    compositeScore = roundHalfUp((weightedTotal6 / activeWeightSum) * 100, precision);
    for (const cs of componentScores) {
      if (cs.status === 'scored') {
        cs.weightedContribution = roundHalfUp(
          (cs.normalizedScore * (cs.weight / activeWeightSum)),
          precision
        );
      }
    }
  } else {
    compositeScore = roundHalfUp(weightedTotal6, precision);
  }

  const performanceBand = resolvePerformanceBand(
    compositeScore,
    templateSnapshot?.performanceBands || []
  );

  return {
    componentScores,
    compositeScore,
    performanceBand,
    calculatedAt: new Date(),
    engineVersion: ENGINE_VERSION,
  };
}
