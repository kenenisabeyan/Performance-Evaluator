'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  CalendarClock,
  Plus,
  AlertCircle,
  CheckCircle2,
  Lock,
  ArrowRight,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import EvaluationStatusBadge from '@/components/evaluations/EvaluationStatusBadge';
import PolicyUnconfiguredBanner from '@/components/evaluations/PolicyUnconfiguredBanner';

const CYCLE_TYPES = ['annual', 'biannual', 'semester', 'quarterly', 'probation', 'custom'];
const CATEGORIES = ['academic', 'administrative', 'technical', 'management', 'other'];

export default function AdminCyclesPage() {
  const [role, setRole] = useState(null);
  const [cycles, setCycles] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [publishedTemplates, setPublishedTemplates] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [form, setForm] = useState({
    code: '',
    name: '',
    cycleType: 'semester',
    calendarLabel: '',
    periodStart: '',
    periodEnd: '',
    categories: [],
    unitIds: [],
    boundTemplateId: '',
    peerAnonymity: 'anonymous',
    releaseDetailsToEvaluateeOn: 'finalized',
    blindSupervisorUntilSelfSubmitted: true,
    requirePerformanceBands: false,
    requireMultiStepApproval: false,
  });

  const loadData = useCallback(async () => {
    setLoading(true);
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

      const qs = new URLSearchParams({ limit: '50' });
      if (statusFilter) qs.set('status', statusFilter);

      const [cycRes, deptRes, tplRes] = await Promise.all([
        fetch(`/api/evaluation-cycles?${qs.toString()}`),
        fetch('/api/admin/departments?limit=100'),
        fetch('/api/evaluation-templates?status=published&limit=50'),
      ]);
      const [cycData, deptData, tplData] = await Promise.all([
        cycRes.json(),
        deptRes.json(),
        tplRes.json(),
      ]);

      if (!cycRes.ok) throw new Error(cycData?.error || 'Failed to load cycles');
      setCycles(Array.isArray(cycData.items) ? cycData.items : []);
      setDepartments(Array.isArray(deptData.departments) ? deptData.departments : []);
      setPublishedTemplates(Array.isArray(tplData.items) ? tplData.items : []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  if (!loading && role && role !== 'admin') {
    return (
      <div className="max-w-2xl mx-auto mt-10">
        <Card className="border-red-200 bg-white">
          <CardContent className="p-8 text-center space-y-4">
            <Lock className="w-10 h-10 text-red-600 mx-auto" />
            <h1 className="text-xl font-bold text-gray-900">Administrator Access Required</h1>
            <p className="text-sm text-gray-600">
              Evaluation cycle administration is restricted strictly to administrators (`403 Forbidden`).
            </p>
            <Link href="/evaluations">
              <Button variant="outline">Back to Evaluations</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const toggleItem = (key, val) => {
    setForm((prev) => {
      const exists = prev[key].includes(val);
      return {
        ...prev,
        [key]: exists ? prev[key].filter((x) => x !== val) : [...prev[key], val],
      };
    });
  };

  const handleCreateCycle = async (e) => {
    e.preventDefault();
    setCreating(true);
    setError('');
    setSuccess('');

    try {
      const boundTpl = publishedTemplates.find((t) => t._id === form.boundTemplateId);
      const templateBindings = boundTpl
        ? [
            {
              templateId: boundTpl._id,
              templateVersion: boundTpl.version,
              ...(form.categories[0] ? { employeeCategory: form.categories[0] } : {}),
            },
          ]
        : [];

      const payload = {
        code: form.code.trim().toUpperCase(),
        name: form.name.trim(),
        cycleType: form.cycleType,
        calendarLabel: form.calendarLabel.trim(),
        periodStart: form.periodStart,
        periodEnd: form.periodEnd,
        requirePerformanceBands: form.requirePerformanceBands,
        enableStudentEvaluation: false,
        requireMultiStepApproval: form.requireMultiStepApproval,
        appealConfig: { enabled: false, windowDays: null, adjudicatorRule: null },
        eligibilityRules: {
          categories: form.categories,
          unitIds: form.unitIds,
          excludeStatuses: ['terminated', 'retired', 'inactive', 'suspended'],
        },
        templateBindings,
        visibilityPolicy: {
          peerAnonymity: form.peerAnonymity,
          blindSupervisorUntilSelfSubmitted: form.blindSupervisorUntilSelfSubmitted,
          releaseDetailsToEvaluateeOn: form.releaseDetailsToEvaluateeOn,
          minPeersForAggregate: null,
          minGroupSizeForStats: null,
        },
      };

      const res = await fetch('/api/evaluation-cycles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        const detail = Array.isArray(data?.details) ? `: ${data.details.join('; ')}` : '';
        throw new Error(`${data?.error || 'Failed to create cycle'}${detail}`);
      }

      setSuccess(`Created draft cycle ${data.code}. Run Cohort Dry-Run Preview on the cycle page before launching.`);
      setShowCreate(false);
      setForm((p) => ({ ...p, code: '', name: '' }));
      await loadData();
    } catch (err) {
      setError(err.message);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-200 pb-4">
        <div>
          <h1 className="text-2xl font-extrabold text-gray-900">Evaluation Cycle Management</h1>
          <p className="text-sm text-gray-500 mt-1">
            Configure cycle dates, cohort eligibility filters, visibility policies, dry-run enrollment, and lifecycle state transitions.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter cycle status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700"
          >
            <option value="">All Statuses</option>
            <option value="draft">Draft</option>
            <option value="scheduled">Scheduled</option>
            <option value="active">Active</option>
            <option value="review_locked">Review Locked</option>
            <option value="closed">Closed</option>
            <option value="archived">Archived</option>
          </select>
          <Button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="bg-[#3b41c5] hover:bg-[#2f34a2] text-white"
          >
            <Plus className="w-4 h-4" /> New Cycle
          </Button>
        </div>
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

      <PolicyUnconfiguredBanner
        variant="info"
        title="Cycle Launch Policy Safety Locks Active"
        items={[
          'Student evaluation (DEC-08) and self-service appeals (DEC-09) remain locked off until officially authorized.',
          'Enabling "Require Performance Bands" or "Require Multi-Step Approval" blocks launch (422) if bound templates lack configured bands or approval chains.',
        ]}
      />

      {showCreate && (
        <Card className="border-indigo-200 bg-white shadow-md">
          <CardHeader className="border-b border-gray-100">
            <CardTitle className="text-lg font-bold text-gray-900">Create Draft Evaluation Cycle</CardTitle>
          </CardHeader>
          <CardContent className="pt-5">
            <form onSubmit={handleCreateCycle} className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div>
                  <Label htmlFor="cyc-code">Cycle Code</Label>
                  <Input
                    id="cyc-code"
                    required
                    value={form.code}
                    onChange={(e) => setForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
                    placeholder="e.g. ASTU-2026-S2"
                    className="mt-1 bg-white"
                  />
                </div>
                <div className="md:col-span-2">
                  <Label htmlFor="cyc-name">Cycle Name</Label>
                  <Input
                    id="cyc-name"
                    required
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="Cycle title"
                    className="mt-1 bg-white"
                  />
                </div>
                <div>
                  <Label htmlFor="cyc-type">Cycle Type</Label>
                  <select
                    id="cyc-type"
                    value={form.cycleType}
                    onChange={(e) => setForm((p) => ({ ...p, cycleType: e.target.value }))}
                    className="mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm"
                  >
                    {CYCLE_TYPES.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <Label htmlFor="cyc-start">Period Start</Label>
                  <Input
                    id="cyc-start"
                    type="date"
                    required
                    value={form.periodStart}
                    onChange={(e) => setForm((p) => ({ ...p, periodStart: e.target.value }))}
                    className="mt-1 bg-white"
                  />
                </div>
                <div>
                  <Label htmlFor="cyc-end">Period End</Label>
                  <Input
                    id="cyc-end"
                    type="date"
                    required
                    value={form.periodEnd}
                    onChange={(e) => setForm((p) => ({ ...p, periodEnd: e.target.value }))}
                    className="mt-1 bg-white"
                  />
                </div>
                <div>
                  <Label htmlFor="cyc-tpl">Explicit Bound Published Template (Optional)</Label>
                  <select
                    id="cyc-tpl"
                    value={form.boundTemplateId}
                    onChange={(e) => setForm((p) => ({ ...p, boundTemplateId: e.target.value }))}
                    className="mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">Auto-match by staff category</option>
                    {publishedTemplates.map((t) => (
                      <option key={t._id} value={t._id}>
                        {t.templateKey} v{t.version} — {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Eligible Employee Categories (Empty = All Categories)</Label>
                  <div className="flex flex-wrap gap-2">
                    {CATEGORIES.map((c) => {
                      const active = form.categories.includes(c);
                      return (
                        <button
                          key={c}
                          type="button"
                          onClick={() => toggleItem('categories', c)}
                          className={`px-3 py-1 rounded-full text-xs font-semibold border capitalize ${
                            active
                              ? 'bg-[#3b41c5] text-white border-[#3b41c5]'
                              : 'bg-white text-gray-700 border-gray-300'
                          }`}
                        >
                          {c}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <Label>Eligible Organizational Units (Empty = All Active Units)</Label>
                  <div className="max-h-28 overflow-y-auto rounded-lg border border-gray-200 p-2 bg-gray-50 flex flex-wrap gap-1.5">
                    {departments.map((d) => {
                      const active = form.unitIds.includes(d._id);
                      return (
                        <button
                          key={d._id}
                          type="button"
                          onClick={() => toggleItem('unitIds', d._id)}
                          className={`px-2.5 py-1 rounded text-xs font-medium border ${
                            active
                              ? 'bg-indigo-700 text-white border-indigo-700'
                              : 'bg-white text-gray-700 border-gray-300'
                          }`}
                        >
                          {d.code} — {d.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 rounded-xl border border-gray-200 bg-gray-50 p-4">
                <div>
                  <Label className="text-xs">Peer Anonymity Policy (DEC-03)</Label>
                  <select
                    value={form.peerAnonymity}
                    onChange={(e) => setForm((p) => ({ ...p, peerAnonymity: e.target.value }))}
                    className="mt-1 w-full rounded-md border border-gray-300 bg-white px-2.5 py-2 text-xs"
                  >
                    <option value="anonymous">anonymous (Default)</option>
                    <option value="supervisor_visible">supervisor_visible</option>
                    <option value="open">open</option>
                  </select>
                </div>
                <div>
                  <Label className="text-xs">Release Results To Evaluatee On</Label>
                  <select
                    value={form.releaseDetailsToEvaluateeOn}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, releaseDetailsToEvaluateeOn: e.target.value }))
                    }
                    className="mt-1 w-full rounded-md border border-gray-300 bg-white px-2.5 py-2 text-xs"
                  >
                    <option value="finalized">finalized (Default)</option>
                    <option value="approved">approved</option>
                  </select>
                </div>
                <div className="flex flex-col justify-center gap-2 text-xs text-gray-700 pt-2">
                  <label className="inline-flex items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      checked={form.blindSupervisorUntilSelfSubmitted}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, blindSupervisorUntilSelfSubmitted: e.target.checked }))
                      }
                    />
                    Blind Supervisor Until Submitted
                  </label>
                  <label className="inline-flex items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      checked={form.requirePerformanceBands}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, requirePerformanceBands: e.target.checked }))
                      }
                    />
                    Require Grading Bands (Blocks if empty)
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-2 border-t border-gray-100">
                <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={creating} className="bg-[#3b41c5] hover:bg-[#2f34a2] text-white">
                  {creating ? 'Creating...' : 'Create Draft Cycle'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Cycle Table */}
      <Card className="border-gray-200 bg-white shadow-sm">
        <CardHeader className="border-b border-gray-100 pb-3">
          <div className="flex items-center gap-2">
            <CalendarClock className="w-5 h-5 text-[#3b41c5]" />
            <CardTitle className="text-base font-bold text-gray-900">Evaluation Cycles</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          {loading ? (
            <div className="py-8 text-center text-sm text-gray-500 animate-pulse">Loading cycles...</div>
          ) : cycles.length === 0 ? (
            <div className="py-8 text-center text-sm text-gray-500 bg-gray-50 rounded-lg border border-dashed border-gray-200">
              No evaluation cycles found. Click <strong>New Cycle</strong> to create a draft evaluation period.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-gray-200">
              <table className="min-w-full text-sm text-left">
                <thead className="bg-gray-50 text-xs uppercase text-gray-600 border-b border-gray-200">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Code</th>
                    <th className="px-4 py-3 font-semibold">Cycle Name</th>
                    <th className="px-4 py-3 font-semibold">Type</th>
                    <th className="px-4 py-3 font-semibold">Window</th>
                    <th className="px-4 py-3 font-semibold">Visibility</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Manage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {cycles.map((c) => (
                    <tr key={c._id} className="hover:bg-gray-50">
                      <td className="px-4 py-3 font-mono text-xs font-bold text-indigo-800">{c.code}</td>
                      <td className="px-4 py-3 font-semibold text-gray-900">{c.name}</td>
                      <td className="px-4 py-3 capitalize text-gray-700">{c.cycleType}</td>
                      <td className="px-4 py-3 text-xs text-gray-600">
                        {new Date(c.periodStart).toLocaleDateString()} –{' '}
                        {new Date(c.periodEnd).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-600">
                        {c.visibilityPolicy?.peerAnonymity || 'anonymous'} /{' '}
                        {c.visibilityPolicy?.releaseDetailsToEvaluateeOn || 'finalized'}
                      </td>
                      <td className="px-4 py-3">
                        <EvaluationStatusBadge status={c.status} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link href={`/evaluations/admin/cycles/${c._id}`}>
                          <Button size="sm" variant="outline">
                            Manage <ArrowRight className="w-3.5 h-3.5" />
                          </Button>
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
