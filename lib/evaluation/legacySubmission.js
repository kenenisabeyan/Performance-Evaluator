import mongoose from 'mongoose';
import Task from '@/models/Task';
import { sanitizeString } from '@/lib/validation';
import {
  normalizeRawRating,
  roundHalfUp,
  ScoringValidationError,
} from '@/lib/evaluation/scoringEngine';

export const LEGACY_LIKERT_SCALE = {
  scaleType: 'discrete_likert',
  min: 1,
  max: 4,
  step: 1,
  normalizationMode: 'proportional_max',
  roundingPrecision: 2,
};

function isFinitePositiveWeight(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 100;
}

/**
 * Validates and normalizes legacy self/peer form submissions without relying on row
 * serial numbers (`no`) as weights or storing unnormalized 1-4 Likert ranks as 0-100 scores (AUD-03).
 */
export function normalizeLegacyCriteria(tasks, { tasksById = new Map(), peerCriteriaByKey = new Map() } = {}) {
  if (!Array.isArray(tasks) || tasks.length === 0) {
    throw new ScoringValidationError('At least one evaluation task or criterion is required', undefined, 400);
  }

  const normalizedItems = [];
  const rowsNeedingBalancedWeight = [];
  let explicitWeightCount = 0;

  for (let i = 0; i < tasks.length; i++) {
    const item = tasks[i];
    if (!item || typeof item !== 'object') {
      throw new ScoringValidationError(`Task item at index ${i} must be an object`, undefined, 422);
    }

    const criterionTitle = sanitizeString(String(item.criterion ?? item.task ?? item.name ?? ''), 250);
    if (!criterionTitle) {
      throw new ScoringValidationError(`Criterion name at index ${i} cannot be empty`, undefined, 422);
    }

    const hasScore = item.score !== undefined && item.score !== null && item.score !== '';
    const hasRank = item.rank !== undefined && item.rank !== null && item.rank !== '';

    if (hasScore && hasRank) {
      throw new ScoringValidationError(
        `Criterion "${criterionTitle}" cannot specify both rank and score simultaneously`,
        undefined,
        422
      );
    }

    let rawRating = undefined;
    let normalizedScore;

    if (hasScore) {
      const numericScore = Number(item.score);
      if (!Number.isFinite(numericScore) || numericScore < 0 || numericScore > 100) {
        throw new ScoringValidationError(
          `Invalid score (${item.score}) for "${criterionTitle}"; must be within [0, 100]`,
          undefined,
          422
        );
      }
      normalizedScore = roundHalfUp(numericScore, 2);
    } else if (hasRank) {
      const numericRank = Number(item.rank);
      if (!Number.isFinite(numericRank)) {
        throw new ScoringValidationError(
          `Invalid rating rank (${item.rank}) for "${criterionTitle}"`,
          undefined,
          422
        );
      }
      // Enforces discrete 1-4 step alignment and normalizes to 25 / 50 / 75 / 100
      normalizedScore = roundHalfUp(normalizeRawRating(numericRank, LEGACY_LIKERT_SCALE), 2);
      rawRating = numericRank;
    } else {
      throw new ScoringValidationError(
        `Criterion "${criterionTitle}" requires either score (0-100) or rank (1-4)`,
        undefined,
        422
      );
    }

    // Authoritative Task weight resolution (rejects client-tampered weights if DB task exists;
    // NEVER uses row serial number `item.no` as a weight)
    let resolvedWeight = null;
    const refId = item.id ? String(item.id) : null;

    if (refId && peerCriteriaByKey.has(refId)) {
      const authCrit = peerCriteriaByKey.get(refId);
      if (item.weight !== undefined && item.weight !== null && item.weight !== '') {
        const clientWeight = Number(item.weight);
        if (!Number.isFinite(clientWeight) || Math.abs(clientWeight - authCrit.weight) > 1e-4) {
          throw new ScoringValidationError(
            `Client-supplied weight for "${criterionTitle}" does not match authoritative task criteria (${authCrit.weight}%)`,
            undefined,
            422
          );
        }
      }
      resolvedWeight = authCrit.weight;
      explicitWeightCount += 1;
    } else if (refId && tasksById.has(refId)) {
      const authTask = tasksById.get(refId);
      const authWeight = Number(authTask.maxScore || 100);
      if (item.weight !== undefined && item.weight !== null && item.weight !== '') {
        const clientWeight = Number(item.weight);
        if (!Number.isFinite(clientWeight) || Math.abs(clientWeight - authWeight) > 1e-4) {
          throw new ScoringValidationError(
            `Client-supplied weight for "${criterionTitle}" does not match authoritative task weight (${authWeight}%)`,
            undefined,
            422
          );
        }
      }
      resolvedWeight = authWeight;
      explicitWeightCount += 1;
    } else if (item.weight !== undefined && item.weight !== null && item.weight !== '') {
      const numericWeight = Number(item.weight);
      if (!isFinitePositiveWeight(numericWeight)) {
        throw new ScoringValidationError(
          `Invalid weight (${item.weight}) for "${criterionTitle}"; weight must be within (0, 100]`,
          undefined,
          422
        );
      }
      resolvedWeight = numericWeight;
      explicitWeightCount += 1;
    } else {
      rowsNeedingBalancedWeight.push(normalizedItems.length);
    }

    normalizedItems.push({
      criterion: criterionTitle,
      weight: resolvedWeight,
      ...(rawRating !== undefined ? { rawRating } : {}),
      normalizedScore,
      score: normalizedScore,
    });
  }

  if (rowsNeedingBalancedWeight.length > 0) {
    if (explicitWeightCount > 0) {
      throw new ScoringValidationError(
        'Cannot mix weighted and unweighted criteria in legacy evaluation submission',
        undefined,
        422
      );
    }
    const equalWeight = roundHalfUp(100 / normalizedItems.length, 4);
    let allocated = 0;
    for (let i = 0; i < normalizedItems.length; i++) {
      if (i === normalizedItems.length - 1) {
        normalizedItems[i].weight = roundHalfUp(100 - allocated, 4);
      } else {
        normalizedItems[i].weight = equalWeight;
        allocated = roundHalfUp(allocated + equalWeight, 4);
      }
    }
  }

  let totalWeighted = 0;
  let totalWeight = 0;
  for (const c of normalizedItems) {
    totalWeighted += (c.score * c.weight) / 100;
    totalWeight += c.weight;
  }
  if (totalWeight <= 0) {
    throw new ScoringValidationError('Total criterion weight must exceed 0', undefined, 422);
  }

  const overallScore = Math.round((totalWeighted / totalWeight) * 100);

  return {
    criteria: normalizedItems,
    overallScore,
  };
}

/**
 * Loads active DB Tasks assigned to targetUserId for authoritative weight checks.
 */
export async function loadAuthoritativeTaskMaps(targetUserId, category) {
  const tasksById = new Map();
  const peerCriteriaByKey = new Map();

  if (!targetUserId || !mongoose.Types.ObjectId.isValid(String(targetUserId))) {
    return { tasksById, peerCriteriaByKey };
  }

  const assignedTasks = await Task.find({
    assignedTo: targetUserId,
    category,
    isActive: true,
  }).select('_id title maxScore evaluationCriteria');

  for (const t of assignedTasks || []) {
    const tId = String(t._id);
    tasksById.set(tId, {
      maxScore: Number(t.maxScore || 100),
      title: t.title,
    });
    if (Array.isArray(t.evaluationCriteria)) {
      t.evaluationCriteria.forEach((c, idx) => {
        peerCriteriaByKey.set(`${tId}-${idx}`, {
          criterion: c.criterion,
          weight: Number(c.weight || 0),
        });
      });
    }
  }

  return { tasksById, peerCriteriaByKey };
}
