import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const {
  ENGINE_VERSION,
  ScoringValidationError,
  roundHalfUp,
  validateTemplateStructure,
  normalizeRawRating,
  resolvePerformanceBand,
  scoreComponentSubmission,
  computeCompositeScore,
} = await import('@/lib/evaluation/scoringEngine');

function makeBaseTemplate(overrides = {}) {
  return {
    templateKey: 'TEST-TPL',
    ratingScale: {
      scaleType: 'discrete_likert',
      min: 1,
      max: 4,
      step: 1,
      anchors: [
        { value: 1, label: 'Level 1' },
        { value: 2, label: 'Level 2' },
        { value: 3, label: 'Level 3' },
        { value: 4, label: 'Level 4' },
      ],
      normalizationMode: 'proportional_max',
      roundingPrecision: 2,
    },
    components: [
      {
        componentKey: 'supervisor',
        evaluationType: 'supervisor',
        label: 'Supervisor',
        weight: 60,
        required: true,
        enabled: true,
        sections: [
          {
            sectionKey: 'core',
            title: 'Core',
            criteria: [
              { criterionKey: 'c1', title: 'Delivery', weight: 60, requiresEvidence: false },
              { criterionKey: 'c2', title: 'Quality', weight: 40, requiresEvidence: false },
            ],
          },
        ],
      },
      {
        componentKey: 'peer',
        evaluationType: 'peer',
        label: 'Peer',
        weight: 25,
        required: true,
        enabled: true,
        sections: [
          {
            sectionKey: 'collab',
            title: 'Collaboration',
            criteria: [{ criterionKey: 'p1', title: 'Teamwork', weight: 100, requiresEvidence: false }],
          },
        ],
      },
      {
        componentKey: 'self',
        evaluationType: 'self',
        label: 'Self',
        weight: 15,
        required: true,
        enabled: true,
        sections: [
          {
            sectionKey: 'reflect',
            title: 'Self',
            criteria: [{ criterionKey: 's1', title: 'Reflection', weight: 100, requiresEvidence: false }],
          },
        ],
      },
    ],
    performanceBands: [],
    missingComponentPolicy: 'fail_completeness',
    ...overrides,
  };
}

