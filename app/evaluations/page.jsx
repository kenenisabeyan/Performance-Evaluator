'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ClipboardCheck,
  CalendarClock,
  AlertCircle,
  ArrowRight,
  FileText,
  Users,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import EvaluationStatusBadge from '@/components/evaluations/EvaluationStatusBadge';
import PolicyUnconfiguredBanner from '@/components/evaluations/PolicyUnconfiguredBanner';
import LegacyArchivePanel from '@/components/evaluations/LegacyArchivePanel';

export default function EmployeeEvaluationHubPage() {
  const [profile, setProfile] = useState(null);
  const [cycles, setCycles] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadHub = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [profRes, cycRes, assignRes] = await Promise.all([
        fetch('/api/profile'),
        fetch('/api/evaluation-cycles?limit=20'),
        fetch('/api/evaluation-assignments?limit=50'),
      ]);

      const [profData, cycData, assignData] = await Promise.all([
        profRes.json(),
        cycRes.json(),
        assignRes.json(),
      ]);

      if (!assignRes.ok) throw new Error(assignData?.error || 'Failed to load evaluation assignments');

      setProfile(profData.user || null);
      setCycles(Array.isArray(cycData.items) ? cycData.items : []);
      setAssignments(Array.isArray(assignData.items) ? assignData.items : []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHub();
  }, [loadHub]);

  const myId = profile?.id ? String(profile.id) : '';
  const myAssignments = assignments.filter(
    (a) => String(a.evaluatee?._id || a.evaluatee) === myId
  );
  const raterDuties = assignments.filter(
    (a) =>
      String(a.evaluatee?._id || a.evaluatee) !== myId &&
      (a.raters || []).some((r) => String(r.evaluator?._id || r.evaluator) === myId)
  );

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-200 pb-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-gray-900 tracking-tight">
            My Evaluation Workspace
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Review your active evaluation cycle enrollments, manage custom goals, and browse historical pre-cycle records.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/employee/self-evaluation-form">
            <Button variant="outline" size="sm">
              <FileText className="w-4 h-4" /> Legacy Self Form
            </Button>
          </Link>
          <Link href="/employee/peer-evaluation">
            <Button variant="outline" size="sm">
              <Users className="w-4 h-4" /> Legacy Peer Form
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
        variant="info"
        title="Phase 04 Evaluation Execution Notice"
        items={[
          'You can manage custom goals (`PUT /goals`), prepare drafts, submit evaluations (`/submit`), attach private supporting evidence, acknowledge finalized results, and view action inbox alerts while keeping legacy evaluation records preserved.',
          'Institutional HR weights, grading bands, approval hierarchies, and post-finalization appeal windows stay disabled until confirmed by ASTU HR (`REQ-01`–`REQ-17`).',
        ]}
      />

      {/* Personal Cycle Status & Assignments */}
      <Card className="border-gray-200 bg-white shadow-sm">
        <CardHeader className="border-b border-gray-100 pb-3">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="w-5 h-5 text-[#3b41c5]" />
            <CardTitle className="text-lg font-bold text-gray-900">
              My Enrolled Cycle Assignments
            </CardTitle>
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          {loading ? (
            <div className="py-8 text-center text-sm text-gray-500 animate-pulse">
              Loading your evaluation assignments...
            </div>
          ) : myAssignments.length === 0 ? (
            <div className="py-8 text-center text-sm text-gray-500 bg-gray-50 rounded-lg border border-dashed border-gray-200">
              You have no active Phase 04 evaluation cycle assignments yet.
            </div>
          ) : (
            <div className="space-y-4">
              {myAssignments.map((a) => (
                <div
                  key={a._id}
                  className="rounded-xl border border-gray-200 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-gray-50/50"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 bg-indigo-50 text-indigo-800 rounded">
                        {a.cycle?.code || 'CYCLE'}
                      </span>
                      <span className="font-bold text-gray-900">{a.cycle?.name || 'Evaluation Cycle'}</span>
                      <EvaluationStatusBadge status={a.overallStatus} />
                    </div>
                    <p className="text-xs text-gray-500">
                      Snapshot Unit: {a.orgSnapshot?.departmentName || '-'} | Team:{' '}
                      {a.orgSnapshot?.teamName || 'None'} | Custom Goals: {(a.customGoals || []).length}
                    </p>
                    <p className="text-xs text-gray-500">
                      Final Composite Score:{' '}
                      <strong>
                        {a.finalScoreSummary?.compositeScore !== null &&
                        a.finalScoreSummary?.compositeScore !== undefined
                          ? `${a.finalScoreSummary.compositeScore}%`
                          : 'Pending Release'}
                      </strong>
                    </p>
                  </div>

                  <Link href={`/evaluations/assignments/${a._id}`}>
                    <Button size="sm" className="bg-[#3b41c5] hover:bg-[#2f34a2] text-white">
                      Open Dossier <ArrowRight className="w-4 h-4" />
                    </Button>
                  </Link>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Assigned Rater Duties */}
      {raterDuties.length > 0 && (
        <Card className="border-gray-200 bg-white shadow-sm">
          <CardHeader className="border-b border-gray-100 pb-3">
            <div className="flex items-center gap-2">
              <CalendarClock className="w-5 h-5 text-emerald-700" />
              <CardTitle className="text-base font-bold text-gray-900">
                Assignments Where I Am an Assigned Rater
              </CardTitle>
            </div>
          </CardHeader>
          <CardContent className="pt-4 space-y-3">
            {raterDuties.map((a) => (
              <div
                key={a._id}
                className="rounded-xl border border-gray-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <p className="font-semibold text-gray-900">
                    {a.evaluatee?.firstName} {a.evaluatee?.lastName} ({a.cycle?.code})
                  </p>
                  <p className="text-xs text-gray-500">
                    Unit Snapshot: {a.orgSnapshot?.departmentName || '-'} | Status: {a.overallStatus}
                  </p>
                </div>
                <Link href={`/evaluations/assignments/${a._id}`}>
                  <Button size="sm" variant="outline">
                    Open Workspace <ArrowRight className="w-3.5 h-3.5" />
                  </Button>
                </Link>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Active Cycles Overview */}
      {cycles.length > 0 && (
        <Card className="border-gray-200 bg-white shadow-sm">
          <CardHeader className="border-b border-gray-100 pb-3">
            <CardTitle className="text-base font-bold text-gray-900">Visible Cycle Schedules</CardTitle>
          </CardHeader>
          <CardContent className="pt-4 grid grid-cols-1 md:grid-cols-2 gap-3">
            {cycles.map((c) => (
              <div key={c._id} className="rounded-lg border border-gray-200 p-3 flex items-center justify-between">
                <div>
                  <p className="text-sm font-bold text-gray-900">{c.name}</p>
                  <p className="text-xs text-gray-500">
                    {new Date(c.periodStart).toLocaleDateString()} – {new Date(c.periodEnd).toLocaleDateString()}
                  </p>
                </div>
                <EvaluationStatusBadge status={c.status} />
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <LegacyArchivePanel title="My Read-Only Pre-Phase 04 Evaluation Archive" />
    </div>
  );
}
