'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  Play,
  Eye,
  AlertCircle,
  CheckCircle2,
  Lock,
  ShieldAlert,
  RefreshCw,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import EvaluationStatusBadge from '@/components/evaluations/EvaluationStatusBadge';
import PolicyUnconfiguredBanner from '@/components/evaluations/PolicyUnconfiguredBanner';

export default function AdminCycleDetailPage() {
  const params = useParams();
  const cycleId = params?.id;

  const [role, setRole] = useState(null);
  const [cycle, setCycle] = useState(null);
  const [completionSummary, setCompletionSummary] = useState({});
  const [dryRunResult, setDryRunResult] = useState(null);
  const [transitionReason, setTransitionReason] = useState('');
  const [editName, setEditName] = useState('');
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadCycle = useCallback(async ({ silent = false } = {}) => {
    if (!cycleId) return;
    if (!silent) setLoading(true);
    setError('');
    try {
      const profRes = await fetch('/api/profile');
      if (profRes.ok) {
        const prof = await profRes.json();
        setRole(prof.user?.role || 'employee');
        if (prof.user?.role !== 'admin') {
          setLoading(false);
          return;
        }
      }

      const res = await fetch(`/api/evaluation-cycles/${cycleId}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to load cycle details');
      setCycle(data.cycle);
      setEditName(data.cycle?.name || '');
      setCompletionSummary(data.completionSummary || {});
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [cycleId]);

  useEffect(() => {
    loadCycle();
  }, [loadCycle]);

  if (!loading && role && role !== 'admin') {
    return (
      <div className="max-w-2xl mx-auto mt-10">
        <Card className="border-red-200 bg-white">
          <CardContent className="p-8 text-center space-y-4">
            <Lock className="w-10 h-10 text-red-600 mx-auto" />
            <h1 className="text-xl font-bold text-gray-900">Administrator Access Required</h1>
            <Link href="/evaluations">
              <Button variant="outline">Back to Evaluations</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const handleRenameSave = async (e) => {
    e.preventDefault();
    if (!cycle) return;
    setWorking('patch');
    setError('');
    setSuccess('');
    try {
      const res = await fetch(`/api/evaluation-cycles/${cycle._id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lockVersion: cycle.lockVersion, name: editName }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to update cycle');
      setCycle(data);
      setSuccess('Cycle configuration saved.');
    } catch (err) {
      setError(err.message);
    } finally {
      setWorking('');
    }
  };

  const handleLaunch = async (dryRun) => {
    if (!cycle) return;
    setWorking(dryRun ? 'dryRun' : 'launch');
    setError('');
    setSuccess('');
    try {
      const res = await fetch(`/api/evaluation-cycles/${cycle._id}/launch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lockVersion: cycle.lockVersion, dryRun }),
      });
      const data = await res.json();
      if (!res.ok) {
        const detail = data?.details?.unmatchedEmployees
          ? ` (${data.details.unmatchedEmployees.length} unmatched employee categories)`
          : '';
        throw new Error(`${data?.error || 'Launch failed'}${detail}`);
      }

      if (dryRun) {
        setDryRunResult(data);
        setSuccess(
          `Dry-run preview complete (0 database writes): ${data.eligibleCount} eligible, ${data.skippedCount} skipped, ${data.unmatchedCount} unmatched.`
        );
      } else {
        setDryRunResult(null);
        setSuccess(`Cycle launched! Created ${data.createdCount} frozen EvaluationAssignments.`);
        await loadCycle({ silent: true });
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setWorking('');
    }
  };

  const handleTransition = async (action) => {
    if (!cycle) return;
    if (!transitionReason.trim()) {
      setError('An audit transition reason is required before changing cycle status.');
      return;
    }
    setWorking(action);
    setError('');
    setSuccess('');
    try {
      const res = await fetch(`/api/evaluation-cycles/${cycle._id}/transition`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lockVersion: cycle.lockVersion,
          action,
          reason: transitionReason.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || `Transition ${action} failed`);
      setCycle(data);
      setTransitionReason('');
      setSuccess(`Cycle transitioned to "${data.status}".`);
      await loadCycle({ silent: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setWorking('');
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-gray-200 pb-4">
        <div className="flex items-center gap-3">
          <Link href="/evaluations/admin/cycles">
            <Button variant="outline" size="sm">
              <ArrowLeft className="w-4 h-4" /> Cycles
            </Button>
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-extrabold text-gray-900">
                {cycle?.name || 'Cycle Details'}
              </h1>
              {cycle && <EvaluationStatusBadge status={cycle.status} />}
            </div>
            {cycle && (
              <p className="text-xs font-mono text-gray-500 mt-0.5">
                {cycle.code} | lockVersion: {cycle.lockVersion} |{' '}
                {new Date(cycle.periodStart).toLocaleDateString()} –{' '}
                {new Date(cycle.periodEnd).toLocaleDateString()}
              </p>
            )}
          </div>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={loadCycle}>
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </Button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {loading || !cycle ? (
        <Card className="h-40 animate-pulse bg-white" />
      ) : (
        <>
          <PolicyUnconfiguredBanner
            variant="info"
            title="Cycle Policy Configuration Snapshot"
            items={[
              `Grading Bands Gate: ${cycle.requirePerformanceBands ? 'Required' : 'Unconfigured / Optional (DEC-07)'}`,
              `Multi-Step Approval Gate: ${cycle.requireMultiStepApproval ? 'Required' : 'Unconfigured / Optional (COR-09)'}`,
              `Student Evaluation (DEC-08): ${cycle.enableStudentEvaluation ? 'Enabled' : 'Disabled'} | Appeals (DEC-09): ${cycle.appealConfig?.enabled ? 'Enabled' : 'Disabled'}`,
            ]}
          />

          {/* Dry-Run & Launch Controls */}
          {['draft', 'scheduled'].includes(cycle.status) && (
            <Card className="border-indigo-200 bg-white shadow-sm">
              <CardHeader className="border-b border-gray-100 pb-3">
                <CardTitle className="text-base font-bold text-gray-900">
                  Cohort Readiness Dry-Run & Launch
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-4 space-y-4">
                <p className="text-sm text-gray-600">
                  Run a zero-write dry-run first to inspect matched employees against published templates and `EmploymentAssignment` metadata before launching and freezing `orgSnapshot` records.
                </p>
                <div className="flex flex-wrap gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={Boolean(working)}
                    onClick={() => handleLaunch(true)}
                  >
                    <Eye className="w-4 h-4" />
                    {working === 'dryRun' ? 'Running Preview...' : 'Run Cohort Dry-Run (0 Writes)'}
                  </Button>
                  <Button
                    type="button"
                    disabled={Boolean(working)}
                    onClick={() => handleLaunch(false)}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    <Play className="w-4 h-4" />
                    {working === 'launch' ? 'Launching...' : 'Launch Cycle & Enroll Cohort'}
                  </Button>
                </div>

                {dryRunResult && (
                  <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-950 space-y-2">
                    <p className="font-bold">Dry-Run Cohort Readiness Result (Zero Database Writes)</p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      <div className="bg-white rounded-lg p-2.5 border border-sky-100">
                        Eligible Matched: <strong className="block text-lg text-emerald-700">{dryRunResult.eligibleCount}</strong>
                      </div>
                      <div className="bg-white rounded-lg p-2.5 border border-sky-100">
                        Skipped (Filter): <strong className="block text-lg text-gray-700">{dryRunResult.skippedCount}</strong>
                      </div>
                      <div className="bg-white rounded-lg p-2.5 border border-sky-100">
                        Unmatched Template: <strong className="block text-lg text-amber-700">{dryRunResult.unmatchedCount}</strong>
                      </div>
                      <div className="bg-white rounded-lg p-2.5 border border-sky-100">
                        DB Created: <strong className="block text-lg text-sky-700">{dryRunResult.createdCount}</strong>
                      </div>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Completion Summary */}
          <Card className="border-gray-200 bg-white shadow-sm">
            <CardHeader className="border-b border-gray-100 pb-3 flex flex-row items-center justify-between">
              <CardTitle className="text-base font-bold text-gray-900">
                Assignment Progress Breakdown
              </CardTitle>
              <Link href={`/evaluations/admin/assignments?cycleId=${cycle._id}`}>
                <Button size="sm" variant="outline">View Enrolled Assignments</Button>
              </Link>
            </CardHeader>
            <CardContent className="pt-4">
              {Object.keys(completionSummary).length === 0 ? (
                <p className="text-sm text-gray-500">No active assignments enrolled in this cycle yet.</p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {Object.entries(completionSummary).map(([statusKey, count]) => (
                    <div key={statusKey} className="rounded-xl border border-gray-200 p-3 bg-gray-50">
                      <EvaluationStatusBadge status={statusKey} />
                      <p className="text-2xl font-bold text-gray-900 mt-2">{count}</p>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Edit Cycle Name & Transitions */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {!['closed', 'archived'].includes(cycle.status) && (
              <Card className="border-gray-200 bg-white shadow-sm">
                <CardHeader className="border-b border-gray-100 pb-3">
                  <CardTitle className="text-base font-bold text-gray-900">Update Cycle Metadata</CardTitle>
                </CardHeader>
                <CardContent className="pt-4">
                  <form onSubmit={handleRenameSave} className="space-y-3">
                    <div>
                      <Label htmlFor="edit-cyc-name">Cycle Name</Label>
                      <Input
                        id="edit-cyc-name"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="mt-1 bg-white"
                      />
                    </div>
                    <Button type="submit" size="sm" disabled={Boolean(working)} className="bg-[#3b41c5] text-white">
                      {working === 'patch' ? 'Saving...' : 'Save Configuration'}
                    </Button>
                  </form>
                </CardContent>
              </Card>
            )}

            {['active', 'review_locked', 'closed'].includes(cycle.status) && (
              <Card className="border-gray-200 bg-white shadow-sm">
                <CardHeader className="border-b border-gray-100 pb-3">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="w-5 h-5 text-amber-600" />
                    <CardTitle className="text-base font-bold text-gray-900">
                      Audited State Transitions
                    </CardTitle>
                  </div>
                </CardHeader>
                <CardContent className="pt-4 space-y-3">
                  <div>
                    <Label htmlFor="trans-reason">Mandatory Audit Reason</Label>
                    <Input
                      id="trans-reason"
                      value={transitionReason}
                      onChange={(e) => setTransitionReason(e.target.value)}
                      placeholder="Document governance reason for cycle state transition"
                      className="mt-1 bg-white"
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {cycle.status === 'active' && (
                      <Button type="button" size="sm" variant="outline" disabled={Boolean(working)} onClick={() => handleTransition('lock_review')}>
                        Lock Review
                      </Button>
                    )}
                    {['review_locked', 'closed'].includes(cycle.status) && (
                      <Button type="button" size="sm" variant="outline" disabled={Boolean(working)} onClick={() => handleTransition('reopen')}>
                        Reopen Active
                      </Button>
                    )}
                    {['active', 'review_locked'].includes(cycle.status) && (
                      <Button type="button" size="sm" variant="secondary" disabled={Boolean(working)} onClick={() => handleTransition('close')}>
                        Close Cycle
                      </Button>
                    )}
                    {cycle.status === 'closed' && (
                      <Button type="button" size="sm" variant="destructive" disabled={Boolean(working)} onClick={() => handleTransition('archive')}>
                        Archive Cycle
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        </>
      )}
    </div>
  );
}
