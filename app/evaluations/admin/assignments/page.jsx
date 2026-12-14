'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ShieldCheck,
  UserPlus,
  AlertCircle,
  CheckCircle2,
  Lock,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import EvaluationStatusBadge from '@/components/evaluations/EvaluationStatusBadge';

const OVERALL_STATUSES = [
  'pending',
  'in_progress',
  'ready_for_review',
  'under_review',
  'revision_requested',
  'approved',
  'finalized',
  'appealed',
  'appeal_resolved',
  'exempt',
];

export default function AdminAssignmentsPage() {
  const [role, setRole] = useState(null);
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 1, hasNextPage: false });
  const [cycles, setCycles] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [employees, setEmployees] = useState([]);

  const [cycleFilter, setCycleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [showEnroll, setShowEnroll] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [enrollForm, setEnrollForm] = useState({ cycleId: '', evaluateeId: '', templateId: '' });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadAssignments = useCallback(async (page = 1) => {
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

      const qs = new URLSearchParams({ page: String(page), limit: '20' });
      if (cycleFilter) qs.set('cycleId', cycleFilter);
      if (statusFilter) qs.set('status', statusFilter);

      const [assignRes, cycRes, tplRes, empRes] = await Promise.all([
        fetch(`/api/evaluation-assignments?${qs.toString()}`),
        fetch('/api/evaluation-cycles?limit=50'),
        fetch('/api/evaluation-templates?status=published&limit=50'),
        fetch('/api/admin/employees?isActive=true&approvalStatus=approved&limit=100'),
      ]);

      const [assignData, cycData, tplData, empData] = await Promise.all([
        assignRes.json(),
        cycRes.json(),
        tplRes.json(),
        empRes.json(),
      ]);

      if (!assignRes.ok) throw new Error(assignData?.error || 'Failed to load assignments');

      setItems(Array.isArray(assignData.items) ? assignData.items : []);
      setPagination(assignData.pagination || { page: 1, limit: 20, total: 0, totalPages: 1, hasNextPage: false });
      setCycles(Array.isArray(cycData.items) ? cycData.items : []);
      setTemplates(Array.isArray(tplData.items) ? tplData.items : []);
      setEmployees(Array.isArray(empData.employees) ? empData.employees : []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [cycleFilter, statusFilter]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      const c = sp.get('cycleId');
      if (c) setCycleFilter(c);
    }
  }, []);

  useEffect(() => {
    loadAssignments(1);
  }, [loadAssignments]);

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

  const handleEnroll = async (e) => {
    e.preventDefault();
    setEnrolling(true);
    setError('');
    setSuccess('');
    try {
      const res = await fetch('/api/evaluation-assignments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(enrollForm),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to enroll employee');
      setSuccess('Employee enrolled cleanly with frozen orgSnapshot and templateSnapshot.');
      setShowEnroll(false);
      await loadAssignments(1);
    } catch (err) {
      setError(err.message);
    } finally {
      setEnrolling(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-200 pb-4">
        <div>
          <h1 className="text-2xl font-extrabold text-gray-900">Evaluation Assignments Directory</h1>
          <p className="text-sm text-gray-500 mt-1">
            Inspect frozen cycle snapshots, custom-goal statuses, and enroll individual eligible employees.
          </p>
        </div>
        <Button
          type="button"
          onClick={() => setShowEnroll((v) => !v)}
          className="bg-[#3b41c5] hover:bg-[#2f34a2] text-white"
        >
          <UserPlus className="w-4 h-4" /> Enroll Employee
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

      {showEnroll && (
        <Card className="border-indigo-200 bg-white shadow-md">
          <CardHeader className="border-b border-gray-100 pb-3">
            <CardTitle className="text-base font-bold text-gray-900">
              Individual Cycle Enrollment (`POST /api/evaluation-assignments`)
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            <form onSubmit={handleEnroll} className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
              <div>
                <Label>Target Cycle</Label>
                <select
                  required
                  value={enrollForm.cycleId}
                  onChange={(e) => setEnrollForm((p) => ({ ...p, cycleId: e.target.value }))}
                  className="mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">Select cycle...</option>
                  {cycles.map((c) => (
                    <option key={c._id} value={c._id}>
                      {c.code} — {c.name} ({c.status})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label>Eligible Employee</Label>
                <select
                  required
                  value={enrollForm.evaluateeId}
                  onChange={(e) => setEnrollForm((p) => ({ ...p, evaluateeId: e.target.value }))}
                  className="mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">Select active approved employee...</option>
                  {employees.map((emp) => (
                    <option key={emp._id} value={emp._id}>
                      {emp.employeeId || emp.email} — {emp.firstName} {emp.lastName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label>Published Template</Label>
                <select
                  required
                  value={enrollForm.templateId}
                  onChange={(e) => setEnrollForm((p) => ({ ...p, templateId: e.target.value }))}
                  className="mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">Select published template...</option>
                  {templates.map((t) => (
                    <option key={t._id} value={t._id}>
                      {t.templateKey} v{t.version} — {t.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-3 flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setShowEnroll(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={enrolling} className="bg-[#3b41c5] text-white">
                  {enrolling ? 'Enrolling...' : 'Confirm Enrollment'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Filters & Directory */}
      <Card className="border-gray-200 bg-white shadow-sm">
        <CardHeader className="border-b border-gray-100 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#3b41c5]" />
            <CardTitle className="text-base font-bold text-gray-900">Enrolled Assignments</CardTitle>
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Filter by cycle"
              value={cycleFilter}
              onChange={(e) => setCycleFilter(e.target.value)}
              className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium"
            >
              <option value="">All Cycles</option>
              {cycles.map((c) => (
                <option key={c._id} value={c._id}>{c.code}</option>
              ))}
            </select>
            <select
              aria-label="Filter by assignment status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium"
            >
              <option value="">All Statuses</option>
              {OVERALL_STATUSES.map((st) => (
                <option key={st} value={st}>{st}</option>
              ))}
            </select>
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          {loading ? (
            <div className="py-8 text-center text-sm text-gray-500 animate-pulse">Loading assignments...</div>
          ) : items.length === 0 ? (
            <div className="py-8 text-center text-sm text-gray-500 bg-gray-50 rounded-lg border border-dashed border-gray-200">
              No evaluation assignments match your current filter.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="overflow-x-auto rounded-lg border border-gray-200">
                <table className="min-w-full text-sm text-left">
                  <thead className="bg-gray-50 text-xs uppercase text-gray-600 border-b border-gray-200">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Employee</th>
                      <th className="px-4 py-3 font-semibold">Cycle</th>
                      <th className="px-4 py-3 font-semibold">Snapshot Unit / Team</th>
                      <th className="px-4 py-3 font-semibold">Category</th>
                      <th className="px-4 py-3 font-semibold">Custom Goals</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 font-semibold text-right">Dossier</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {items.map((a) => (
                      <tr key={a._id} className="hover:bg-gray-50">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-gray-900">
                            {a.evaluatee?.firstName} {a.evaluatee?.lastName}
                          </div>
                          <div className="text-xs text-gray-500">{a.evaluatee?.employeeId || a.evaluatee?.email}</div>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-indigo-800">{a.cycle?.code || '-'}</td>
                        <td className="px-4 py-3 text-xs text-gray-700">
                          {a.orgSnapshot?.departmentName || 'Unassigned'} / {a.orgSnapshot?.teamName || 'No Team'}
                        </td>
                        <td className="px-4 py-3 text-xs capitalize text-gray-600">
                          {a.orgSnapshot?.employeeCategory || '-'}
                        </td>
                        <td className="px-4 py-3 text-xs text-gray-600">
                          {(a.customGoals || []).length} goals
                        </td>
                        <td className="px-4 py-3">
                          <EvaluationStatusBadge status={a.overallStatus} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Link href={`/evaluations/assignments/${a._id}`}>
                            <Button size="sm" variant="outline">Open</Button>
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {pagination.totalPages > 1 && (
                <div className="flex items-center justify-between text-xs text-gray-600">
                  <span>Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)</span>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={pagination.page <= 1}
                      onClick={() => loadAssignments(pagination.page - 1)}
                    >
                      <ChevronLeft className="w-4 h-4" /> Prev
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!pagination.hasNextPage}
                      onClick={() => loadAssignments(pagination.page + 1)}
                    >
                      Next <ChevronRight className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
