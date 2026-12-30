'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import EvaluationsShell from '@/components/evaluations/EvaluationsShell';
import {
  FileDown,
  FileSpreadsheet,
  RefreshCw,
  AlertCircle,
  Building2,
  Award,
  TrendingUp,
  Info,
  Archive,
} from 'lucide-react';

async function triggerReportDownload(params, fallbackFilename) {
  const qs = new URLSearchParams(params);
  const res = await fetch(`/api/reports/evaluations/export?${qs.toString()}`);
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error || `Export failed with status ${res.status}`);
  }
  const blob = await res.blob();
  const cd = res.headers.get('content-disposition') || '';
  const match = cd.match(/filename="([^"]+)"/i);
  const filename = match?.[1] || fallbackFilename;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export default function EvaluationReportsPage() {
  const [profile, setProfile] = useState(null);
  const [hasUnitManagement, setHasUnitManagement] = useState(false);
  const [cycles, setCycles] = useState([]);
  const [selectedCycleId, setSelectedCycleId] = useState('');
  const [exportLang, setExportLang] = useState('bilingual');
  const [activeTab, setActiveTab] = useState('personal');

  const [personalData, setPersonalData] = useState(null);
  const [orgData, setOrgData] = useState(null);
  const [orgPage, setOrgPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [exportingKey, setExportingKey] = useState('');
  const [error, setError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');

  const loadPersonal = useCallback(async (userId, cycleId) => {
    const qs = cycleId ? `?cycleId=${encodeURIComponent(cycleId)}` : '';
    const res = await fetch(`/api/reports/evaluations/employee/${userId}${qs}`);
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || 'Failed to load personal evaluation transcript');
    setPersonalData(body);
  }, []);

  const loadOrgAnalytics = useCallback(async (cycleId, page) => {
    const qs = new URLSearchParams({ page: String(page), limit: '20' });
    if (cycleId) qs.set('cycleId', cycleId);
    const res = await fetch(`/api/reports/evaluations/summary?${qs.toString()}`);
    if (res.status === 403) {
      setOrgData(null);
      return;
    }
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || 'Failed to load organizational analytics');
    setOrgData(body);
  }, []);

  const bootstrap = useCallback(async () => {
    try {
      setLoading(true);
      setError('');

      const profRes = await fetch('/api/employee/profile');
      const profBody = await profRes.json();
      if (!profRes.ok) throw new Error(profBody.error || 'Unable to load user profile');
      const rawUser = profBody.user || {};
      const resolvedId = rawUser._id || rawUser.id;
      const user = { ...rawUser, _id: resolvedId, id: resolvedId };
      setProfile(user);

      let unitMgmt = user.role === 'admin' || user.role === 'team-leader';
      try {
        const scopeRes = await fetch('/api/profile');
        if (scopeRes.ok) {
          const scopeData = await scopeRes.json();
          if (scopeData?.actorScope?.hasManagedScope) unitMgmt = true;
        }
      } catch {
        // fail closed safely
      }
      setHasUnitManagement(unitMgmt);

      try {
        const cycRes = await fetch('/api/evaluation-cycles?limit=50');
        if (cycRes.ok) {
          const cycBody = await cycRes.json();
          setCycles(cycBody.items || cycBody.cycles || cycBody.data || []);
        }
      } catch {
        // non-blocking
      }

      await loadPersonal(resolvedId, selectedCycleId);
      if (unitMgmt) {
        await loadOrgAnalytics(selectedCycleId, 1);
      }
    } catch (err) {
      setError(err.message || 'Unable to load evaluation reports');
    } finally {
      setLoading(false);
    }
  }, [loadOrgAnalytics, loadPersonal, selectedCycleId]);

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  const handleCycleChange = async (newCycleId) => {
    setSelectedCycleId(newCycleId);
    setOrgPage(1);
    if (!profile) return;
    try {
      setError('');
      await loadPersonal(profile._id, newCycleId);
      if (hasUnitManagement) {
        await loadOrgAnalytics(newCycleId, 1);
      }
    } catch (err) {
      setError(err.message || 'Filter update failed');
    }
  };

  const handlePageChange = async (nextPage) => {
    setOrgPage(nextPage);
    try {
      setError('');
      await loadOrgAnalytics(selectedCycleId, nextPage);
    } catch (err) {
      setError(err.message || 'Pagination failed');
    }
  };

  const handleDownload = async (scope, format, key) => {
    try {
      setExportingKey(key);
      setError('');
      setStatusMessage('');
      const params = {
        format,
        scope,
        lang: exportLang,
      };
      if (selectedCycleId) params.cycleId = selectedCycleId;
      if (scope === 'employee' && profile?._id) params.userId = profile._id;
      const ext = format === 'csv' ? 'csv' : 'pdf';
      await triggerReportDownload(params, `astu-evaluation-${scope}.${ext}`);
      setStatusMessage(`Downloaded ${scope} ${format.toUpperCase()} report.`);
    } catch (err) {
      setError(err.message || 'Report export failed');
    } finally {
      setExportingKey('');
    }
  };

  return (
    <EvaluationsShell>
      <div className="space-y-6 min-w-0">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-indigo-700">
              Phase 04E — Verified Reporting & Analytics
            </p>
            <h1 className="text-2xl font-bold text-slate-900 mt-1">
              Evaluation Transcripts & Analytics
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Server-side PDFKit (Noto Sans + Ge&apos;ez Ethiopic) and formula-safe UTF-8 CSV exports respecting historical snapshots and unreleased score privacy.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="report-cycle-filter" className="sr-only">
              Filter by evaluation cycle
            </label>
            <select
              id="report-cycle-filter"
              value={selectedCycleId}
              onChange={(e) => handleCycleChange(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-900 max-w-full"
            >
              <option value="">All Cycles</option>
              {cycles.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.code ? `${c.code} — ` : ''}{c.name}
                </option>
              ))}
            </select>

            <label htmlFor="report-lang-select" className="sr-only">
              PDF language mode
            </label>
            <select
              id="report-lang-select"
              value={exportLang}
              onChange={(e) => setExportLang(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-900"
            >
              <option value="bilingual">Bilingual (EN + አማርኛ)</option>
              <option value="en">English Only</option>
            </select>

            <button
              type="button"
              onClick={bootstrap}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="w-4 h-4" />
              Refresh
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 flex items-center gap-2" role="alert">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {statusMessage && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">
            {statusMessage}
          </div>
        )}

        {hasUnitManagement && (
          <div className="flex gap-2 border-b border-slate-200">
            <button
              type="button"
              onClick={() => setActiveTab('personal')}
              className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
                activeTab === 'personal'
                  ? 'border-indigo-700 text-indigo-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              My Transcript & Trends
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('org')}
              className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
                activeTab === 'org'
                  ? 'border-indigo-700 text-indigo-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Unit & Organizational Analytics
            </button>
          </div>
        )}

        {loading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-600 text-sm">
            Loading evaluation analytics...
          </div>
        ) : activeTab === 'personal' || !hasUnitManagement ? (
          <div className="space-y-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Personal Evaluation Transcript
                </h2>
                <p className="text-sm text-slate-600">
                  {personalData?.employee
                    ? `${personalData.employee.firstName} ${personalData.employee.lastName} (${personalData.employee.employeeId || 'ID N/A'}) — ${personalData.employee.department || 'No Department'}`
                    : 'Employee transcript'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={Boolean(exportingKey)}
                  onClick={() => handleDownload('employee', 'pdf', 'emp-pdf')}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-700 text-white text-sm font-semibold hover:bg-indigo-800 disabled:opacity-50"
                >
                  <FileDown className="w-4 h-4" />
                  {exportingKey === 'emp-pdf' ? 'Generating PDF...' : 'Download Transcript PDF'}
                </button>
                <button
                  type="button"
                  disabled={Boolean(exportingKey)}
                  onClick={() => handleDownload('employee', 'csv', 'emp-csv')}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-800 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  {exportingKey === 'emp-csv' ? 'Exporting CSV...' : 'Export CSV'}
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs sm:text-sm text-amber-900 flex items-start gap-2.5">
              <Info className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <strong>Policy Disclosure (DEC-07 / REQ-14):</strong> Unreleased or draft scores are withheld (<code>null</code>), anonymous peer identities remain masked, and institutional grading bands remain unconfigured until official ASTU HR Senate approval.
              </div>
            </div>

            {/* Cross-Cycle Trends */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2 mb-4">
                <TrendingUp className="w-4 h-4 text-indigo-700" />
                Cross-Cycle Released Score History ({personalData?.crossCycleTrends?.length || 0})
              </h3>
              {personalData?.crossCycleTrends?.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                        <th className="py-2 pr-4">Cycle</th>
                        <th className="py-2 pr-4">Snapshot Dept</th>
                        <th className="py-2 pr-4">Template / Scale</th>
                        <th className="py-2 pr-4">Composite Score</th>
                        <th className="py-2">Band</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {personalData.crossCycleTrends.map((t, idx) => (
                        <tr key={`${t.cycleCode}-${idx}`}>
                          <td className="py-2.5 pr-4 font-medium text-slate-900">
                            {t.cycleCode} — {t.cycleName}
                          </td>
                          <td className="py-2.5 pr-4 text-slate-600">{t.departmentName || 'N/A'}</td>
                          <td className="py-2.5 pr-4 text-slate-600">
                            {t.templateKey || 'Template'} ({t.scaleRange || 'N/A'})
                          </td>
                          <td className="py-2.5 pr-4 font-semibold text-indigo-700">
                            {t.compositeScore !== null && t.compositeScore !== undefined ? `${t.compositeScore}%` : '—'}
                          </td>
                          <td className="py-2.5 text-slate-600">
                            {t.performanceBand || 'Unconfigured (DEC-07)'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-slate-500">
                  No finalized or released cycle scores are available yet for this account.
                </p>
              )}
            </div>

            {/* Active / Historical Cycle Assignments */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2 mb-4">
                <Award className="w-4 h-4 text-indigo-700" />
                Evaluation Cycles ({personalData?.cycles?.length || 0})
              </h3>
              {personalData?.cycles?.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                        <th className="py-2 pr-4">Cycle</th>
                        <th className="py-2 pr-4">Status</th>
                        <th className="py-2 pr-4">Release State</th>
                        <th className="py-2 pr-4">Composite</th>
                        <th className="py-2 pr-4">Acknowledged</th>
                        <th className="py-2">Workspace</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {personalData.cycles.map((c) => (
                        <tr key={c.assignmentId}>
                          <td className="py-2.5 pr-4 font-medium text-slate-900">
                            {c.cycle?.code} — {c.cycle?.name}
                          </td>
                          <td className="py-2.5 pr-4">
                            <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700">
                              {c.overallStatus}
                            </span>
                          </td>
                          <td className="py-2.5 pr-4 text-slate-600">{c.publicationState}</td>
                          <td className="py-2.5 pr-4 font-semibold">
                            {c.compositeScore !== null && c.compositeScore !== undefined
                              ? `${c.compositeScore}%`
                              : 'Withheld'}
                          </td>
                          <td className="py-2.5 pr-4 text-slate-600">{c.acknowledged ? 'Yes' : 'No'}</td>
                          <td className="py-2.5">
                            <Link
                              href={`/evaluations/assignments/${c.assignmentId}`}
                              className="text-indigo-700 hover:underline font-medium"
                            >
                              Open Dossier
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-slate-500">No v2 evaluation cycle assignments found.</p>
              )}
            </div>

            {/* Read-Only Legacy v1 Archive */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2 mb-2">
                <Archive className="w-4 h-4 text-slate-600" />
                Legacy Phase 01–03 Archive ({personalData?.legacyV1Archive?.count || 0})
              </h3>
              <p className="text-xs text-slate-500 mb-3">
                {personalData?.legacyV1Archive?.note}
              </p>
              {personalData?.legacyV1Archive?.items?.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                        <th className="py-2 pr-4">Type</th>
                        <th className="py-2 pr-4">Status</th>
                        <th className="py-2 pr-4">Evaluator</th>
                        <th className="py-2">Submitted</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {personalData.legacyV1Archive.items.map((item) => (
                        <tr key={item._id}>
                          <td className="py-2 pr-4 font-medium">{item.evaluationType || item.type || 'Legacy'}</td>
                          <td className="py-2 pr-4">{item.status}</td>
                          <td className="py-2 pr-4 text-slate-600">
                            {item.evaluator?.firstName
                              ? `${item.evaluator.firstName} ${item.evaluator.lastName || ''}`
                              : 'Masked'}
                          </td>
                          <td className="py-2 text-slate-600">
                            {item.createdAt ? new Date(item.createdAt).toLocaleDateString() : 'N/A'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-slate-500">No legacy v1 records.</p>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Organizational & Unit Analytics
                </h2>
                <p className="text-sm text-slate-600">
                  Scoped to historical launch snapshots ({orgData?.scope?.isAdmin ? 'System-wide Admin' : 'Managed Organizational Scope'}).
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={Boolean(exportingKey)}
                  onClick={() => handleDownload('summary', 'pdf', 'org-pdf')}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-700 text-white text-sm font-semibold hover:bg-indigo-800 disabled:opacity-50"
                >
                  <FileDown className="w-4 h-4" />
                  {exportingKey === 'org-pdf' ? 'Generating PDF...' : 'Download Summary PDF'}
                </button>
                <button
                  type="button"
                  disabled={Boolean(exportingKey)}
                  onClick={() => handleDownload('summary', 'csv', 'org-csv')}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-800 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  {exportingKey === 'org-csv' ? 'Exporting CSV...' : 'Export Summary CSV'}
                </button>
              </div>
            </div>

            {orgData?.policyDisclosures && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs sm:text-sm text-amber-900 space-y-1">
                <p><strong>Statistical Privacy (REQ-17 / REP-05):</strong> {orgData.policyDisclosures.statisticalNote}</p>
                <p><strong>Grading Bands (DEC-07):</strong> {orgData.policyDisclosures.bandsNote}</p>
              </div>
            )}

            {orgData?.completionSummary && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
                  <p className="text-xs font-medium text-slate-500 uppercase">Total In-Scope</p>
                  <p className="text-2xl font-bold text-slate-900 mt-1">{orgData.completionSummary.total}</p>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
                  <p className="text-xs font-medium text-slate-500 uppercase">Ready / In Review</p>
                  <p className="text-2xl font-bold text-indigo-700 mt-1">
                    {(orgData.completionSummary.ready_for_review || 0) + (orgData.completionSummary.under_review || 0)}
                  </p>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
                  <p className="text-xs font-medium text-slate-500 uppercase">Finalized</p>
                  <p className="text-2xl font-bold text-emerald-700 mt-1">
                    {(orgData.completionSummary.finalized || 0) + (orgData.completionSummary.appeal_resolved || 0)}
                  </p>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
                  <p className="text-xs font-medium text-slate-500 uppercase">Acknowledged</p>
                  <p className="text-2xl font-bold text-slate-900 mt-1">{orgData.completionSummary.acknowledgedCount || 0}</p>
                </div>
              </div>
            )}

            {/* Unit Snapshot Summaries */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2 mb-4">
                <Building2 className="w-4 h-4 text-indigo-700" />
                Department Snapshot Breakdown
              </h3>
              {orgData?.unitSummaries?.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                        <th className="py-2 pr-4">Department (Launch Snapshot)</th>
                        <th className="py-2 pr-4">Total</th>
                        <th className="py-2 pr-4">Finalized</th>
                        <th className="py-2 pr-4">Group Average</th>
                        <th className="py-2">Statistical Gate</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {orgData.unitSummaries.map((u) => (
                        <tr key={u.departmentId || u.departmentName}>
                          <td className="py-2.5 pr-4 font-medium text-slate-900">{u.departmentName}</td>
                          <td className="py-2.5 pr-4">{u.completion?.total || 0}</td>
                          <td className="py-2.5 pr-4">{u.finalizedCount}</td>
                          <td className="py-2.5 pr-4 font-semibold">
                            {u.avgCompositeScore !== null && u.avgCompositeScore !== undefined
                              ? `${u.avgCompositeScore}%`
                              : 'Withheld (null)'}
                          </td>
                          <td className="py-2.5 text-xs text-slate-600">{u.statisticalStatus}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-slate-500">No unit assignments found for this filter.</p>
              )}
            </div>

            {/* Scoped Assignments Table */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-base font-bold text-slate-900">
                  Assignment Export Preview ({orgData?.pagination?.total || 0} total)
                </h3>
                {orgData?.pagination && orgData.pagination.totalPages > 1 && (
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      disabled={orgPage <= 1}
                      onClick={() => handlePageChange(orgPage - 1)}
                      className="px-2.5 py-1 rounded border border-slate-300 disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <span>
                      Page {orgData.pagination.page} of {orgData.pagination.totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={orgPage >= orgData.pagination.totalPages}
                      onClick={() => handlePageChange(orgPage + 1)}
                      className="px-2.5 py-1 rounded border border-slate-300 disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                )}
              </div>
              {orgData?.assignments?.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                        <th className="py-2 pr-4">Employee</th>
                        <th className="py-2 pr-4">Cycle</th>
                        <th className="py-2 pr-4">Snapshot Dept / Team</th>
                        <th className="py-2 pr-4">Status</th>
                        <th className="py-2">Composite</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {orgData.assignments.map((row) => (
                        <tr key={row.assignmentId}>
                          <td className="py-2.5 pr-4 font-medium text-slate-900">
                            {row.employeeName} <span className="text-xs text-slate-500">({row.employeeId})</span>
                          </td>
                          <td className="py-2.5 pr-4 text-slate-600">{row.cycleCode}</td>
                          <td className="py-2.5 pr-4 text-slate-600">
                            {row.departmentName} {row.teamName ? `/ ${row.teamName}` : ''}
                          </td>
                          <td className="py-2.5 pr-4">
                            <span className="px-2 py-0.5 rounded-full text-xs bg-slate-100 text-slate-700">
                              {row.overallStatus}
                            </span>
                          </td>
                          <td className="py-2.5 font-semibold">
                            {row.compositeScore !== null && row.compositeScore !== undefined
                              ? `${row.compositeScore}%`
                              : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-slate-500">No assignments match the active filter.</p>
              )}
            </div>
          </div>
        )}
      </div>
    </EvaluationsShell>
  );
}
