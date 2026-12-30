'use client';

import React, { useEffect, useState } from 'react';
import {
  CheckSquare,
  ShieldCheck,
  Award,
  AlertCircle,
  CheckCircle2,
  Gavel,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import EvaluationStatusBadge from '@/components/evaluations/EvaluationStatusBadge';

export default function AssignmentWorkflowActions({
  assignment,
  currentUserId,
  userRole,
  canManageUnit,
  onUpdated,
}) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // Step / Finalize comment
  const [reviewComment, setReviewComment] = useState('');
  // Override controls (Admin only)
  const [overrideAction, setOverrideAction] = useState('exempt_assignment');
  const [overrideComponent, setOverrideComponent] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  // Acknowledge & Appeal controls
  const [ackComment, setAckComment] = useState('');
  const [appealReason, setAppealReason] = useState('');
  const [resolveNotes, setResolveNotes] = useState('');
  const [adjustedScore, setAdjustedScore] = useState('');
  // Peer / Committee Rater Assignment controls
  const [raterCandidates, setRaterCandidates] = useState([]);
  const [selectedRaterComp, setSelectedRaterComp] = useState('');
  const [selectedRaterIds, setSelectedRaterIds] = useState([]);

  const isAdmin = userRole === 'admin';
  const isEvaluatee = Boolean(
    currentUserId && String(assignment.evaluatee?._id || assignment.evaluatee) === String(currentUserId)
  );
  const isComponentRater = (assignment.raters || []).some(
    (r) => String(r.evaluator?._id || r.evaluator) === String(currentUserId) && r.status !== 'exempt'
  );

  const peerCommitteeComps = (assignment.templateSnapshot?.components || []).filter(
    (c) => c.enabled !== false && ['peer', 'committee'].includes(c.evaluationType)
  );
  const activeRaterComp =
    peerCommitteeComps.find((c) => c.componentKey === selectedRaterComp) ||
    peerCommitteeComps[0] ||
    null;
  const activeRaterCompKey = activeRaterComp?.componentKey || '';

  useEffect(() => {
    if (!activeRaterCompKey) return;
    const assigned = (assignment.raters || [])
      .filter((r) => r.componentKey === activeRaterCompKey)
      .map((r) => String(r.evaluator?._id || r.evaluator))
      .filter(Boolean);
    setSelectedRaterIds(assigned);
  }, [activeRaterCompKey, assignment.raters]);

  useEffect(() => {
    if (
      peerCommitteeComps.length === 0 ||
      isEvaluatee ||
      (!isAdmin && !canManageUnit)
    ) {
      return;
    }
    let cancelled = false;
    async function loadCandidates() {
      try {
        const url = isAdmin
          ? '/api/admin/employees?isActive=true&approvalStatus=approved&limit=100'
          : '/api/team/members';
        const res = await fetch(url);
        const data = await res.json().catch(() => null);
        if (!cancelled && res.ok) {
          const list = Array.isArray(data?.employees)
            ? data.employees
            : Array.isArray(data?.users)
            ? data.users
            : [];
          const evaluateeIdStr = String(assignment.evaluatee?._id || assignment.evaluatee || '');
          setRaterCandidates(list.filter((u) => String(u._id || u.id) !== evaluateeIdStr));
        }
      } catch {
        // Non-blocking UI helper fetch
      }
    }
    loadCandidates();
    return () => {
      cancelled = true;
    };
  }, [peerCommitteeComps.length, isAdmin, canManageUnit, isEvaluatee, assignment.evaluatee]);

  const runAction = async (url, payload, successLabel, method = 'POST') => {
    setBusy(true);
    setMsg('');
    setErr('');
    try {
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        const detail = Array.isArray(data?.details) ? `: ${data.details.join('; ')}` : '';
        throw new Error(`${data?.error || 'Workflow action failed'}${detail}`);
      }
      setMsg(successLabel);
      if (onUpdated) await onUpdated(data);
    } catch (error) {
      setErr(error.message);
    } finally {
      setBusy(false);
    }
  };

  const steps = [...(assignment.approvalSteps || [])].sort((a, b) => a.stepOrder - b.stepOrder);
  const nextPendingStep = steps.find((s) => s.decision === 'pending');
  const canStepDecide =
    !isEvaluatee &&
    !isComponentRater &&
    (isAdmin || canManageUnit) &&
    ['ready_for_review', 'under_review'].includes(assignment.overallStatus) &&
    Boolean(nextPendingStep);

  const canDirectFinalize =
    !isEvaluatee &&
    !isComponentRater &&
    (isAdmin || canManageUnit) &&
    (steps.length === 0 || steps.every((s) => s.decision === 'approved')) &&
    ['ready_for_review', 'under_review', 'approved', 'in_progress'].includes(assignment.overallStatus);

  const appealEnabled = Boolean(assignment.cycle?.appealConfig?.enabled);

  return (
    <div className="space-y-6">
      {(err || msg) && (
        <div
          className={`rounded-xl border p-4 text-sm flex items-center gap-2 ${
            err
              ? 'border-red-200 bg-red-50 text-red-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {err ? <AlertCircle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
          <span>{err || msg}</span>
        </div>
      )}

      {/* Multi-Step Approval & Finalization Card */}
      <Card className="border-gray-200 bg-white shadow-sm">
        <CardHeader className="border-b border-gray-100 pb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#3b41c5]" />
            <CardTitle className="text-base font-bold text-gray-900">
              Approval Workflow & Finalization
            </CardTitle>
          </div>
          <EvaluationStatusBadge status={assignment.overallStatus} />
        </CardHeader>
        <CardContent className="pt-4 space-y-4">
          {steps.length === 0 ? (
            <p className="text-xs text-gray-600 bg-slate-50 border border-slate-200 rounded-lg p-3">
              No institutional multi-step approval chain is configured (`approvalChainTemplate: []` awaiting ASTU HR `REQ-07`). Authorized reviewers who did not evaluate this employee may finalize once component submissions are complete.
            </p>
          ) : (
            <div className="space-y-2">
              {steps.map((step) => (
                <div
                  key={step.stepOrder}
                  className="rounded-lg border border-gray-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-bold text-gray-900">Step {step.stepOrder}:</span>{' '}
                    <span className="font-mono text-gray-600">{step.approverRule}</span>
                    {step.comments && (
                      <p className="text-gray-500 mt-0.5">Note: {step.comments}</p>
                    )}
                  </div>
                  <EvaluationStatusBadge status={step.decision} />
                </div>
              ))}
            </div>
          )}

          {assignment.finalScoreSummary?.compositeScore !== null &&
            assignment.finalScoreSummary?.compositeScore !== undefined && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm text-emerald-900">
                  <Award className="w-5 h-5 text-emerald-700" />
                  <span>
                    <strong>Final Composite Score:</strong>{' '}
                    {assignment.finalScoreSummary.compositeScore}%
                    {assignment.finalScoreSummary.performanceBand
                      ? ` (${assignment.finalScoreSummary.performanceBand})`
                      : ' (Band unconfigured — DEC-07)'}
                  </span>
                </div>
                <span className="text-[11px] font-mono text-emerald-700">
                  Engine v{assignment.finalScoreSummary.engineVersion || '2.0.0'}
                </span>
              </div>
            )}

          {(canStepDecide || canDirectFinalize) && (
            <div className="space-y-3 pt-2 border-t border-gray-100">
              <div>
                <Label htmlFor="workflow-review-comment" className="text-xs font-semibold text-gray-700">
                  Reviewer Decision Comments / Finalization Note
                </Label>
                <Input
                  id="workflow-review-comment"
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder="Enter approval remarks or revision feedback"
                  className="mt-1 bg-white"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                {canStepDecide && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          `/api/evaluation-assignments/${assignment._id}/approve-step`,
                          {
                            stepOrder: nextPendingStep.stepOrder,
                            lockVersion: assignment.lockVersion,
                            decision: 'approve',
                            comments: reviewComment,
                          },
                          `Approval step ${nextPendingStep.stepOrder} approved.`
                        )
                      }
                      className="bg-[#3b41c5] text-white"
                    >
                      <CheckSquare className="w-4 h-4" /> Approve Step {nextPendingStep.stepOrder}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          `/api/evaluation-assignments/${assignment._id}/approve-step`,
                          {
                            stepOrder: nextPendingStep.stepOrder,
                            lockVersion: assignment.lockVersion,
                            decision: 'request_revision',
                            comments: reviewComment,
                          },
                          `Step ${nextPendingStep.stepOrder} requested revision.`
                        )
                      }
                    >
                      Request Revision
                    </Button>
                  </>
                )}

                {canDirectFinalize && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      runAction(
                        `/api/evaluation-assignments/${assignment._id}/finalize`,
                        {
                          lockVersion: assignment.lockVersion,
                          comments: reviewComment,
                        },
                        'Assignment finalized and composite score locked.'
                      )
                    }
                    className="bg-emerald-700 hover:bg-emerald-800 text-white"
                  >
                    <Award className="w-4 h-4" /> Finalize & Lock Evaluation
                  </Button>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Evaluatee Acknowledgment & Conditional Appeals Card */}
      {['finalized', 'appealed', 'appeal_resolved'].includes(assignment.overallStatus) && (
        <Card className="border-gray-200 bg-white shadow-sm">
          <CardHeader className="border-b border-gray-100 pb-3">
            <div className="flex items-center gap-2">
              <Gavel className="w-5 h-5 text-indigo-700" />
              <CardTitle className="text-base font-bold text-gray-900">
                Employee Acknowledgment & Appeal Status
              </CardTitle>
            </div>
          </CardHeader>
          <CardContent className="pt-4 space-y-4">
            {assignment.evaluateeAcknowledgment?.acknowledged ? (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                <strong>Acknowledged by Employee</strong> on{' '}
                {assignment.evaluateeAcknowledgment.acknowledgedAt
                  ? new Date(assignment.evaluateeAcknowledgment.acknowledgedAt).toLocaleString()
                  : '-'}
                {assignment.evaluateeAcknowledgment.comments
                  ? ` — "${assignment.evaluateeAcknowledgment.comments}"`
                  : ''}
              </div>
            ) : (
              isEvaluatee && (
                <div className="space-y-2 rounded-lg border border-gray-200 p-3 bg-gray-50/70">
                  <Label htmlFor="ack-comment-input" className="text-xs font-semibold">
                    Acknowledge Finalized Evaluation Receipt (Optional Comment)
                  </Label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <Input
                      id="ack-comment-input"
                      value={ackComment}
                      onChange={(e) => setAckComment(e.target.value)}
                      placeholder="Optional acknowledgment note"
                      className="bg-white"
                    />
                    <Button
                      type="button"
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          `/api/evaluation-assignments/${assignment._id}/acknowledge`,
                          { lockVersion: assignment.lockVersion, comments: ackComment },
                          'Evaluation receipt acknowledged.'
                        )
                      }
                      className="bg-[#3b41c5] text-white shrink-0"
                    >
                      Acknowledge Result
                    </Button>
                  </div>
                </div>
              )
            )}

            {!appealEnabled ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <strong>Appeals Disabled (`DEC-09` / `REQ-11`):</strong> Post-finalization appeal submission remains unconfigured and disabled until ASTU HR confirms appeal deadlines and adjudicating authority.
              </div>
            ) : assignment.overallStatus === 'finalized' && isEvaluatee ? (
              <div className="space-y-2 rounded-lg border border-indigo-200 p-3 bg-indigo-50/40">
                <Label htmlFor="appeal-reason-input" className="text-xs font-semibold">
                  Submit Formal Appeal (Window: {assignment.cycle.appealConfig.windowDays} days)
                </Label>
                <Input
                  id="appeal-reason-input"
                  value={appealReason}
                  onChange={(e) => setAppealReason(e.target.value)}
                  placeholder="Describe objective grounds for appeal (min 10 characters)"
                  className="bg-white"
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    runAction(
                      `/api/evaluation-assignments/${assignment._id}/appeal`,
                      { lockVersion: assignment.lockVersion, reason: appealReason },
                      'Appeal submitted cleanly.'
                    )
                  }
                  className="bg-indigo-700 text-white"
                >
                  Submit Appeal
                </Button>
              </div>
            ) : assignment.appeal?.status && assignment.appeal.status !== 'none' ? (
              <div className="rounded-lg border border-gray-200 p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <strong>Appeal Case:</strong>
                  <EvaluationStatusBadge status={assignment.appeal.status} />
                </div>
                <p className="text-gray-700">Reason: {assignment.appeal.reason}</p>
                {assignment.appeal.resolutionNotes && (
                  <p className="text-gray-700">Resolution: {assignment.appeal.resolutionNotes}</p>
                )}
                {assignment.overallStatus === 'appealed' && (isAdmin || canManageUnit) && !isEvaluatee && !isComponentRater && (
                  <div className="pt-2 border-t border-gray-100 space-y-2">
                    <Input
                      value={resolveNotes}
                      onChange={(e) => setResolveNotes(e.target.value)}
                      placeholder="Adjudication resolution notes (min 5 chars)"
                      className="bg-white text-xs"
                    />
                    <div className="flex flex-wrap gap-2 items-center">
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        step="0.01"
                        value={adjustedScore}
                        onChange={(e) => setAdjustedScore(e.target.value)}
                        placeholder="Adjusted score if upheld (optional)"
                        className="bg-white text-xs w-56"
                      />
                      <Button
                        type="button"
                        size="sm"
                        disabled={busy}
                        onClick={() =>
                          runAction(
                            `/api/evaluation-assignments/${assignment._id}/resolve-appeal`,
                            {
                              lockVersion: assignment.lockVersion,
                              decision: 'upheld',
                              resolutionNotes: resolveNotes,
                              ...(adjustedScore !== '' ? { adjustedCompositeScore: Number(adjustedScore) } : {}),
                            },
                            'Appeal upheld and recorded without altering original evaluation.'
                          )
                        }
                        className="bg-emerald-700 text-white"
                      >
                        Uphold Appeal
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() =>
                          runAction(
                            `/api/evaluation-assignments/${assignment._id}/resolve-appeal`,
                            {
                              lockVersion: assignment.lockVersion,
                              decision: 'denied',
                              resolutionNotes: resolveNotes,
                            },
                            'Appeal denied cleanly.'
                          )
                        }
                      >
                        Deny Appeal
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </CardContent>
        </Card>
      )}

      {/* Peer & Committee Rater Assignment (Admin / Scoped Manager Only) */}
      {(isAdmin || canManageUnit) &&
        !isEvaluatee &&
        peerCommitteeComps.length > 0 &&
        !['approved', 'finalized', 'appealed', 'appeal_resolved', 'exempt'].includes(
          assignment.overallStatus
        ) && (
          <Card className="border-gray-200 bg-white shadow-sm">
            <CardHeader className="border-b border-gray-100 pb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-[#3b41c5]" />
                <CardTitle className="text-base font-bold text-gray-900">
                  Assign Peer / Committee Evaluators
                </CardTitle>
              </div>
              {peerCommitteeComps.length > 1 && (
                <select
                  aria-label="Select peer or committee component"
                  value={activeRaterComp?.componentKey || ''}
                  onChange={(e) => setSelectedRaterComp(e.target.value)}
                  className="rounded-md border border-gray-300 bg-white px-2.5 py-1 text-xs font-medium"
                >
                  {peerCommitteeComps.map((c) => (
                    <option key={c.componentKey} value={c.componentKey}>
                      {c.label} ({c.evaluationType})
                    </option>
                  ))}
                </select>
              )}
            </CardHeader>
            <CardContent className="pt-4 space-y-3">
              {raterCandidates.length === 0 ? (
                <p className="text-xs text-gray-500">
                  No eligible active staff candidates found in your organizational scope.
                </p>
              ) : (
                <>
                  <div className="max-h-44 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2 border border-gray-200 rounded-lg p-3 bg-gray-50/50">
                    {raterCandidates.map((u) => {
                      const uid = String(u._id || u.id);
                      const checked = selectedRaterIds.includes(uid);
                      return (
                        <label key={uid} className="inline-flex items-center gap-2 text-xs text-gray-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedRaterIds((prev) =>
                                prev.includes(uid) ? prev.filter((x) => x !== uid) : [...prev, uid]
                              )
                            }
                          />
                          <span>
                            {u.firstName} {u.lastName} ({u.employeeId || u.email})
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      size="sm"
                      disabled={busy || !activeRaterComp}
                      onClick={() =>
                        runAction(
                          `/api/evaluation-assignments/${assignment._id}/raters`,
                          {
                            lockVersion: assignment.lockVersion,
                            componentKey: activeRaterComp.componentKey,
                            evaluatorIds: selectedRaterIds,
                          },
                          `Updated raters for ${activeRaterComp.label}.`,
                          'PUT'
                        )
                      }
                      className="bg-[#3b41c5] text-white"
                    >
                      Save Assigned Raters
                    </Button>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        )}

      {/* Admin Override Controls */}
      {isAdmin && !['finalized', 'appealed', 'appeal_resolved'].includes(assignment.overallStatus) && (
        <Card className="border-gray-200 bg-white shadow-sm">
          <CardHeader className="border-b border-gray-100 pb-3">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-5 h-5 text-slate-700" />
              <CardTitle className="text-base font-bold text-gray-900">
                Administrative Cycle Override (Audited)
              </CardTitle>
            </div>
          </CardHeader>
          <CardContent className="pt-4 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div>
              <Label htmlFor="override-action-select" className="text-xs">Action</Label>
              <select
                id="override-action-select"
                value={overrideAction}
                onChange={(e) => setOverrideAction(e.target.value)}
                className="mt-1 w-full rounded-md border border-gray-300 bg-white px-2.5 py-2 text-xs"
              >
                <option value="exempt_assignment">Exempt Whole Assignment</option>
                <option value="exempt_component">Exempt Component</option>
              </select>
            </div>
            {overrideAction === 'exempt_component' && (
              <div>
                <Label htmlFor="override-comp-input" className="text-xs">Component Key</Label>
                <Input
                  id="override-comp-input"
                  value={overrideComponent}
                  onChange={(e) => setOverrideComponent(e.target.value)}
                  placeholder="e.g. peer_review"
                  className="mt-1 bg-white text-xs"
                />
              </div>
            )}
            <div className={overrideAction === 'exempt_component' ? '' : 'sm:col-span-2'}>
              <Label htmlFor="override-reason-input" className="text-xs">Mandatory Reason</Label>
              <div className="flex gap-2 mt-1">
                <Input
                  id="override-reason-input"
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  placeholder="Document official override justification"
                  className="bg-white text-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    runAction(
                      `/api/evaluation-assignments/${assignment._id}/override`,
                      {
                        lockVersion: assignment.lockVersion,
                        action: overrideAction,
                        ...(overrideComponent ? { componentKey: overrideComponent } : {}),
                        reason: overrideReason,
                      },
                      'Administrative override applied and audited.'
                    )
                  }
                  className="bg-slate-800 text-white shrink-0"
                >
                  Apply Override
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
