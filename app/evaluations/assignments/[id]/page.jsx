'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  Building2,
  FileSpreadsheet,
  Users,
  AlertCircle,
  CheckCircle2,
  EyeOff,
  Save,
  Send,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import EvaluationStatusBadge from '@/components/evaluations/EvaluationStatusBadge';
import CustomGoalsManager from '@/components/evaluations/CustomGoalsManager';
import EvidenceAttachmentPanel from '@/components/evaluations/EvidenceAttachmentPanel';
import AssignmentWorkflowActions from '@/components/evaluations/AssignmentWorkflowActions';

export default function AssignmentDossierPage() {
  const params = useParams();
  const assignmentId = params?.id;

  const [profile, setProfile] = useState(null);
  const [canManageUnit, setCanManageUnit] = useState(false);
  const [assignment, setAssignment] = useState(null);
  const [myDrafts, setMyDrafts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Draft note workspace for assigned component rater (POST /api/evaluations/save-draft)
  const [activeCompKey, setActiveCompKey] = useState('');
  const [ratingsByCrit, setRatingsByCrit] = useState({});
  const [strengthNote, setStrengthNote] = useState('');
  const [savingDraft, setSavingDraft] = useState(false);
  const [submittingEval, setSubmittingEval] = useState(false);
  const [draftMsg, setDraftMsg] = useState('');
  const [draftErr, setDraftErr] = useState('');

  const loadDossier = useCallback(async ({ silent = false } = {}) => {
    if (!assignmentId) return;
    if (!silent) setLoading(true);
    setError('');
    try {
      const [profRes, assignRes, draftRes] = await Promise.all([
        fetch('/api/profile'),
        fetch(`/api/evaluation-assignments/${assignmentId}`),
        fetch(`/api/evaluations?assignmentId=${assignmentId}&mine=true&schemaVersion=2`),
      ]);

      const [profData, assignData] = await Promise.all([
        profRes.json(),
        assignRes.json(),
      ]);

      setProfile(profData.user || null);
      setCanManageUnit(
        Boolean(
          profData?.actorScope?.hasManagedScope ||
            profData.user?.role === 'admin' ||
            profData.user?.role === 'team-leader'
        )
      );

      if (!assignRes.ok) {
        throw new Error(assignData?.error || 'You do not have permission to view this assignment');
      }

      setAssignment(assignData);

      if (draftRes.ok) {
        const draftList = await draftRes.json();
        setMyDrafts(Array.isArray(draftList) ? draftList : []);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [assignmentId]);

  useEffect(() => {
    loadDossier();
  }, [loadDossier]);

  const myId = profile?.id ? String(profile.id) : '';
  const myAssignedComponents = useMemo(() => {
    if (!assignment || !myId) return [];
    const raterComps = new Set(
      (assignment.raters || [])
        .filter((r) => String(r.evaluator?._id || r.evaluator) === myId && r.status !== 'exempt')
        .map((r) => r.componentKey)
    );
    return (assignment.templateSnapshot?.components || []).filter((c) =>
      raterComps.has(c.componentKey)
    );
  }, [assignment, myId]);

  const selectedComp = useMemo(
    () =>
      myAssignedComponents.find((c) => c.componentKey === activeCompKey) ||
      myAssignedComponents[0] ||
      null,
    [myAssignedComponents, activeCompKey]
  );

  const lastLoadedDraftKeyRef = useRef('');
  useEffect(() => {
    if (!selectedComp) return;
    const existing = myDrafts.find((d) => d.componentKey === selectedComp.componentKey);
    const syncKey = `${selectedComp.componentKey}:${existing ? existing.lockVersion : 'none'}`;
    if (lastLoadedDraftKeyRef.current === syncKey) return;
    lastLoadedDraftKeyRef.current = syncKey;

    if (existing) {
      const map = {};
      for (const cr of existing.criteria || []) {
        if (cr.criterionKey && cr.rawRating !== null && cr.rawRating !== undefined) {
          map[cr.criterionKey] = String(cr.rawRating);
        }
      }
      setRatingsByCrit(map);
      setStrengthNote((existing.strengths || [])[0] || '');
    } else {
      setRatingsByCrit({});
      setStrengthNote('');
    }
  }, [selectedComp, myDrafts]);

  const buildCriteriaResponses = () => {
    const criteriaResponses = [];
    for (const sec of selectedComp?.sections || []) {
      for (const cr of sec.criteria || []) {
        const val = ratingsByCrit[cr.criterionKey];
        if (val !== undefined && val !== '') {
          criteriaResponses.push({
            criterionKey: cr.criterionKey,
            rawRating: Number(val),
          });
        }
      }
    }
    if (selectedComp?.allowCustomGoals) {
      const compGoals = (assignment?.customGoals || []).filter(
        (g) => g.componentKey === selectedComp.componentKey && ['approved', 'locked'].includes(g.status)
      );
      for (const g of compGoals) {
        const val = ratingsByCrit[g.goalId];
        if (val !== undefined && val !== '') {
          criteriaResponses.push({
            criterionKey: g.goalId,
            rawRating: Number(val),
          });
        }
      }
    }
    return criteriaResponses;
  };

  const handleSaveDraft = async (e) => {
    e.preventDefault();
    if (!selectedComp || !assignment) return;
    setSavingDraft(true);
    setDraftMsg('');
    setDraftErr('');

    try {
      const criteriaResponses = buildCriteriaResponses();
      const existing = myDrafts.find((d) => d.componentKey === selectedComp.componentKey);
      const res = await fetch('/api/evaluations/save-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assignmentId: assignment._id,
          componentKey: selectedComp.componentKey,
          ...(existing ? { lockVersion: existing.lockVersion } : {}),
          criteriaResponses,
          strengths: strengthNote.trim() ? [strengthNote.trim()] : [],
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const detail = Array.isArray(data?.details) ? `: ${data.details.join('; ')}` : '';
        throw new Error(`${data?.error || 'Failed to save draft'}${detail}`);
      }
      setDraftMsg(
        `Draft saved cleanly (overall preview: ${
          data.overallScore !== undefined && data.overallScore !== null
            ? `${data.overallScore}%`
            : 'Incomplete'
        }). Submit when all required ratings are complete.`
      );
      await loadDossier({ silent: true });
    } catch (err) {
      setDraftErr(err.message);
    } finally {
      setSavingDraft(false);
    }
  };

  const handleSubmitComponent = async () => {
    if (!selectedComp || !assignment) return;
    setSubmittingEval(true);
    setDraftMsg('');
    setDraftErr('');
    try {
      const criteriaResponses = buildCriteriaResponses();
      const existing = myDrafts.find((d) => d.componentKey === selectedComp.componentKey);
      const res = await fetch('/api/evaluations/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assignmentId: assignment._id,
          componentKey: selectedComp.componentKey,
          ...(existing ? { lockVersion: existing.lockVersion } : {}),
          criteriaResponses,
          strengths: strengthNote.trim() ? [strengthNote.trim()] : [],
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const detail = Array.isArray(data?.details) ? `: ${data.details.join('; ')}` : '';
        throw new Error(`${data?.error || 'Failed to submit evaluation'}${detail}`);
      }
      setDraftMsg(
        `Evaluation submitted cleanly (locked score: ${data.evaluation?.overallScore ?? '-'}%). Assignment status: ${data.overallStatus}.`
      );
      await loadDossier({ silent: true });
    } catch (err) {
      setDraftErr(err.message);
    } finally {
      setSubmittingEval(false);
    }
  };

  if (loading) {
    return <div className="max-w-5xl mx-auto py-10 text-center text-sm text-gray-500 animate-pulse">Loading assignment dossier...</div>;
  }

  if (error || !assignment) {
    return (
      <div className="max-w-2xl mx-auto mt-8">
        <Card className="border-red-200 bg-white">
          <CardContent className="p-8 text-center space-y-4">
            <AlertCircle className="w-10 h-10 text-red-600 mx-auto" />
            <h1 className="text-xl font-bold text-gray-900">Access Denied or Unavailable</h1>
            <p className="text-sm text-red-700">{error || 'Assignment not found'}</p>
            <Link href="/evaluations">
              <Button variant="outline">Back to Evaluations</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const backHref =
    profile?.role === 'admin'
      ? '/evaluations/admin/assignments'
      : canManageUnit
      ? '/evaluations/manage'
      : '/evaluations';

  const scale = selectedComp?.ratingScale || assignment.templateSnapshot?.ratingScale;

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-gray-200 pb-4">
        <div className="flex items-center gap-3">
          <Link href={backHref}>
            <Button variant="outline" size="sm">
              <ArrowLeft className="w-4 h-4" /> Back
            </Button>
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-extrabold text-gray-900">
                {assignment.evaluatee?.firstName} {assignment.evaluatee?.lastName}
              </h1>
              <EvaluationStatusBadge status={assignment.overallStatus} />
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              Cycle: <strong className="font-mono">{assignment.cycle?.code}</strong> ({assignment.cycle?.name}) |{' '}
              Employee ID: {assignment.evaluatee?.employeeId || assignment.evaluatee?.email}
            </p>
          </div>
        </div>
      </div>

      {/* Blind & Privacy Notices */}
      {assignment.blindSelfEvaluationMasked && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 flex items-center gap-2">
          <EyeOff className="w-4 h-4 shrink-0" />
          <span>
            <strong>Blind Review Active (`COR-08`):</strong> Evaluatee self-evaluation responses are redacted until supervisor evaluation submission.
          </span>
        </div>
      )}

      {/* Frozen OrgSnapshot & Template Snapshot */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card className="border-gray-200 bg-white shadow-sm">
          <CardHeader className="border-b border-gray-100 pb-3">
            <div className="flex items-center gap-2">
              <Building2 className="w-5 h-5 text-[#3b41c5]" />
              <CardTitle className="text-base font-bold text-gray-900">
                Frozen Point-in-Time `orgSnapshot`
              </CardTitle>
            </div>
          </CardHeader>
          <CardContent className="pt-4 space-y-2 text-sm text-gray-700">
            <div className="flex justify-between">
              <span className="text-gray-500">Department:</span>
              <span className="font-semibold">{assignment.orgSnapshot?.departmentName || 'Unassigned'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">Team:</span>
              <span className="font-semibold">{assignment.orgSnapshot?.teamName || 'None'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">Category / Type:</span>
              <span className="font-semibold capitalize">
                {assignment.orgSnapshot?.employeeCategory || '-'} ({assignment.orgSnapshot?.employmentType || '-'})
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">Position:</span>
              <span className="font-semibold">{assignment.orgSnapshot?.position || '-'}</span>
            </div>
            <p className="text-[11px] text-slate-600 pt-2 border-t border-gray-100">
              Historical `orgSnapshot` remains immutable even if the employee transfers departments mid-cycle.
            </p>
          </CardContent>
        </Card>

        <Card className="border-gray-200 bg-white shadow-sm">
          <CardHeader className="border-b border-gray-100 pb-3">
            <div className="flex items-center gap-2">
              <Users className="w-5 h-5 text-emerald-700" />
              <CardTitle className="text-base font-bold text-gray-900">
                Component Raters (Server-Redacted)
              </CardTitle>
            </div>
          </CardHeader>
          <CardContent className="pt-4 space-y-2">
            {(assignment.raters || []).length === 0 ? (
              <p className="text-sm text-gray-500">No raters assigned yet.</p>
            ) : (
              (assignment.raters || []).map((r, i) => (
                <div
                  key={`${r.componentKey}-${i}`}
                  className="rounded-lg border border-gray-200 px-3 py-2 flex items-center justify-between text-xs"
                >
                  <div>
                    <span className="font-bold text-gray-900 uppercase">{r.componentKey}</span>{' '}
                    <span className="text-gray-500">({r.evaluationType})</span>
                    <div className="text-gray-500 mt-0.5">
                      Evaluator:{' '}
                      {r.evaluator === null
                        ? 'Anonymous Peer (Redacted)'
                        : !r.evaluator
                        ? 'Unassigned'
                        : myId && String(r.evaluator) === String(myId)
                        ? 'You (Assigned Rater)'
                        : assignment.evaluatee?._id &&
                          String(r.evaluator) === String(assignment.evaluatee._id)
                        ? `${assignment.evaluatee.firstName} ${assignment.evaluatee.lastName} (Self)`
                        : r.evaluationType === 'supervisor'
                        ? 'Assigned Supervisor'
                        : 'Assigned Rater'}
                    </div>
                  </div>
                  <EvaluationStatusBadge status={r.status} />
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Custom Goals Manager (PUT /goals) */}
      <CustomGoalsManager
        assignment={assignment}
        currentUserId={myId}
        canManageUnit={canManageUnit}
        onUpdated={async (data) => {
          if (data?.customGoals) {
            setAssignment((prev) =>
              prev ? { ...prev, customGoals: data.customGoals, lockVersion: data.lockVersion } : prev
            );
          }
          await loadDossier({ silent: true });
        }}
        onReloadRequested={() => loadDossier()}
      />

      {/* Phase 04D Draft & Submission Card (/api/evaluations/save-draft + /submit) */}
      {myAssignedComponents.length > 0 && assignment.cycle?.status === 'active' && (
        <Card className="border-indigo-200 bg-white shadow-sm">
          <CardHeader className="border-b border-gray-100 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-[#3b41c5]" />
              <CardTitle className="text-base font-bold text-gray-900">
                Assigned Rater Evaluation Workspace (`save-draft` & `submit`)
              </CardTitle>
            </div>
            {myAssignedComponents.length > 1 && (
              <select
                value={selectedComp?.componentKey || ''}
                onChange={(e) => setActiveCompKey(e.target.value)}
                className="rounded-md border border-gray-300 bg-white px-2.5 py-1 text-xs font-medium"
              >
                {myAssignedComponents.map((c) => (
                  <option key={c.componentKey} value={c.componentKey}>
                    {c.label} ({c.weight}%)
                  </option>
                ))}
              </select>
            )}
          </CardHeader>

          <CardContent className="pt-4">
            {draftErr && (
              <div className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                {draftErr}
              </div>
            )}
            {draftMsg && (
              <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{draftMsg}</span>
              </div>
            )}

            <form onSubmit={handleSaveDraft} className="space-y-4">
              <p className="text-xs text-gray-500">
                Scale: [{scale?.min} .. {scale?.max}], step {scale?.step} ({scale?.normalizationMode}). Scores are computed strictly by the backend engine.
              </p>

              {[
                ...(selectedComp?.sections || []).flatMap((s) => s.criteria || []),
                ...(selectedComp?.allowCustomGoals
                  ? (assignment.customGoals || [])
                      .filter((g) => g.componentKey === selectedComp.componentKey && ['approved', 'locked'].includes(g.status))
                      .map((g) => ({ criterionKey: g.goalId, title: `${g.title} (Custom Goal)`, weight: g.weight }))
                  : []),
              ].map((cr) => (
                <div key={cr.criterionKey} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-center rounded-lg border border-gray-200 p-3 bg-gray-50/50">
                  <div className="sm:col-span-3">
                    <p className="text-sm font-semibold text-gray-900">{cr.title}</p>
                    <p className="text-xs text-gray-500">
                      Key: {cr.criterionKey} | Weight: {cr.weight}%
                    </p>
                  </div>
                  <div>
                    <Label htmlFor={`crit-${cr.criterionKey}`} className="text-xs">Raw Rating</Label>
                    <Input
                      id={`crit-${cr.criterionKey}`}
                      type="number"
                      min={scale?.min}
                      max={scale?.max}
                      step={scale?.step}
                      value={ratingsByCrit[cr.criterionKey] ?? ''}
                      onChange={(e) =>
                        setRatingsByCrit((p) => ({ ...p, [cr.criterionKey]: e.target.value }))
                      }
                      placeholder={`${scale?.min}-${scale?.max}`}
                      className="mt-1 bg-white"
                    />
                  </div>
                </div>
              ))}

              <div>
                <Label htmlFor="draft-strength" className="text-xs font-semibold text-gray-700">
                  Draft Observation / Strength Note
                </Label>
                <Input
                  id="draft-strength"
                  value={strengthNote}
                  onChange={(e) => setStrengthNote(e.target.value)}
                  placeholder="Optional observation note"
                  className="mt-1 bg-white"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-gray-100">
                <span className="text-xs text-gray-500">
                  Save partial progress anytime or formally submit to lock your component rating.
                </span>
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" size="sm" variant="outline" disabled={savingDraft || submittingEval}>
                    <Save className="w-4 h-4" />
                    {savingDraft ? 'Saving Draft...' : 'Save Evaluation Draft'}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={savingDraft || submittingEval}
                    onClick={handleSubmitComponent}
                    className="bg-[#3b41c5] text-white"
                  >
                    <Send className="w-4 h-4" />
                    {submittingEval ? 'Submitting...' : 'Submit Component Evaluation'}
                  </Button>
                </div>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Private Evidence Attachments */}
      <EvidenceAttachmentPanel
        assignmentId={assignment._id}
        currentUserId={myId}
        userRole={profile?.role}
        criteriaOptions={(selectedComp?.sections || []).flatMap((s) => s.criteria || [])}
        canAttach={
          myAssignedComponents.length > 0 ||
          String(assignment.evaluatee?._id || assignment.evaluatee) === myId ||
          profile?.role === 'admin'
        }
        onEvidenceChanged={() => loadDossier({ silent: true })}
      />

      {/* Multi-Step Approval, Finalize, Override, Acknowledgment & Appeals */}
      <AssignmentWorkflowActions
        assignment={assignment}
        currentUserId={myId}
        userRole={profile?.role}
        canManageUnit={canManageUnit}
        onUpdated={() => loadDossier({ silent: true })}
      />
    </div>
  );
}
