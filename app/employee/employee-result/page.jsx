'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import EmployeeNavbar from '@/app/employee/shared/navbar/Navbar';
import { FileDown, FileSpreadsheet, AlertCircle, BarChart3 } from 'lucide-react';

export default function EmployeeEvaluationResultPage() {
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
        if (!profRes.ok) throw new Error(profBody.error || 'Failed to load profile');
        const userId = profBody.user?._id || profBody.user?.id;
        if (!userId) throw new Error('User ID unavailable');

        const repRes = await fetch(`/api/reports/evaluations/employee/${userId}`);
        const repBody = await repRes.json();
        if (!repRes.ok) throw new Error(repBody.error || 'Failed to load evaluation results');
        if (active) setSummary(repBody);
      } catch (err) {
        if (active) setError(err.message || 'Unable to load evaluation results');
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
    if (!summary?.employee?._id) return;
    try {
      setExporting(format);
      setError('');
      const params = new URLSearchParams({
        format,
        scope: 'employee',
        userId: summary.employee._id,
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
      link.download = `astu-my-evaluation-transcript.${format}`;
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

  const fullName = summary?.employee
    ? `${summary.employee.firstName || ''} ${summary.employee.lastName || ''}`.trim()
    : 'Employee';

  return (
    <div className="min-h-screen bg-[#f4f7fc] text-slate-900">
      <EmployeeNavbar />
      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-4">
            <Image
              src="/image/astuLogo.png"
              alt="ASTU Logo"
              width={56}
              height={56}
              className="object-contain shrink-0"
            />
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-indigo-700">
                Adama Science &amp; Technology University — EPMS
              </p>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
                Official Evaluation Results Transcript
              </h1>
              <p className="text-sm text-slate-600">
                {fullName} {summary?.employee?.employeeId ? `(${summary.employee.employeeId})` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={Boolean(exporting) || !summary?.employee?._id}
              onClick={() => handleDownload('pdf')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-700 text-white text-sm font-semibold hover:bg-indigo-800 disabled:opacity-50"
            >
              <FileDown className="w-4 h-4" />
              {exporting === 'pdf' ? 'Generating PDF...' : 'Download Transcript PDF'}
            </button>
            <button
              type="button"
              disabled={Boolean(exporting) || !summary?.employee?._id}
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
              <BarChart3 className="w-4 h-4" />
              Analytics Portal
            </Link>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs sm:text-sm text-amber-900">
          Only released or finalized evaluation results are displayed here. Draft scores and masked anonymous peer identities are withheld by server-side policy enforcement.
        </div>

        {loading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-600">
            Loading evaluation transcript...
          </div>
        ) : (
          <>
            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
              <h2 className="text-lg font-bold text-slate-900">
                Released v2 Evaluation Cycles ({summary?.cycles?.length || 0})
              </h2>
              {summary?.cycles?.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                        <th className="py-2 pr-4">Cycle</th>
                        <th className="py-2 pr-4">Status</th>
                        <th className="py-2 pr-4">Composite Score</th>
                        <th className="py-2 pr-4">Band</th>
                        <th className="py-2">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {summary.cycles.map((c) => (
                        <tr key={c.assignmentId}>
                          <td className="py-2.5 pr-4 font-medium">{c.cycle?.code} — {c.cycle?.name}</td>
                          <td className="py-2.5 pr-4">{c.overallStatus}</td>
                          <td className="py-2.5 pr-4 font-semibold text-indigo-700">
                            {c.compositeScore !== null && c.compositeScore !== undefined
                              ? `${c.compositeScore}%`
                              : 'Withheld'}
                          </td>
                          <td className="py-2.5 pr-4 text-slate-600">
                            {c.performanceBand || 'Unconfigured (DEC-07)'}
                          </td>
                          <td className="py-2.5">
                            <Link
                              href={`/evaluations/assignments/${c.assignmentId}`}
                              className="text-indigo-700 hover:underline font-medium"
                            >
                              View Dossier
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-slate-500">No v2 evaluation assignments available yet.</p>
              )}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-2">
              <h2 className="text-lg font-bold text-slate-900">
                Legacy Phase 01–03 Archive ({summary?.legacyV1Archive?.count || 0})
              </h2>
              <p className="text-xs text-slate-500">{summary?.legacyV1Archive?.note}</p>
              {summary?.legacyV1Archive?.items?.length ? (
                <ul className="divide-y divide-slate-100 text-sm pt-2">
                  {summary.legacyV1Archive.items.map((item) => (
                    <li key={item._id} className="py-2 flex justify-between">
                      <span>{item.evaluationType || item.type || 'Legacy Evaluation'} — {item.status}</span>
                      <span className="text-slate-500">
                        {item.createdAt ? new Date(item.createdAt).toLocaleDateString() : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-500">No archived v1 records found.</p>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
