'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Users,
  FileSpreadsheet,
  AlertCircle,
  ArrowRight,
  Lock,
  BarChart3,
  EyeOff,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import EvaluationStatusBadge from '@/components/evaluations/EvaluationStatusBadge';
import LegacyArchivePanel from '@/components/evaluations/LegacyArchivePanel';

export default function UnitManagementEvaluationWorkspacePage() {
  const [profile, setProfile] = useState(null);
  const [hasUnitScope, setHasUnitScope] = useState(false);
  const [assignments, setAssignments] = useState([]);
  const [publishedTemplates, setPublishedTemplates] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ limit: '50' });
      if (statusFilter) qs.set('status', statusFilter);

      const [profRes, tplRes, assignRes] = await Promise.all([
        fetch('/api/profile'),
        fetch('/api/evaluation-templates?limit=20'),
        fetch(`/api/evaluation-assignments?${qs.toString()}`),
      ]);

      const [profData, tplData, assignData] = await Promise.all([
        profRes.json(),
        tplRes.json(),
        assignRes.json(),
      ]);

      const user = profData.user || null;
      setProfile(user);

      const isManagerApiOk = tplRes.ok;
      const isAuthorizedRole =
        user?.role === 'admin' || user?.role === 'team-leader' || isManagerApiOk;
      setHasUnitScope(isAuthorizedRole);

      if (!isAuthorizedRole) {
        setLoading(false);
        return;
      }

      if (!assignRes.ok) {
        throw new Error(assignData?.error || 'Failed to load unit assignments');
      }

      setPublishedTemplates(Array.isArray(tplData.items) ? tplData.items : []);
      setAssignments(Array.isArray(assignData.items) ? assignData.items : []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  if (!loading && !hasUnitScope) {
    return (
      <div className="max-w-2xl mx-auto mt-10">
        <Card className="border-red-200 bg-white">
          <CardContent className="p-8 text-center space-y-4">
            <Lock className="w-10 h-10 text-red-600 mx-auto" />
            <h1 className="text-xl font-bold text-gray-900">Unit Supervision Access Required</h1>
            <p className="text-sm text-gray-600">
              Only team leaders, delegated department managers (`Department.manager`), or administrators can access unit evaluation oversight (`403 Forbidden`).
            </p>
            <Link href="/evaluations">
              <Button variant="outline">Go to My Evaluations</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const myId = profile?.id ? String(profile.id) : '';
  const unitAssignments = assignments.filter(
    (a) => String(a.evaluatee?._id || a.evaluatee) !== myId
  );

  const statusCounts = unitAssignments.reduce((acc, a) => {
    const k = a.overallStatus || 'pending';
    acc[k] = (acc[k] || 0) + 1;
    return acc;
  }, {});

  return (
    <div className="max-w-7xl mx-auto space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-200 pb-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-gray-900 tracking-tight">
            Team Leader & Unit Evaluation Workspace
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Monitor unit evaluation progress, approve custom component goals, and inspect historical `orgSnapshot` assignments within your authorized organizational scope.
          </p>
        </div>

        <select
          aria-label="Filter unit assignment status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700"
        >
          <option value="">All Statuses</option>
          <option value="pending">pending</option>
          <option value="in_progress">in_progress</option>
          <option value="ready_for_review">ready_for_review</option>
          <option value="under_review">under_review</option>
          <option value="revision_requested">revision_requested</option>
          <option value="approved">approved</option>
          <option value="finalized">finalized</option>
        </select>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Unit Progress Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="border-gray-200 bg-white shadow-sm">
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-gray-500 text-xs font-semibold uppercase">
              <span>Scoped Staff</span>
              <Users className="w-4 h-4 text-[#3b41c5]" />
            </div>
            <p className="text-2xl font-bold text-gray-900 mt-2">{unitAssignments.length}</p>
          </CardContent>
        </Card>
        <Card className="border-gray-200 bg-white shadow-sm">
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-gray-500 text-xs font-semibold uppercase">
              <span>In Progress / Pending</span>
              <BarChart3 className="w-4 h-4 text-amber-600" />
            </div>
            <p className="text-2xl font-bold text-gray-900 mt-2">
              {(statusCounts.pending || 0) + (statusCounts.in_progress || 0)}
            </p>
          </CardContent>
        </Card>
        <Card className="border-gray-200 bg-white shadow-sm">
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-gray-500 text-xs font-semibold uppercase">
              <span>Finalized / Approved</span>
              <BarChart3 className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="text-2xl font-bold text-gray-900 mt-2">
              {(statusCounts.approved || 0) + (statusCounts.finalized || 0)}
            </p>
          </CardContent>
        </Card>
        <Card className="border-gray-200 bg-white shadow-sm">
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-gray-500 text-xs font-semibold uppercase">
              <span>Published Templates</span>
              <FileSpreadsheet className="w-4 h-4 text-sky-600" />
            </div>
            <p className="text-2xl font-bold text-gray-900 mt-2">{publishedTemplates.length}</p>
          </CardContent>
        </Card>
      </div>

      {/* Unit Assignments Table */}
      <Card className="border-gray-200 bg-white shadow-sm">
        <CardHeader className="border-b border-gray-100 pb-3">
          <CardTitle className="text-lg font-bold text-gray-900">
            Unit Assignments (Scoped by Historical `orgSnapshot`)
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-4">
          {loading ? (
            <div className="py-8 text-center text-sm text-gray-500 animate-pulse">
              Loading unit assignments...
            </div>
          ) : unitAssignments.length === 0 ? (
            <div className="py-8 text-center text-sm text-gray-500 bg-gray-50 rounded-lg border border-dashed border-gray-200">
              No unit or team assignments found within your authorized scope.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-gray-200">
              <table className="min-w-full text-sm text-left">
                <thead className="bg-gray-50 text-xs uppercase text-gray-600 border-b border-gray-200">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Employee</th>
                    <th className="px-4 py-3 font-semibold">Cycle</th>
                    <th className="px-4 py-3 font-semibold">Snapshot Unit / Team</th>
                    <th className="px-4 py-3 font-semibold">Goals</th>
                    <th className="px-4 py-3 font-semibold">Privacy State</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Manage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {unitAssignments.map((a) => (
                    <tr key={a._id} className="hover:bg-gray-50">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-gray-900">
                          {a.evaluatee?.firstName} {a.evaluatee?.lastName}
                        </div>
                        <div className="text-xs text-gray-500">{a.evaluatee?.employeeId || a.evaluatee?.email}</div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-indigo-800">{a.cycle?.code || '-'}</td>
                      <td className="px-4 py-3 text-xs text-gray-700">
                        {a.orgSnapshot?.departmentName || '-'} / {a.orgSnapshot?.teamName || 'None'}
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-700">
                        {(a.customGoals || []).length} configured
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-600">
                        {a.blindSelfEvaluationMasked ? (
                          <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                            <EyeOff className="w-3.5 h-3.5" /> Blind Self Masked
                          </span>
                        ) : (
                          <span>Standard Scope</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <EvaluationStatusBadge status={a.overallStatus} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link href={`/evaluations/assignments/${a._id}`}>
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

      {/* Published Templates Reference (Read-Only) */}
      {publishedTemplates.length > 0 && (
        <Card className="border-gray-200 bg-white shadow-sm">
          <CardHeader className="border-b border-gray-100 pb-3">
            <CardTitle className="text-base font-bold text-gray-900">
              Published Institutional Templates (Read-Only Reference)
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4 grid grid-cols-1 md:grid-cols-2 gap-3">
            {publishedTemplates.map((t) => (
              <div key={t._id} className="rounded-lg border border-gray-200 p-3 flex items-center justify-between">
                <div>
                  <p className="text-sm font-bold text-gray-900">
                    {t.templateKey} v{t.version} — {t.name}
                  </p>
                  <p className="text-xs text-gray-500">
                    Categories: {(t.applicableCategories || []).join(', ') || 'All'} | Policy: {t.missingComponentPolicy}
                  </p>
                </div>
                <EvaluationStatusBadge status={t.status} />
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <LegacyArchivePanel title="Unit Pre-Phase 04 Legacy Evaluation Archive" />
    </div>
  );
}
