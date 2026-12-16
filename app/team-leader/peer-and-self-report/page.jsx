'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import TeamLeaderNavbar from '@/app/employee/shared/team-leadernavbar/TeamLeaderNavbar';
import { FileDown, FileSpreadsheet, AlertCircle, BarChart3 } from 'lucide-react';

async function downloadTeamExport(format) {
  const res = await fetch(`/api/reports/evaluations/export?format=${format}&scope=summary&lang=bilingual`);
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error || `Export failed (${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `astu-unit-evaluation-report.${format}`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export default function TeamLeaderEvaluationReportPage() {
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        setLoading(true);
        const res = await fetch('/api/reports/evaluations/summary?limit=25');
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || 'Failed to load unit evaluation summary');
        if (active) setSummary(body);
      } catch (err) {
        if (active) setError(err.message || 'Unable to load reports');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  const handleExport = async (format) => {
    try {
      setExporting(format);
      setError('');
      await downloadTeamExport(format);
    } catch (err) {
      setError(err.message || 'Export failed');
    } finally {
      setExporting('');
    }
  };

  return (
    <div className="min-h-screen bg-[#f4f7fc] text-slate-900">
      <TeamLeaderNavbar />
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Unit & Team Evaluation Report</h1>
            <p className="text-sm text-slate-600 mt-1">
              Scoped to your assigned team or delegated unit under historical cycle snapshots.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={Boolean(exporting)}
              onClick={() => handleExport('pdf')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-700 text-white text-sm font-semibold hover:bg-indigo-800 disabled:opacity-50"
            >
              <FileDown className="w-4 h-4" />
              {exporting === 'pdf' ? 'Generating PDF...' : 'Download PDF'}
            </button>
            <button
              type="button"
              disabled={Boolean(exporting)}
              onClick={() => handleExport('csv')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-800 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50"
            >
              <FileSpreadsheet className="w-4 h-4" />
              {exporting === 'csv' ? 'Exporting CSV...' : 'Export CSV'}
            </button>
            <Link
              href="/evaluations/reports"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-100 text-slate-800 text-sm font-semibold hover:bg-slate-200"
            >
              <BarChart3 className="w-4 h-4" />
              Full Analytics Portal
            </Link>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {summary?.policyDisclosures && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs sm:text-sm text-amber-900 space-y-1">
            <p><strong>Statistical Privacy (REQ-17):</strong> {summary.policyDisclosures.statisticalNote}</p>
            <p><strong>Performance Bands (DEC-07):</strong> {summary.policyDisclosures.bandsNote}</p>
          </div>
        )}

        {loading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-600">
            Loading unit evaluation report...
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
            <h2 className="text-lg font-bold text-slate-900">
              Scoped Assignments ({summary?.completionSummary?.total || 0})
            </h2>
            {summary?.assignments?.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                      <th className="py-2 pr-4">Employee</th>
                      <th className="py-2 pr-4">Cycle</th>
                      <th className="py-2 pr-4">Snapshot Dept / Team</th>
                      <th className="py-2 pr-4">Status</th>
                      <th className="py-2">Composite Score</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {summary.assignments.map((row) => (
                      <tr key={row.assignmentId}>
                        <td className="py-2.5 pr-4 font-medium">{row.employeeName}</td>
                        <td className="py-2.5 pr-4 text-slate-600">{row.cycleCode}</td>
                        <td className="py-2.5 pr-4 text-slate-600">
                          {row.departmentName} {row.teamName ? `/ ${row.teamName}` : ''}
                        </td>
                        <td className="py-2.5 pr-4">{row.overallStatus}</td>
                        <td className="py-2.5 font-semibold">
                          {row.compositeScore !== null && row.compositeScore !== undefined
                            ? `${row.compositeScore}%`
                            : 'Withheld'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-sm text-slate-500">No assignments found within your team or delegated unit scope.</p>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
