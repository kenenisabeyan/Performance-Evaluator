'use client';

import React, { useMemo, useState } from 'react';
import {
  Target,
  Plus,
  Trash2,
  Save,
  Send,
  CheckCircle2,
  AlertCircle,
  Lock,
  RefreshCw,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import EvaluationStatusBadge from '@/components/evaluations/EvaluationStatusBadge';

/**
 * Custom Goals editor and approval panel backed by PUT /api/evaluation-assignments/[id]/goals.
 * Respects template allowCustomGoals / maxCustomGoalWeight bounds, lockVersion concurrency,
 * and backend Separation of Duties (evaluatee cannot self-approve).
 */
export default function CustomGoalsManager({
  assignment,
  currentUserId,
  canManageUnit = false,
  onUpdated,
  onReloadRequested,
}) {
  const customComponents = useMemo(
    () =>
      (assignment?.templateSnapshot?.components || []).filter(
        (c) => c.enabled !== false && c.allowCustomGoals
      ),
    [assignment]
  );

  const [selectedComponentKey, setSelectedComponentKey] = useState(
    customComponents[0]?.componentKey || ''
  );

  const activeComponent = useMemo(
    () =>
      customComponents.find((c) => c.componentKey === selectedComponentKey) ||
      customComponents[0] ||
      null,
    [customComponents, selectedComponentKey]
  );

  const currentComponentKey = activeComponent?.componentKey || '';

  const initialRows = useMemo(() => {
    return (assignment?.customGoals || [])
      .filter((g) => g.componentKey === currentComponentKey)
      .map((g) => ({
        goalId: g.goalId,
        title: g.title || '',
        description: g.description || '',
        weight: g.weight ?? 0,
        status: g.status || 'draft',
      }));
  }, [assignment, currentComponentKey]);

  const [draftEditsByComp, setDraftEditsByComp] = useState({});
  const rows = draftEditsByComp[currentComponentKey] ?? initialRows;

  const setRows = (updater) => {
    setDraftEditsByComp((prev) => {
      const current = prev[currentComponentKey] ?? initialRows;
      const next = typeof updater === 'function' ? updater(current) : updater;
      return { ...prev, [currentComponentKey]: next };
    });
  };

  const [submittingAction, setSubmittingAction] = useState('');
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [conflictStale, setConflictStale] = useState(false);

  if (customComponents.length === 0) {
    return (
      <Card className="border-gray-200 bg-white shadow-sm">
        <CardHeader className="border-b border-gray-100 pb-3">
          <div className="flex items-center gap-2">
            <Target className="w-5 h-5 text-indigo-600" />
            <CardTitle className="text-base font-bold text-gray-900">Custom Goals</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="pt-4 text-sm text-gray-500">
          The assigned template snapshot does not enable custom goals (`allowCustomGoals: false`) on any active component.
        </CardContent>
      </Card>
    );
  }

  const evaluateeId =
    typeof assignment?.evaluatee === 'object'
      ? assignment.evaluatee?._id
      : assignment?.evaluatee;
  const isEvaluatee = Boolean(currentUserId && evaluateeId && String(currentUserId) === String(evaluateeId));

  // Separation of duties: evaluatees can draft/submit custom goals, never approve their own (F-05)
  const canApprove = Boolean(canManageUnit && !isEvaluatee);
  const assignmentLocked = ['approved', 'finalized', 'appealed', 'appeal_resolved'].includes(
    assignment?.overallStatus
  );
  const componentGoalsLocked = rows.some((g) => g.status === 'locked');
  const isLocked = assignmentLocked || componentGoalsLocked;

  const targetWeight = Number(activeComponent?.maxCustomGoalWeight || 0);
  const totalWeight = rows.reduce((sum, r) => sum + (Number(r.weight) || 0), 0);
  const weightMatchesTarget = Math.abs(totalWeight - targetWeight) <= 1e-4;

  const addGoalRow = () => {
    setError('');
    setSuccessMessage('');
    setRows((prev) => [
      ...prev,
      {
        goalId: `goal_${Date.now().toString(36)}_${prev.length + 1}`,
        title: '',
        description: '',
        weight: Math.max(0, Number((targetWeight - totalWeight).toFixed(2))),
        status: 'draft',
      },
    ]);
  };

  const updateRow = (index, field, value) => {
    setRows((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, [field]: value } : row))
    );
  };

  const removeRow = (index) => {
    setRows((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleAction = async (action) => {
    setSubmittingAction(action);
    setError('');
    setSuccessMessage('');
    setConflictStale(false);

    try {
      const payload = {
        lockVersion: assignment.lockVersion,
        componentKey: currentComponentKey,
        action,
        goals: rows.map((r) => ({
          goalId: r.goalId,
          title: r.title,
          description: r.description,
          weight: Number(r.weight),
        })),
      };

      const res = await fetch(`/api/evaluation-assignments/${assignment._id}/goals`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (res.status === 409) {
        setConflictStale(true);
        throw new Error(data?.error || 'Concurrency conflict or goals locked; reload to continue.');
      }
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to update custom goals');
      }

      await onUpdated?.(data);
      setDraftEditsByComp((prev) => {
        const copy = { ...prev };
        delete copy[currentComponentKey];
        return copy;
      });
      setSuccessMessage(
        action === 'approve'
          ? 'Custom goals approved and persisted.'
          : action === 'submit_for_approval'
          ? 'Custom goals submitted for manager review.'
          : 'Custom goal draft saved.'
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmittingAction('');
    }
  };

  return (
    <Card className="border-gray-200 bg-white shadow-sm">
      <CardHeader className="border-b border-gray-100 pb-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Target className="w-5 h-5 text-indigo-600" />
            <div>
              <CardTitle className="text-lg font-bold text-gray-900">
                Custom Component Goals (`PUT /goals`)
              </CardTitle>
              <p className="text-xs text-gray-500 mt-0.5">
                Component allowance: <strong>{targetWeight}%</strong> | Current total:{' '}
                <strong className={weightMatchesTarget ? 'text-emerald-700' : 'text-amber-700'}>
                  {totalWeight}%
                </strong>
              </p>
            </div>
          </div>

          {customComponents.length > 1 && (
            <select
              aria-label="Select custom-goal component"
              value={currentComponentKey}
              onChange={(e) => {
                setSelectedComponentKey(e.target.value);
                setError('');
                setSuccessMessage('');
              }}
              className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-800"
            >
              {customComponents.map((comp) => (
                <option key={comp.componentKey} value={comp.componentKey}>
                  {comp.label} ({comp.maxCustomGoalWeight}%)
                </option>
              ))}
            </select>
          )}
        </div>
      </CardHeader>

      <CardContent className="pt-4 space-y-4">
        {isLocked && (
          <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-xs text-indigo-900 flex items-center gap-2">
            <Lock className="w-4 h-4 shrink-0" />
            <span>
              Custom goals are locked because this assignment or dependent component evaluation has progressed past editable stage.
            </span>
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
            {conflictStale && onReloadRequested && (
              <Button type="button" size="sm" variant="outline" onClick={onReloadRequested}>
                <RefreshCw className="w-3.5 h-3.5" /> Reload
              </Button>
            )}
          </div>
        )}

        {successMessage && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMessage}</span>
          </div>
        )}

        {rows.length === 0 ? (
          <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 p-6 text-center text-sm text-gray-500">
            No custom goals configured yet for component <strong>{activeComponent?.label}</strong>.
          </div>
        ) : (
          <div className="space-y-3">
            {rows.map((row, idx) => (
              <div
                key={row.goalId || idx}
                className="rounded-xl border border-gray-200 bg-gray-50/60 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-mono text-gray-500">ID: {row.goalId}</span>
                  <div className="flex items-center gap-2">
                    <EvaluationStatusBadge status={row.status} />
                    {!isLocked && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Remove goal ${idx + 1}`}
                        onClick={() => removeRow(idx)}
                        className="text-red-600 hover:text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <div className="md:col-span-3 space-y-1">
                    <Label htmlFor={`goal-title-${idx}`} className="text-xs font-semibold text-gray-700">
                      Goal Title
                    </Label>
                    <Input
                      id={`goal-title-${idx}`}
                      value={row.title}
                      disabled={isLocked}
                      onChange={(e) => updateRow(idx, 'title', e.target.value)}
                      placeholder="Enter measurable goal objective"
                      className="bg-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`goal-weight-${idx}`} className="text-xs font-semibold text-gray-700">
                      Weight (%)
                    </Label>
                    <Input
                      id={`goal-weight-${idx}`}
                      type="number"
                      step="0.5"
                      min="0.5"
                      max="100"
                      value={row.weight}
                      disabled={isLocked}
                      onChange={(e) => updateRow(idx, 'weight', e.target.value)}
                      className="bg-white"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <Label htmlFor={`goal-desc-${idx}`} className="text-xs font-semibold text-gray-700">
                    Description / Deliverable Notes
                  </Label>
                  <Input
                    id={`goal-desc-${idx}`}
                    value={row.description}
                    disabled={isLocked}
                    onChange={(e) => updateRow(idx, 'description', e.target.value)}
                    placeholder="Optional description or deliverable criteria"
                    className="bg-white"
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        {!isLocked && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-gray-100">
            <Button type="button" variant="outline" size="sm" onClick={addGoalRow}>
              <Plus className="w-4 h-4" /> Add Custom Goal
            </Button>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={Boolean(submittingAction) || rows.length === 0}
                onClick={() => handleAction('save_draft')}
              >
                <Save className="w-4 h-4" />
                {submittingAction === 'save_draft' ? 'Saving...' : 'Save Draft'}
              </Button>

              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={Boolean(submittingAction) || rows.length === 0 || !weightMatchesTarget}
                onClick={() => handleAction('submit_for_approval')}
              >
                <Send className="w-4 h-4" />
                {submittingAction === 'submit_for_approval' ? 'Submitting...' : 'Submit for Approval'}
              </Button>

              {canApprove && (
                <Button
                  type="button"
                  size="sm"
                  disabled={Boolean(submittingAction) || rows.length === 0 || !weightMatchesTarget}
                  onClick={() => handleAction('approve')}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {submittingAction === 'approve' ? 'Approving...' : 'Approve Goals'}
                </Button>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
