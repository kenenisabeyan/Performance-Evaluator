'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  FileSpreadsheet,
  CalendarClock,
  ShieldCheck,
  AlertCircle,
  ArrowRight,
  BarChart3,
  Lock,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import EvaluationStatusBadge from '@/components/evaluations/EvaluationStatusBadge';
import PolicyUnconfiguredBanner from '@/components/evaluations/PolicyUnconfiguredBanner';
import LegacyArchivePanel from '@/components/evaluations/LegacyArchivePanel';

export default function AdminEvaluationHubPage() {
  const [role, setRole] = useState(null);
  const [templates, setTemplates] = useState([]);
  const [cycles, setCycles] = useState([]);
  const [totalAssignments, setTotalAssignments] = useState(0);
  const [activeCompletion, setActiveCompletion] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadOverview = useCallback(async () => {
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

      const [tplRes, cycRes, assignRes] = await Promise.all([
        fetch('/api/evaluation-templates?limit=50'),
        fetch('/api/evaluation-cycles?limit=50'),
        fetch('/api/evaluation-assignments?limit=1'),
      ]);

      const [tplData, cycData, assignData] = await Promise.all([
        tplRes.json(),
        cycRes.json(),
        assignRes.json(),
      ]);

      if (!tplRes.ok) throw new Error(tplData?.error || 'Failed to load templates');
      if (!cycRes.ok) throw new Error(cycData?.error || 'Failed to load cycles');
      if (!assignRes.ok) throw new Error(assignData?.error || 'Failed to load assignments');

      const tplItems = Array.isArray(tplData.items) ? tplData.items : [];
      const cycItems = Array.isArray(cycData.items) ? cycData.items : [];
      setTemplates(tplItems);
      setCycles(cycItems);
      setTotalAssignments(assignData.pagination?.total || 0);

      const activeCycles = cycItems.filter((c) => ['active', 'review_locked'].includes(c.status)).slice(0, 4);
      if (activeCycles.length > 0) {
        const summaries = await Promise.all(
          activeCycles.map(async (c) => {
            const r = await fetch(`/api/evaluation-cycles/${c._id}`);
            if (!r.ok) return [c._id, {}];
            const d = await r.json();
            return [c._id, d.completionSummary || {}];
          })
        );
        setActiveCompletion(Object.fromEntries(summaries));
      } else {
        setActiveCompletion({});
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  if (!loading && role && role !== 'admin') {
    return (
      <div className="max-w-2xl mx-auto mt-10">
        <Card className="border-red-200 bg-white">
          <CardContent className="p-8 text-center space-y-4">
            <Lock className="w-10 h-10 text-red-600 mx-auto" />
            <h1 className="text-xl font-bold text-gray-900">Administrator Access Required</h1>
            <p className="text-sm text-gray-600">
              Evaluation template and cycle configuration endpoints are restricted strictly to system administrators (`403 Forbidden`).
            </p>
            <Link href="/evaluations">
              <Button variant="outline">Return to Evaluation Hub</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const publishedTemplates = templates.filter((t) => t.status === 'published').length;
  const activeCyclesCount = cycles.filter((c) => c.status === 'active').length;
  const unconfiguredBandsCount = templates.filter(
    (t) => !t.performanceBands || t.performanceBands.length === 0
  ).length;
  const unconfiguredChainCount = templates.filter(
    (t) => !t.approvalChainTemplate || t.approvalChainTemplate.length === 0
  ).length;

  return (
    <div className="max-w-7xl mx-auto space-y-8">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-gray-200 pb-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-gray-900 tracking-tight">
            Admin Evaluation Management Hub
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Configure evaluation blueprints, launch institutional cycles, monitor enrollment progress, and audit HR policy gates.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/evaluations/admin/templates">
            <Button variant="outline" size="sm">Manage Templates</Button>
          </Link>
          <Link href="/evaluations/admin/cycles">
            <Button size="sm" className="bg-[#3b41c5] hover:bg-[#2f34a2] text-white">
              Manage Cycles
            </Button>
          </Link>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <PolicyUnconfiguredBanner
        title="ASTU Institutional HR Policy Gates (`DEC-07`, `DEC-08`, `DEC-09`, `COR-09`)"
        items={[
          `${unconfiguredBandsCount} of ${templates.length} templates leave performanceBands intentionally unconfigured ([]) until ASTU HR grading bands are signed off.`,
          `${unconfiguredChainCount} of ${templates.length} templates leave approvalChainTemplate empty ([]) until official hierarchy steps are confirmed.`,
          'Student course evaluation (DEC-08) and self-service appeals (DEC-09) remain disabled by default across cycles.',
        ]}
      />

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[1, 2, 3].map((i) => (
            <Card key={i} className="h-32 animate-pulse bg-white" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <Link href="/evaluations/admin/templates" className="block group">
            <Card className="h-full border-gray-200 bg-white shadow-sm group-hover:shadow-md group-hover:border-indigo-200 transition-all">
              <CardContent className="p-6 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="p-2.5 rounded-xl bg-indigo-50 text-[#3b41c5]">
                    <FileSpreadsheet className="w-6 h-6" />
                  </div>
                  <ArrowRight className="w-4 h-4 text-gray-400 group-hover:text-[#3b41c5]" />
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                    Evaluation Templates
                  </p>
                  <p className="text-2xl font-bold text-gray-900 mt-1">{templates.length}</p>
                  <p className="text-xs text-gray-500 mt-1">{publishedTemplates} published & immutable</p>
                </div>
              </CardContent>
            </Card>
          </Link>

          <Link href="/evaluations/admin/cycles" className="block group">
            <Card className="h-full border-gray-200 bg-white shadow-sm group-hover:shadow-md group-hover:border-emerald-200 transition-all">
              <CardContent className="p-6 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-700">
                    <CalendarClock className="w-6 h-6" />
                  </div>
                  <ArrowRight className="w-4 h-4 text-gray-400 group-hover:text-emerald-700" />
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                    Evaluation Cycles
                  </p>
                  <p className="text-2xl font-bold text-gray-900 mt-1">{cycles.length}</p>
                  <p className="text-xs text-gray-500 mt-1">{activeCyclesCount} currently active</p>
                </div>
              </CardContent>
            </Card>
          </Link>

          <Link href="/evaluations/admin/assignments" className="block group">
            <Card className="h-full border-gray-200 bg-white shadow-sm group-hover:shadow-md group-hover:border-sky-200 transition-all">
              <CardContent className="p-6 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="p-2.5 rounded-xl bg-sky-50 text-sky-700">
                    <ShieldCheck className="w-6 h-6" />
                  </div>
                  <ArrowRight className="w-4 h-4 text-gray-400 group-hover:text-sky-700" />
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                    Enrolled Assignments
                  </p>
                  <p className="text-2xl font-bold text-gray-900 mt-1">{totalAssignments}</p>
                  <p className="text-xs text-gray-500 mt-1">
                    Point-in-time `orgSnapshot` rosters
                  </p>
                </div>
              </CardContent>
            </Card>
          </Link>
        </div>
      )}

      {/* Cycle Progress & Status Dashboard */}
      <Card className="border-gray-200 bg-white shadow-sm">
        <CardHeader className="border-b border-gray-100 pb-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-[#3b41c5]" />
              <CardTitle className="text-lg font-bold text-gray-900">
                Institutional Cycle Progress Dashboard
              </CardTitle>
            </div>
            <Link href="/evaluations/admin/cycles" className="text-xs font-semibold text-[#3b41c5] hover:underline">
              View All Cycles
            </Link>
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          {cycles.length === 0 ? (
            <div className="py-8 text-center text-sm text-gray-500 bg-gray-50 rounded-lg border border-dashed border-gray-200">
              No evaluation cycles configured yet. Create a published template first, then configure a cycle.
            </div>
          ) : (
            <div className="space-y-4">
              {cycles.slice(0, 6).map((c) => {
                const summary = activeCompletion[c._id] || {};
                const summaryEntries = Object.entries(summary);
                return (
                  <div
                    key={c._id}
                    className="rounded-xl border border-gray-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-gray-50/50"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold px-2 py-0.5 bg-indigo-50 text-indigo-800 rounded">
                          {c.code}
                        </span>
                        <span className="font-bold text-gray-900">{c.name}</span>
                        <EvaluationStatusBadge status={c.status} />
                      </div>
                      <p className="text-xs text-gray-500">
                        Period: {new Date(c.periodStart).toLocaleDateString()} –{' '}
                        {new Date(c.periodEnd).toLocaleDateString()} | Type: {c.cycleType}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      {summaryEntries.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {summaryEntries.map(([st, cnt]) => (
                            <span
                              key={st}
                              className="text-xs bg-white border border-gray-200 px-2.5 py-1 rounded-full text-gray-700"
                            >
                              {st.replace(/_/g, ' ')}: <strong>{cnt}</strong>
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-xs text-gray-400">No assignments enrolled yet</span>
                      )}
                      <Link href={`/evaluations/admin/cycles/${c._id}`}>
                        <Button size="sm" variant="outline">
                          Open Cycle
                        </Button>
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <LegacyArchivePanel title="Institution-Wide Pre-Phase 04 Legacy Archive" />
    </div>
  );
}
