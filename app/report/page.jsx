'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import EvaluationsShell from '@/components/evaluations/EvaluationsShell';
import { FileDown, FileSpreadsheet, AlertCircle } from 'lucide-react';

export default function EvaluationReportPortalRedirectPage() {
  const [profile, setProfile] = useState(null);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        setLoading(true);
        const profRes = await fetch('/api/employee/profile');
        const profBody = await profRes.json();
        if (!profRes.ok) throw new Error(profBody.error || 'Authentication required');
        const profUser = profBody.user || {};
        const userId = profUser._id || profUser.id;
        if (active) setProfile({ ...profUser, _id: userId, id: userId });

        const repRes = await fetch(`/api/reports/evaluations/employee/${userId}`);
        const repBody = await repRes.json();
        if (!repRes.ok) throw new Error(repBody.error || 'Failed to load evaluation summary');
        if (active) setSummary(repBody);
      } catch (err) {
        if (active) setError(err.message || 'Unable to load evaluation reports');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  const handleDownload = async (format) => {
    if (!profile?._id) return;
    try {
      setExporting(format);
      setError('');
      const params = new URLSearchParams({
        format,
        scope: 'employee',
        userId: profile._id,
        lang: 'bilingual',
      });
      const res = await fetch(`/api/reports/evaluations/export?${params.toString()}`);
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || `Export failed (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `astu-evaluation-report.${format}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message || 'Export failed');
    } finally {
      setExporting('');
    }
  };

  return (
    <EvaluationsShell>
      <div className="space-y-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Employee Evaluation Report</h1>
            <p className="text-sm text-slate-600 mt-1">
              Replaced legacy form stub with authenticated, policy-filtered evaluation transcripts and exports.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={Boolean(exporting) || !profile?._id}
              onClick={() => handleDownload('pdf')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-700 text-white text-sm font-semibold hover:bg-indigo-800 disabled:opacity-50"
            >
              <FileDown className="w-4 h-4" />
              {exporting === 'pdf' ? 'Generating PDF...' : 'Download PDF'}
            </button>
            <button
              type="button"
              disabled={Boolean(exporting) || !profile?._id}
              onClick={() => handleDownload('csv')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-800 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50"
            >
              <FileSpreadsheet className="w-4 h-4" />
              {exporting === 'csv' ? 'Exporting CSV...' : 'Export CSV'}
            </button>
            <Link
              href="/evaluations/reports"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-100 text-slate-800 text-sm font-semibold hover:bg-slate-200"
            >
              Open Full Reports Workspace
            </Link>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-600">
            Loading report...
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
            <h2 className="text-lg font-bold text-slate-900 mb-3">
              Cycle History ({summary?.cycles?.length || 0})
            </h2>
            {summary?.cycles?.length ? (
              <ul className="divide-y divide-slate-100 text-sm">
                {summary.cycles.map((c) => (
                  <li key={c.assignmentId} className="py-3 flex items-center justify-between gap-4">
                    <div>
                      <p className="font-semibold text-slate-900">{c.cycle?.code} — {c.cycle?.name}</p>
                      <p className="text-xs text-slate-500">Status: {c.overallStatus} ({c.publicationState})</p>
                    </div>
                    <div className="text-right">
                      <span className="font-bold text-indigo-700">
                        {c.compositeScore !== null && c.compositeScore !== undefined
                          ? `${c.compositeScore}%`
                          : 'Withheld'}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">No v2 cycle assignments recorded yet.</p>
            )}
          </div>
        )}
      </div>
    </EvaluationsShell>
  );
}
