'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Archive, AlertCircle, ChevronLeft, ChevronRight, Lock } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import EvaluationStatusBadge from '@/components/evaluations/EvaluationStatusBadge';

/**
 * Read-only Legacy Pre-Phase-04 Archive view backed strictly by GET /api/evaluations/legacy
 * ({ schemaVersion: { $ne: 2 }, isActive: true }).
 */
export default function LegacyArchivePanel({ title = 'Legacy Pre-Cycle Evaluation Archive' }) {
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 10, total: 0, totalPages: 1, hasNextPage: false });
  const [legacyWarning, setLegacyWarning] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadArchive = useCallback(async (page = 1) => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/evaluations/legacy?page=${page}&limit=10`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to load legacy evaluation archive');
      }
      setItems(Array.isArray(data.items) ? data.items : []);
      setPagination(data.pagination || { page: 1, limit: 10, total: 0, totalPages: 1, hasNextPage: false });
      setLegacyWarning(data.legacyWarning || '');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadArchive(1);
  }, [loadArchive]);

  return (
    <Card className="border-gray-200 bg-white shadow-sm">
      <CardHeader className="border-b border-gray-100 pb-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Archive className="w-5 h-5 text-slate-600" />
            <CardTitle className="text-lg font-bold text-gray-900">{title}</CardTitle>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 bg-slate-100 px-2.5 py-1 rounded-full">
            <Lock className="w-3.5 h-3.5" /> Read-Only Historical Record (`schemaVersion != 2`)
          </span>
        </div>
        {legacyWarning && (
          <p className="text-xs text-slate-500 mt-1">{legacyWarning}</p>
        )}
      </CardHeader>

      <CardContent className="pt-4">
        {loading ? (
          <div className="py-10 text-center text-sm text-gray-500 animate-pulse">
            Loading historical evaluation archive...
          </div>
        ) : error ? (
          <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : items.length === 0 ? (
          <div className="py-8 text-center text-sm text-gray-500 bg-gray-50 rounded-lg border border-dashed border-gray-200">
            No pre-Phase 04 legacy evaluations in your visible scope.
          </div>
        ) : (
          <div className="space-y-4">
            <div className="overflow-x-auto rounded-lg border border-gray-200">
              <table className="min-w-full text-sm text-left">
                <thead className="bg-gray-50 text-xs uppercase text-gray-600 border-b border-gray-200">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Evaluatee</th>
                    <th className="px-4 py-3 font-semibold">Type</th>
                    <th className="px-4 py-3 font-semibold">Evaluator</th>
                    <th className="px-4 py-3 font-semibold">Period</th>
                    <th className="px-4 py-3 font-semibold">Overall Score</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {items.map((ev) => {
                    const evaluateeLabel = ev.evaluatee
                      ? `${ev.evaluatee.firstName || ''} ${ev.evaluatee.lastName || ''}`.trim() ||
                        ev.evaluatee.email
                      : 'Employee';
                    const evaluatorLabel =
                      ev.evaluator === null
                        ? 'Anonymous Peer (Redacted)'
                        : ev.evaluator
                        ? `${ev.evaluator.firstName || ''} ${ev.evaluator.lastName || ''}`.trim() ||
                          ev.evaluator.email
                        : 'Redacted';

                    const start = ev.evaluationPeriod?.startDate
                      ? new Date(ev.evaluationPeriod.startDate).toLocaleDateString()
                      : '-';
                    const end = ev.evaluationPeriod?.endDate
                      ? new Date(ev.evaluationPeriod.endDate).toLocaleDateString()
                      : '-';

                    return (
                      <tr key={ev._id} className="hover:bg-gray-50">
                        <td className="px-4 py-3 font-medium text-gray-900">{evaluateeLabel}</td>
                        <td className="px-4 py-3 capitalize text-gray-700">{ev.evaluationType}</td>
                        <td className="px-4 py-3 text-gray-600">{evaluatorLabel}</td>
                        <td className="px-4 py-3 text-xs text-gray-500">
                          {start} – {end}
                        </td>
                        <td className="px-4 py-3 font-semibold text-gray-900">
                          {ev.overallScore !== undefined && ev.overallScore !== null
                            ? `${ev.overallScore}%`
                            : 'N/A'}
                        </td>
                        <td className="px-4 py-3">
                          <EvaluationStatusBadge status={ev.status} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {pagination.totalPages > 1 && (
              <div className="flex items-center justify-between text-xs text-gray-600">
                <span>
                  Page {pagination.page} of {pagination.totalPages} ({pagination.total} records)
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={pagination.page <= 1}
                    onClick={() => loadArchive(pagination.page - 1)}
                  >
                    <ChevronLeft className="w-4 h-4" /> Prev
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!pagination.hasNextPage}
                    onClick={() => loadArchive(pagination.page + 1)}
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
  );
}
