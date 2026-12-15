'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ShieldCheck, AlertCircle, ArrowRight, Lock } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import EvaluationStatusBadge from '@/components/evaluations/EvaluationStatusBadge';

export default function EvaluationReviewQueuePage() {
  const [assignments, setAssignments] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const qs = new URLSearchParams({ limit: '50' });
      if (statusFilter) qs.set('status', statusFilter);

      const res = await fetch(`/api/evaluation-assignments?${qs.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Unable to load evaluation review queue');
      }
      setAssignments(Array.isArray(data.items) ? data.items : []);
    } catch (error) {
      setErr(error.message);
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-200 pb-4">
        <div>
          <h1 className="text-2xl font-extrabold text-gray-900 flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-[#3b41c5]" /> Review & Approval Queue
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Scoped oversight queue for multi-step approvals, finalization, and appeal adjudication within your organizational unit.
          </p>
        </div>
        <select
          aria-label="Filter queue status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium"
        >
          <option value="">All Scoped Assignments</option>
          <option value="ready_for_review">Ready for Review</option>
          <option value="under_review">Under Review</option>
          <option value="revision_requested">Revision Requested</option>
          <option value="approved">Approved (Awaiting Finalize)</option>
          <option value="finalized">Finalized</option>
          <option value="appealed">Appealed</option>
        </select>
      </div>

      {err && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{err}</span>
        </div>
      )}

      <Card className="border-gray-200 bg-white shadow-sm">
        <CardHeader className="border-b border-gray-100 pb-3">
          <CardTitle className="text-base font-bold text-gray-900">
            Scoped Assignments ({assignments.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-4">
          {loading ? (
            <div className="py-8 text-center text-sm text-gray-500 animate-pulse">Loading review queue...</div>
          ) : assignments.length === 0 ? (
            <div className="py-10 text-center text-sm text-gray-500 bg-gray-50 rounded-lg border border-dashed border-gray-200 flex flex-col items-center gap-2">
              <Lock className="w-6 h-6 text-gray-400" />
              <span>No assignments match this filter within your authorized scope.</span>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-gray-50 border-b border-gray-200 text-xs uppercase text-gray-600">
                  <tr>
                    <th className="px-4 py-3 text-left font-bold">Employee</th>
                    <th className="px-4 py-3 text-left font-bold">Cycle</th>
                    <th className="px-4 py-3 text-left font-bold">Snapshot Unit</th>
                    <th className="px-4 py-3 text-left font-bold">Status</th>
                    <th className="px-4 py-3 text-right font-bold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {assignments.map((a) => (
                    <tr key={a._id} className="hover:bg-gray-50/70">
                      <td className="px-4 py-3 font-medium text-gray-900">
                        {a.evaluatee?.firstName} {a.evaluatee?.lastName}
                        <span className="block text-xs text-gray-500">{a.evaluatee?.employeeId || a.evaluatee?.email}</span>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs">{a.cycle?.code || '-'}</td>
                      <td className="px-4 py-3 text-xs text-gray-600">{a.orgSnapshot?.departmentName || '-'}</td>
                      <td className="px-4 py-3">
                        <EvaluationStatusBadge status={a.overallStatus} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link href={`/evaluations/assignments/${a._id}`}>
                          <Button size="sm" variant="outline">
                            Review Dossier <ArrowRight className="w-4 h-4" />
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