describe('Phase 04B Scoring Engine Unit Tests', () => {
  it('1. roundHalfUp handles floating-point boundary values deterministically', () => {
    assert.equal(roundHalfUp(1.005, 2), 1.01);
    assert.equal(roundHalfUp(2.675, 2), 2.68);
    assert.equal(roundHalfUp(83.3349, 2), 83.33);
    assert.equal(roundHalfUp(83.335, 2), 83.34);
    assert.equal(roundHalfUp(75.555, 1), 75.6);
    assert.equal(roundHalfUp(75.5, 0), 76);
    assert.equal(roundHalfUp(0, 2), 0);
    assert.equal(roundHalfUp(12.3455, 3), 12.346);
    assert.equal(roundHalfUp(12.3454, 3), 12.345);
    assert.equal(roundHalfUp(-1.005, 2), -1.01);
  });

  it('2. validateTemplateStructure allows unconfigured performanceBands ([]) and enforces weight invariants', () => {
    const valid = makeBaseTemplate();
    assert.equal(validateTemplateStructure(valid, { forPublish: true }), true);

    // Invalid component weights sum (!= 100)
    const badCompSum = makeBaseTemplate();
    badCompSum.components[0].weight = 50;
    assert.throws(
      () => validateTemplateStructure(badCompSum, { forPublish: true }),
      (err) => err instanceof ScoringValidationError && err.status === 422
    );

    // Custom goal allowance + fixed criteria === 100 invariant
    const withCustomGoals = makeBaseTemplate();
    withCustomGoals.components[0].allowCustomGoals = true;
    withCustomGoals.components[0].maxCustomGoalWeight = 40;
    withCustomGoals.components[0].sections[0].criteria = [
      { criterionKey: 'c1', title: 'Delivery', weight: 60 },
    ];
    assert.equal(validateTemplateStructure(withCustomGoals, { forPublish: true }), true);

    // Overlapping bands rejected when configured
    const badBands = makeBaseTemplate({
      performanceBands: [
        { code: 'A', label: 'A', minScore: 0, maxScore: 60 },
        { code: 'B', label: 'B', minScore: 55, maxScore: 100 },
      ],
    });
    assert.throws(
      () => validateTemplateStructure(badBands, { forPublish: true }),
      ScoringValidationError
    );
  });

  it('3. normalizeRawRating supports proportional_max, zero_anchored_range, and percentage modes with strict bounds/step checks', () => {
    const propScale = { scaleType: 'discrete_likert', min: 1, max: 4, step: 1, normalizationMode: 'proportional_max' };
    assert.equal(normalizeRawRating(4, propScale), 100);
    assert.equal(normalizeRawRating(3, propScale), 75);
    assert.equal(normalizeRawRating(1, propScale), 25);

    const anchoredScale = { scaleType: 'discrete_likert', min: 1, max: 5, step: 1, normalizationMode: 'zero_anchored_range' };
    assert.equal(normalizeRawRating(1, anchoredScale), 0);
    assert.equal(normalizeRawRating(3, anchoredScale), 50);
    assert.equal(normalizeRawRating(5, anchoredScale), 100);

    const pctScale = { scaleType: 'percentage', min: 0, max: 100, step: 0.5, normalizationMode: 'percentage' };
    assert.equal(normalizeRawRating(0, pctScale), 0);
    assert.equal(normalizeRawRating(88.5, pctScale), 88.5);
    assert.equal(normalizeRawRating(100, pctScale), 100);

    // Invalid bounds and non-aligned step
    assert.throws(() => normalizeRawRating(5, propScale), ScoringValidationError);
    assert.throws(() => normalizeRawRating(0, propScale), ScoringValidationError);
    assert.throws(() => normalizeRawRating(2.5, propScale), ScoringValidationError);
    assert.throws(() => normalizeRawRating(Number.NaN, propScale), ScoringValidationError);
    assert.throws(() => normalizeRawRating(100.5, pctScale), ScoringValidationError);
    assert.throws(() => normalizeRawRating(-0.5, pctScale), ScoringValidationError);
  });

  it('4. scoreComponentSubmission validates completeness, rejects client weights, handles partial drafts, and enforces required evidence', () => {
    const tpl = makeBaseTemplate();
    tpl.components[0].sections[0].criteria[1].requiresEvidence = true;

    // Partial draft allowed without evidence or missing criterion c2
    const draft = scoreComponentSubmission({
      templateSnapshot: tpl,
      componentKey: 'supervisor',
      responses: [{ criterionKey: 'c1', rawRating: 4 }],
      allowPartialDraft: true,
    });
    assert.equal(draft.engineVersion, ENGINE_VERSION);
    assert.equal(draft.criteria.length, 2);
    assert.equal(draft.criteria[1].normalizedScore, null);
    assert.equal(draft.overallScore, 100);

    // Submitted rejects missing criterion
    assert.throws(
      () =>
        scoreComponentSubmission({
          templateSnapshot: tpl,
          componentKey: 'supervisor',
          responses: [{ criterionKey: 'c1', rawRating: 4 }],
          allowPartialDraft: false,
        }),
      /Missing required rating/
    );

    // Submitted rejects missing required evidence
    assert.throws(
      () =>
        scoreComponentSubmission({
          templateSnapshot: tpl,
          componentKey: 'supervisor',
          responses: [
            { criterionKey: 'c1', rawRating: 4 },
            { criterionKey: 'c2', rawRating: 3, evidenceIds: [] },
          ],
          allowPartialDraft: false,
        }),
      /Supporting evidence attachment is required/
    );

    // Rejects client-supplied tampering weight
    assert.throws(
      () =>
        scoreComponentSubmission({
          templateSnapshot: tpl,
          componentKey: 'supervisor',
          responses: [
            { criterionKey: 'c1', rawRating: 4, weight: 99 },
            { criterionKey: 'c2', rawRating: 3, evidenceIds: ['ev1'] },
          ],
          allowPartialDraft: false,
        }),
      /does not match template authority/
    );

    // Valid full calculation ignoring client-supplied normalizedScore/score: c1(100 * 0.60) + c2(75 * 0.40) = 90
    const full = scoreComponentSubmission({
      templateSnapshot: tpl,
      componentKey: 'supervisor',
      responses: [
        { criterionKey: 'c1', rawRating: 4, score: 1, normalizedScore: 1 },
        { criterionKey: 'c2', rawRating: 3, evidenceIds: ['ev1'], score: 0 },
      ],
      allowPartialDraft: false,
    });
    assert.equal(full.overallScore, 90);
    assert.equal(full.criteria[0].score, 100);
    assert.equal(full.criteria[1].normalizedScore, 75);

    // Rejects invalid step and out-of-range rawRating inside scoreComponentSubmission
    assert.throws(
      () =>
        scoreComponentSubmission({
          templateSnapshot: tpl,
          componentKey: 'supervisor',
          responses: [
            { criterionKey: 'c1', rawRating: 2.5 },
            { criterionKey: 'c2', rawRating: 3, evidenceIds: ['ev1'] },
          ],
          allowPartialDraft: false,
        }),
      /does not align with step/
    );
    assert.throws(
      () =>
        scoreComponentSubmission({
          templateSnapshot: tpl,
          componentKey: 'supervisor',
          responses: [
            { criterionKey: 'c1', rawRating: 5 },
            { criterionKey: 'c2', rawRating: 3, evidenceIds: ['ev1'] },
          ],
          allowPartialDraft: false,
        }),
      /must be within/
    );
  });

  it('5. computeCompositeScore handles missingComponentPolicy variants, multiple raters, and unconfigured bands (null)', () => {
    const tpl = makeBaseTemplate();
    const evals = [
      { _id: 'e1', componentKey: 'supervisor', status: 'approved', isActive: true, overallScore: 90 },
      { _id: 'e2', componentKey: 'peer', status: 'approved', isActive: true, overallScore: 80 },
      { _id: 'e3', componentKey: 'peer', status: 'finalized', isActive: true, overallScore: 84 },
      { _id: 'e4', componentKey: 'self', status: 'approved', isActive: true, overallScore: 88 },
    ];

    // Peer average = 82.00 -> 90*0.6 + 82*0.25 + 88*0.15 = 54 + 20.5 + 13.2 = 87.7
    const complete = computeCompositeScore({ templateSnapshot: tpl, evaluations: evals });
    assert.equal(complete.compositeScore, 87.7);
    assert.equal(complete.performanceBand, null); // DEC-07: unconfigured bands => null
    assert.equal(complete.componentScores[1].includedEvaluationIds.length, 2);

    // Missing component under fail_completeness rejects
    assert.throws(
      () =>
        computeCompositeScore({
          templateSnapshot: tpl,
          evaluations: evals.slice(0, 3), // self missing
        }),
      /no approved evaluation/
    );

    // Missing component under renormalize scales active weights (60 + 25 = 85%)
    const renormTpl = makeBaseTemplate({ missingComponentPolicy: 'renormalize' });
    const renormRes = computeCompositeScore({
      templateSnapshot: renormTpl,
      evaluations: evals.slice(0, 3),
    });
    // (54 + 20.5) / 85 * 100 = 87.647059 -> 87.65
    assert.equal(renormRes.compositeScore, 87.65);

    // Missing component under zero_fill
    const zeroTpl = makeBaseTemplate({ missingComponentPolicy: 'zero_fill' });
    const zeroRes = computeCompositeScore({
      templateSnapshot: zeroTpl,
      evaluations: evals.slice(0, 3),
    });
    // 54 + 20.5 + 0 = 74.5
    assert.equal(zeroRes.compositeScore, 74.5);

    // Exempt required component succeeds even under fail_completeness
    const exemptRes = computeCompositeScore({
      templateSnapshot: tpl,
      evaluations: evals.slice(0, 3),
      exemptComponentKeys: ['self'],
    });
    assert.equal(exemptRes.componentScores[2].status, 'exempt');
    assert.equal(exemptRes.compositeScore, 74.5);
  });

  it('6. resolvePerformanceBand returns null when unconfigured and maps accurately only when explicitly configured', () => {
    assert.equal(resolvePerformanceBand(85, []), null);
    const configured = [
      { code: 'B1', label: 'Tier 1', minScore: 0, maxScore: 59.99 },
      { code: 'B2', label: 'Tier 2', minScore: 60, maxScore: 100 },
    ];
    assert.equal(resolvePerformanceBand(59.99, configured), 'Tier 1');
    assert.equal(resolvePerformanceBand(60, configured), 'Tier 2');
  });

  it('7. computeCompositeScore enforces minRaters thresholds and handles renormalize component weights cleanly', () => {
    const tpl = makeBaseTemplate();
    tpl.components[1].minRaters = 2; // Peer requires >= 2 approved raters

    const onePeerEvals = [
      { _id: 'e1', componentKey: 'supervisor', status: 'approved', isActive: true, overallScore: 90 },
      { _id: 'e2', componentKey: 'peer', status: 'approved', isActive: true, overallScore: 80 },
      { _id: 'e4', componentKey: 'self', status: 'approved', isActive: true, overallScore: 88 },
    ];

    assert.throws(
      () => computeCompositeScore({ templateSnapshot: tpl, evaluations: onePeerEvals }),
      /requires at least 2 approved evaluation/
    );

    // Non-strict missingComponentPolicy (renormalize) with insufficient peer raters still computes weighted average deterministically
    const renormTpl = makeBaseTemplate({ missingComponentPolicy: 'renormalize' });
    renormTpl.components[1].minRaters = 2;
    const renormOut = computeCompositeScore({
      templateSnapshot: renormTpl,
      evaluations: onePeerEvals.slice(0, 2), // supervisor(60) + peer(25)
    });
    assert.equal(renormOut.compositeScore, 87.06); // (90*0.6 + 80*0.25)/0.85 = 87.058824 -> 87.06
    assert.equal(renormOut.componentScores[0].weightedContribution, 63.53); // 90 * (60/85) = 63.5294
    assert.equal(renormOut.componentScores[1].weightedContribution, 23.53); // 80 * (25/85) = 23.5294
  });

  it('8. scoreComponentSubmission incorporates approved/locked customGoals and excludes draft/rejected/other-component goals', () => {
    const tpl = makeBaseTemplate();
    tpl.components[0].allowCustomGoals = true;
    tpl.components[0].maxCustomGoalWeight = 40;
    tpl.components[0].sections[0].criteria = [
      { criterionKey: 'c1', title: 'Delivery', weight: 60, requiresEvidence: false },
    ];

    const customGoals = [
      { goalId: 'g_app', componentKey: 'supervisor', title: 'Approved Goal', weight: 25, status: 'approved' },
      { goalId: 'g_lock', componentKey: 'supervisor', title: 'Locked Goal', weight: 15, status: 'locked' },
      { goalId: 'g_draft', componentKey: 'supervisor', title: 'Draft Goal', weight: 10, status: 'draft' },
      { goalId: 'g_rej', componentKey: 'supervisor', title: 'Rejected Goal', weight: 20, status: 'rejected' },
      { goalId: 'g_other', componentKey: 'self', title: 'Wrong Component Goal', weight: 20, status: 'approved' },
    ];

    // c1 (max=4 -> 100%, w=60), g_app (3 -> 75%, w=25), g_lock (2 -> 50%, w=15) => 60 + 18.75 + 7.5 = 86.25
    const scored = scoreComponentSubmission({
      templateSnapshot: tpl,
      componentKey: 'supervisor',
      customGoals,
      responses: [
        { criterionKey: 'c1', rawRating: 4 },
        { criterionKey: 'g_app', rawRating: 3 },
        { criterionKey: 'g_lock', rawRating: 2 },
      ],
      allowPartialDraft: false,
    });
    assert.equal(scored.overallScore, 86.25);
    assert.equal(scored.criteria.length, 3);

    // Attempting to submit response for unapproved/rejected/other-component goal rejects
    assert.throws(
      () =>
        scoreComponentSubmission({
          templateSnapshot: tpl,
          componentKey: 'supervisor',
          customGoals,
          responses: [
            { criterionKey: 'c1', rawRating: 4 },
            { criterionKey: 'g_app', rawRating: 3 },
            { criterionKey: 'g_lock', rawRating: 2 },
            { criterionKey: 'g_draft', rawRating: 4 },
          ],
          allowPartialDraft: false,
        }),
      /Unknown criterionKey/
    );

    // Approved goals failing to reach maxCustomGoalWeight rejected on submit
    assert.throws(
      () =>
        scoreComponentSubmission({
          templateSnapshot: tpl,
          componentKey: 'supervisor',
          customGoals: [customGoals[0]], // only 25% vs 40% required
          responses: [
            { criterionKey: 'c1', rawRating: 4 },
            { criterionKey: 'g_app', rawRating: 4 },
          ],
          allowPartialDraft: false,
        }),
      /must match component custom goal allowance/
    );
  });

  it('9. Production MongoDB connect options disable autoIndex and legacy submission normalization prevents AUD-03 weight/score bugs', async () => {
    const prevEnv = process.env.NODE_ENV;
    try {
      process.env.MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27031/test';
      const { getMongoConnectOptions } = await import('@/lib/mongodb');
      const { normalizeLegacyCriteria } = await import('@/lib/evaluation/legacySubmission');

      process.env.NODE_ENV = 'production';
      assert.equal(getMongoConnectOptions().autoIndex, false);

      process.env.NODE_ENV = 'test';
      assert.equal(getMongoConnectOptions().autoIndex, true);

      // Table form { no, task, score }: row serial `no` NEVER becomes weight!
      const tableResult = normalizeLegacyCriteria([
        { no: 1, task: 'Item 1', score: 80 },
        { no: 99, task: 'Item 2', score: 100 },
      ]);
      assert.equal(tableResult.criteria[0].weight, 50);
      assert.equal(tableResult.criteria[1].weight, 50);
      assert.equal(tableResult.overallScore, 90);

      // Rank form (1-4 Likert): normalized onto 0-100 scale, never stored as 4%
      const rankResult = normalizeLegacyCriteria([
        { id: 't1', name: 'Criteria A', weight: 60, rank: 4 },
        { id: 't2', name: 'Criteria B', weight: 40, rank: 2 },
      ]);
      assert.equal(rankResult.criteria[0].score, 100);
      assert.equal(rankResult.criteria[1].score, 50);
      assert.equal(rankResult.overallScore, 80);

      // Rejects invalid rank (0 or 5), out-of-range score, and tampered Task weight
      assert.throws(() => normalizeLegacyCriteria([{ name: 'X', weight: 100, rank: 0 }]), ScoringValidationError);
      assert.throws(() => normalizeLegacyCriteria([{ name: 'X', weight: 100, rank: 5 }]), ScoringValidationError);
      assert.throws(() => normalizeLegacyCriteria([{ task: 'X', score: 150 }]), ScoringValidationError);
      assert.throws(() => normalizeLegacyCriteria([{ task: 'X', score: -1 }]), ScoringValidationError);
      assert.throws(
        () =>
          normalizeLegacyCriteria([{ id: 't1', name: 'Criteria A', weight: 99, rank: 4 }], {
            tasksById: new Map([['t1', { maxScore: 50 }]]),
          }),
        /does not match authoritative task weight/
      );
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });
});
