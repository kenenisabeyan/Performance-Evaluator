'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  FileSpreadsheet,
  Plus,
  Trash2,
  Save,
  CheckCircle2,
  Copy,
  AlertCircle,
  Lock,
  RefreshCw,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import EvaluationStatusBadge from '@/components/evaluations/EvaluationStatusBadge';
import PolicyUnconfiguredBanner from '@/components/evaluations/PolicyUnconfiguredBanner';

const EMPLOYEE_CATEGORIES = ['academic', 'administrative', 'technical', 'management', 'other'];
const EMPLOYMENT_TYPES = ['full_time', 'part_time', 'contract', 'temporary'];
const COMPONENT_TYPES = ['self', 'peer', 'supervisor', 'committee'];

function makeBlankTemplateDraft() {
  return {
    _id: null,
    lockVersion: 0,
    status: 'draft',
    templateKey: '',
    name: '',
    description: '',
    applicableCategories: [],
    applicableEmploymentTypes: [],
    applicableUnitTypes: [],
    ratingScale: {
      scaleType: 'discrete_likert',
      min: 1,
      max: 4,
      step: 1,
      anchors: [
        { value: 1, label: 'Level 1' },
        { value: 2, label: 'Level 2' },
        { value: 3, label: 'Level 3' },
        { value: 4, label: 'Level 4' },
      ],
      normalizationMode: 'proportional_max',
      roundingPrecision: 2,
    },
    components: [
      {
        componentKey: 'supervisor',
        evaluationType: 'supervisor',
        label: 'Supervisor Component',
        weight: 100,
        required: true,
        enabled: true,
        minRaters: null,
        maxRaters: null,
        allowCustomGoals: false,
        maxCustomGoalWeight: 0,
        sections: [
          {
            sectionKey: 'core',
            title: 'Core Criteria',
            criteria: [
              {
                criterionKey: 'criterion_1',
                title: 'Configurable Criterion',
                description: '',
                weight: 100,
                requiresEvidence: false,
              },
            ],
          },
        ],
      },
    ],
    // Intentionally empty by default per DEC-07 / COR-03 / COR-09
    performanceBands: [],
    approvalChainTemplate: [],
    missingComponentPolicy: 'fail_completeness',
  };
}

export default function AdminTemplatesPage() {
  const [role, setRole] = useState(null);
  const [templates, setTemplates] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [publishingId, setPublishingId] = useState('');
  const [retiringId, setRetiringId] = useState('');
  const [cloningId, setCloningId] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [form, setForm] = useState(makeBlankTemplateDraft);

  const loadTemplates = useCallback(async (filterStatus = statusFilter) => {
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

      const qs = new URLSearchParams({ limit: '50' });
      if (filterStatus) qs.set('status', filterStatus);
      const res = await fetch(`/api/evaluation-templates?${qs.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to load templates');
      setTemplates(Array.isArray(data.items) ? data.items : []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadTemplates();
  }, [loadTemplates]);

  if (!loading && role && role !== 'admin') {
    return (
      <div className="max-w-2xl mx-auto mt-10">
        <Card className="border-red-200 bg-white">
          <CardContent className="p-8 text-center space-y-4">
            <Lock className="w-10 h-10 text-red-600 mx-auto" />
            <h1 className="text-xl font-bold text-gray-900">Administrator Access Required</h1>
            <p className="text-sm text-gray-600">
              Only administrators may create, modify, publish, or clone evaluation templates (`403`).
            </p>
            <Link href="/evaluations">
              <Button variant="outline">Back to Evaluations</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const openNewDraft = () => {
    setError('');
    setSuccess('');
    setForm(makeBlankTemplateDraft());
    setEditorOpen(true);
  };

  const openExisting = async (id) => {
    setError('');
    setSuccess('');
    try {
      const res = await fetch(`/api/evaluation-templates/${id}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to fetch template details');
      setForm({
        ...makeBlankTemplateDraft(),
        ...data,
        ratingScale: {
          ...makeBlankTemplateDraft().ratingScale,
          ...(data.ratingScale || {}),
          anchors: Array.isArray(data.ratingScale?.anchors) ? data.ratingScale.anchors : [],
        },
        components: Array.isArray(data.components) ? data.components : [],
        performanceBands: Array.isArray(data.performanceBands) ? data.performanceBands : [],
        approvalChainTemplate: Array.isArray(data.approvalChainTemplate)
          ? data.approvalChainTemplate
          : [],
      });
      setEditorOpen(true);
    } catch (err) {
      setError(err.message);
    }
  };

  const toggleCategory = (cat) => {
    setForm((prev) => {
      const exists = prev.applicableCategories.includes(cat);
      return {
        ...prev,
        applicableCategories: exists
          ? prev.applicableCategories.filter((c) => c !== cat)
          : [...prev.applicableCategories, cat],
      };
    });
  };

  const toggleEmploymentType = (empType) => {
    setForm((prev) => {
      const exists = prev.applicableEmploymentTypes.includes(empType);
      return {
        ...prev,
        applicableEmploymentTypes: exists
          ? prev.applicableEmploymentTypes.filter((c) => c !== empType)
          : [...prev.applicableEmploymentTypes, empType],
      };
    });
  };

  const addComponent = () => {
    setForm((prev) => ({
      ...prev,
      components: [
        ...prev.components,
        {
          componentKey: `comp_${prev.components.length + 1}`,
          evaluationType: 'peer',
          label: 'New Component',
          weight: 0,
          required: true,
          enabled: true,
          minRaters: null,
          maxRaters: null,
          allowCustomGoals: false,
          maxCustomGoalWeight: 0,
          sections: [
            {
              sectionKey: 'main',
              title: 'Main Section',
              criteria: [
                {
                  criterionKey: `crit_${prev.components.length + 1}_1`,
                  title: 'Criterion 1',
                  description: '',
                  weight: 100,
                  requiresEvidence: false,
                },
              ],
            },
          ],
        },
      ],
    }));
  };

  const updateComponent = (compIdx, patch) => {
    setForm((prev) => ({
      ...prev,
      components: prev.components.map((c, idx) => (idx === compIdx ? { ...c, ...patch } : c)),
    }));
  };

  const removeComponent = (compIdx) => {
    setForm((prev) => ({
      ...prev,
      components: prev.components.filter((_, idx) => idx !== compIdx),
    }));
  };

  const addCriterion = (compIdx) => {
    setForm((prev) => ({
      ...prev,
      components: prev.components.map((comp, idx) => {
        if (idx !== compIdx) return comp;
        const sections = [...(comp.sections || [])];
        if (sections.length === 0) {
          sections.push({ sectionKey: 'main', title: 'Main Section', criteria: [] });
        }
        const first = { ...sections[0] };
        const crits = [...(first.criteria || [])];
        crits.push({
          criterionKey: `crit_${compIdx + 1}_${crits.length + 1}`,
          title: '',
          description: '',
          weight: 0,
          requiresEvidence: false,
        });
        first.criteria = crits;
        sections[0] = first;
        return { ...comp, sections };
      }),
    }));
  };

  const updateCriterion = (compIdx, critIdx, patch) => {
    setForm((prev) => ({
      ...prev,
      components: prev.components.map((comp, idx) => {
        if (idx !== compIdx) return comp;
        const sections = [...(comp.sections || [])];
        const first = { ...sections[0] };
        first.criteria = (first.criteria || []).map((cr, cIdx) =>
          cIdx === critIdx ? { ...cr, ...patch } : cr
        );
        sections[0] = first;
        return { ...comp, sections };
      }),
    }));
  };

  const removeCriterion = (compIdx, critIdx) => {
    setForm((prev) => ({
      ...prev,
      components: prev.components.map((comp, idx) => {
        if (idx !== compIdx) return comp;
        const sections = [...(comp.sections || [])];
        const first = { ...sections[0] };
        first.criteria = (first.criteria || []).filter((_, cIdx) => cIdx !== critIdx);
        sections[0] = first;
        return { ...comp, sections };
      }),
    }));
  };

  const activeWeightSum = (form.components || []).reduce(
    (sum, c) => (c.enabled !== false && c.evaluationType !== 'external_import' ? sum + (Number(c.weight) || 0) : sum),
    0
  );

  const isReadOnlyTemplate = Boolean(form._id && form.status !== 'draft');

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSuccess('');

    try {
      const payload = {
        ...(form._id ? { lockVersion: form.lockVersion } : { templateKey: form.templateKey }),
        name: form.name,
        description: form.description,
        applicableCategories: form.applicableCategories,
        applicableEmploymentTypes: form.applicableEmploymentTypes,
        applicableUnitTypes: form.applicableUnitTypes,
        ratingScale: {
          scaleType: form.ratingScale.scaleType,
          min: Number(form.ratingScale.min),
          max: Number(form.ratingScale.max),
          step: Number(form.ratingScale.step),
          anchors: form.ratingScale.anchors,
          normalizationMode: form.ratingScale.normalizationMode,
          roundingPrecision: Number(form.ratingScale.roundingPrecision),
        },
        components: (form.components || []).map((c) => ({
          componentKey: c.componentKey,
          evaluationType: c.evaluationType,
          label: c.label,
          weight: Number(c.weight),
          required: Boolean(c.required),
          enabled: c.evaluationType === 'external_import' ? false : Boolean(c.enabled),
          minRaters: c.minRaters ? Number(c.minRaters) : null,
          maxRaters: c.maxRaters ? Number(c.maxRaters) : null,
          allowCustomGoals: Boolean(c.allowCustomGoals),
          maxCustomGoalWeight: c.allowCustomGoals ? Number(c.maxCustomGoalWeight || 0) : 0,
          sections: (c.sections || []).map((s) => ({
            sectionKey: s.sectionKey,
            title: s.title,
            criteria: (s.criteria || []).map((cr) => ({
              criterionKey: cr.criterionKey,
              title: cr.title,
              description: cr.description,
              weight: Number(cr.weight),
              requiresEvidence: Boolean(cr.requiresEvidence),
            })),
          })),
        })),
        performanceBands: form.performanceBands || [],
        approvalChainTemplate: form.approvalChainTemplate || [],
        missingComponentPolicy: form.missingComponentPolicy,
      };

      const url = form._id ? `/api/evaluation-templates/${form._id}` : '/api/evaluation-templates';
      const method = form._id ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        const detail = Array.isArray(data?.details) ? `: ${data.details.join('; ')}` : '';
        throw new Error(`${data?.error || 'Failed to save template'}${detail}`);
      }

      setForm((prev) => ({ ...prev, ...data }));
      setSuccess(form._id ? 'Template draft updated.' : 'Template draft created.');
      await loadTemplates();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = async (tpl) => {
    setPublishingId(tpl._id);
    setError('');
    setSuccess('');
    try {
      const res = await fetch(`/api/evaluation-templates/${tpl._id}/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lockVersion: tpl.lockVersion }),
      });
      const data = await res.json();
      if (!res.ok) {
        const detail = Array.isArray(data?.details) ? `: ${data.details.join('; ')}` : '';
        throw new Error(`${data?.error || 'Publish validation failed'}${detail}`);
      }
      setSuccess(`Published ${data.templateKey} v${data.version}. This version is now immutable.`);
      if (form._id === tpl._id) setForm((prev) => ({ ...prev, ...data }));
      await loadTemplates();
    } catch (err) {
      setError(err.message);
    } finally {
      setPublishingId('');
    }
  };

  const handleClone = async (tpl) => {
    setCloningId(tpl._id);
    setError('');
    setSuccess('');
    try {
      const res = await fetch(`/api/evaluation-templates/${tpl._id}/clone`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to clone template');
      setSuccess(`Cloned ${data.templateKey} into editable draft v${data.version}.`);
      await loadTemplates();
      setForm({ ...makeBlankTemplateDraft(), ...data });
      setEditorOpen(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setCloningId('');
    }
  };

  const handleRetire = async (tpl) => {
    setRetiringId(tpl._id);
    setError('');
    setSuccess('');
    try {
      const res = await fetch(`/api/evaluation-templates/${tpl._id}/retire`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lockVersion: tpl.lockVersion }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to retire template');
      setSuccess(`Retired ${data.templateKey} v${data.version}. It can no longer be bound to new cycles.`);
      if (form._id === tpl._id) setForm((prev) => ({ ...prev, ...data }));
      await loadTemplates();
    } catch (err) {
      setError(err.message);
    } finally {
      setRetiringId('');
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-200 pb-4">
        <div>
          <h1 className="text-2xl font-extrabold text-gray-900">Evaluation Template Builder</h1>
          <p className="text-sm text-gray-500 mt-1">
            Configure policy-neutral rating scales, evaluator components, fixed criteria, and custom-goal weight allowances.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter template status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700"
          >
            <option value="">All Statuses</option>
            <option value="draft">Draft</option>
            <option value="published">Published</option>
            <option value="retired">Retired</option>
          </select>
          <Button type="button" onClick={openNewDraft} className="bg-[#3b41c5] hover:bg-[#2f34a2] text-white">
            <Plus className="w-4 h-4" /> New Template
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => loadTemplates()}>
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </Button>
        </div>
      )}

      {success && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      <PolicyUnconfiguredBanner
        variant="info"
        title="No Pre-Seeded Institutional Policies (Phase 04A Compliance)"
        items={[
          'Grading bands (performanceBands) and multi-step approval chains (approvalChainTemplate) start empty ([]) and remain unconfigured unless explicitly supplied.',
          'Templates publish cleanly with empty performanceBands ([]), and the scoring engine returns performanceBand: null.',
        ]}
      />

      {/* Template Catalog */}
      <Card className="border-gray-200 bg-white shadow-sm">
        <CardHeader className="border-b border-gray-100 pb-3">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-[#3b41c5]" />
            <CardTitle className="text-base font-bold text-gray-900">Template Versions</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          {loading ? (
            <div className="py-8 text-center text-sm text-gray-500 animate-pulse">Loading templates...</div>
          ) : templates.length === 0 ? (
            <div className="py-8 text-center text-sm text-gray-500 bg-gray-50 rounded-lg border border-dashed border-gray-200">
              No evaluation templates found. Click <strong>New Template</strong> to create a draft blueprint.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-gray-200">
              <table className="min-w-full text-sm text-left">
                <thead className="bg-gray-50 text-xs uppercase text-gray-600 border-b border-gray-200">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Key / Version</th>
                    <th className="px-4 py-3 font-semibold">Name</th>
                    <th className="px-4 py-3 font-semibold">Categories</th>
                    <th className="px-4 py-3 font-semibold">Scale / Mode</th>
                    <th className="px-4 py-3 font-semibold">Bands</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {templates.map((tpl) => (
                    <tr key={tpl._id} className="hover:bg-gray-50">
                      <td className="px-4 py-3 font-mono text-xs font-bold text-indigo-800">
                        {tpl.templateKey} <span className="text-gray-500">v{tpl.version}</span>
                      </td>
                      <td className="px-4 py-3 font-semibold text-gray-900">{tpl.name}</td>
                      <td className="px-4 py-3 text-xs text-gray-600">
                        {(tpl.applicableCategories || []).join(', ') || 'Any'}
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-600">
                        {tpl.ratingScale?.min}–{tpl.ratingScale?.max} ({tpl.ratingScale?.normalizationMode})
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-500">
                        {tpl.performanceBands?.length > 0 ? `${tpl.performanceBands.length} bands` : 'Unconfigured ([])'}
                      </td>
                      <td className="px-4 py-3">
                        <EvaluationStatusBadge status={tpl.status} />
                      </td>
                      <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                        <Button type="button" variant="outline" size="sm" onClick={() => openExisting(tpl._id)}>
                          {tpl.status === 'draft' ? 'Edit' : 'Inspect'}
                        </Button>
                        {tpl.status === 'draft' && (
                          <Button
                            type="button"
                            size="sm"
                            disabled={publishingId === tpl._id}
                            onClick={() => handlePublish(tpl)}
                            className="bg-emerald-600 hover:bg-emerald-700 text-white"
                          >
                            {publishingId === tpl._id ? 'Publishing...' : 'Publish'}
                          </Button>
                        )}
                        {tpl.status === 'published' && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={retiringId === tpl._id}
                            onClick={() => handleRetire(tpl)}
                            className="text-amber-700 border-amber-300 hover:bg-amber-50"
                          >
                            {retiringId === tpl._id ? 'Retiring...' : 'Retire'}
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={cloningId === tpl._id}
                          onClick={() => handleClone(tpl)}
                        >
                          <Copy className="w-3.5 h-3.5" /> Clone
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Builder Editor Form */}
      {editorOpen && (
        <Card className="border-indigo-200 bg-white shadow-md">
          <CardHeader className="border-b border-gray-100 flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-lg font-bold text-gray-900">
                {form._id
                  ? `${form.templateKey} (v${form.version}) — ${isReadOnlyTemplate ? 'Immutable Read-Only' : 'Edit Draft'}`
                  : 'Create Evaluation Template Draft'}
              </CardTitle>
              <p className="text-xs text-gray-500 mt-1">
                Active component weight total:{' '}
                <strong className={Math.abs(activeWeightSum - 100) <= 1e-4 ? 'text-emerald-700' : 'text-red-600'}>
                  {activeWeightSum}%
                </strong>{' '}
                (must equal 100% before publishing)
              </p>
            </div>
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditorOpen(false)}>
              Close
            </Button>
          </CardHeader>

          <CardContent className="pt-6">
            <form onSubmit={handleSave} className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-1">
                  <Label htmlFor="tpl-key">Template Key</Label>
                  <Input
                    id="tpl-key"
                    required
                    disabled={Boolean(form._id)}
                    value={form.templateKey}
                    onChange={(e) => setForm((p) => ({ ...p, templateKey: e.target.value.toUpperCase() }))}
                    placeholder="e.g. ASTU-CONF-TPL"
                    className="bg-white"
                  />
                </div>
                <div className="space-y-1 md:col-span-2">
                  <Label htmlFor="tpl-name">Template Name</Label>
                  <Input
                    id="tpl-name"
                    required
                    disabled={isReadOnlyTemplate}
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="Configurable Evaluation Template Name"
                    className="bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Applicable Employee Categories</Label>
                  <div className="flex flex-wrap gap-2">
                    {EMPLOYEE_CATEGORIES.map((cat) => {
                      const selected = form.applicableCategories.includes(cat);
                      return (
                        <button
                          key={cat}
                          type="button"
                          disabled={isReadOnlyTemplate}
                          onClick={() => toggleCategory(cat)}
                          className={`px-3 py-1 rounded-full text-xs font-semibold border capitalize transition-colors ${
                            selected
                              ? 'bg-[#3b41c5] text-white border-[#3b41c5]'
                              : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                          }`}
                        >
                          {cat}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <Label>Applicable Employment Types</Label>
                  <div className="flex flex-wrap gap-2">
                    {EMPLOYMENT_TYPES.map((t) => {
                      const selected = form.applicableEmploymentTypes.includes(t);
                      return (
                        <button
                          key={t}
                          type="button"
                          disabled={isReadOnlyTemplate}
                          onClick={() => toggleEmploymentType(t)}
                          className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                            selected
                              ? 'bg-indigo-700 text-white border-indigo-700'
                              : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                          }`}
                        >
                          {t.replace(/_/g, ' ')}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Rating Scale & Missing Component Policy */}
              <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-4 space-y-4">
                <h2 className="text-sm font-bold text-gray-900">Rating Scale & Scoring Rules</h2>
                <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
                  <div>
                    <Label htmlFor="scale-type" className="text-xs">Scale Type</Label>
                    <select
                      id="scale-type"
                      disabled={isReadOnlyTemplate}
                      value={form.ratingScale.scaleType}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          ratingScale: { ...p.ratingScale, scaleType: e.target.value },
                        }))
                      }
                      className="mt-1 w-full rounded-md border border-gray-300 bg-white px-2.5 py-2 text-xs"
                    >
                      <option value="discrete_likert">discrete_likert</option>
                      <option value="percentage">percentage</option>
                    </select>
                  </div>
                  <div>
                    <Label htmlFor="scale-min" className="text-xs">Min</Label>
                    <Input
                      id="scale-min"
                      type="number"
                      disabled={isReadOnlyTemplate}
                      value={form.ratingScale.min}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          ratingScale: { ...p.ratingScale, min: Number(e.target.value) },
                        }))
                      }
                      className="mt-1 bg-white"
                    />
                  </div>
                  <div>
                    <Label htmlFor="scale-max" className="text-xs">Max</Label>
                    <Input
                      id="scale-max"
                      type="number"
                      disabled={isReadOnlyTemplate}
                      value={form.ratingScale.max}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          ratingScale: { ...p.ratingScale, max: Number(e.target.value) },
                        }))
                      }
                      className="mt-1 bg-white"
                    />
                  </div>
                  <div>
                    <Label htmlFor="scale-step" className="text-xs">Step</Label>
                    <Input
                      id="scale-step"
                      type="number"
                      step="0.1"
                      disabled={isReadOnlyTemplate}
                      value={form.ratingScale.step}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          ratingScale: { ...p.ratingScale, step: Number(e.target.value) },
                        }))
                      }
                      className="mt-1 bg-white"
                    />
                  </div>
                  <div>
                    <Label htmlFor="norm-mode" className="text-xs">Normalization</Label>
                    <select
                      id="norm-mode"
                      disabled={isReadOnlyTemplate}
                      value={form.ratingScale.normalizationMode}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          ratingScale: { ...p.ratingScale, normalizationMode: e.target.value },
                        }))
                      }
                      className="mt-1 w-full rounded-md border border-gray-300 bg-white px-2.5 py-2 text-xs"
                    >
                      <option value="proportional_max">proportional_max (raw / max)</option>
                      <option value="zero_anchored_range">zero_anchored_range</option>
                      <option value="percentage">percentage</option>
                    </select>
                  </div>
                  <div>
                    <Label htmlFor="missing-pol" className="text-xs">Missing Component</Label>
                    <select
                      id="missing-pol"
                      disabled={isReadOnlyTemplate}
                      value={form.missingComponentPolicy}
                      onChange={(e) => setForm((p) => ({ ...p, missingComponentPolicy: e.target.value }))}
                      className="mt-1 w-full rounded-md border border-gray-300 bg-white px-2.5 py-2 text-xs"
                    >
                      <option value="fail_completeness">fail_completeness</option>
                      <option value="renormalize">renormalize</option>
                      <option value="zero_fill">zero_fill</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Components & Criteria */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-gray-900">
                    Evaluation Components & Criteria (External Student Eval Disabled per DEC-08)
                  </h2>
                  {!isReadOnlyTemplate && (
                    <Button type="button" variant="outline" size="sm" onClick={addComponent}>
                      <Plus className="w-4 h-4" /> Add Component
                    </Button>
                  )}
                </div>

                {(form.components || []).map((comp, compIdx) => {
                  const crits = comp.sections?.[0]?.criteria || [];
                  const fixedSum = crits.reduce((s, cr) => s + (Number(cr.weight) || 0), 0);
                  const goalAllowance = comp.allowCustomGoals ? Number(comp.maxCustomGoalWeight || 0) : 0;
                  const compTotal = fixedSum + goalAllowance;

                  return (
                    <div key={compIdx} className="rounded-xl border border-gray-200 p-4 space-y-4 bg-white">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-3">
                        <div className="text-xs font-semibold text-gray-600">
                          Component #{compIdx + 1} — Criteria ({fixedSum}%) + Custom Goals ({goalAllowance}%) ={' '}
                          <strong className={Math.abs(compTotal - 100) <= 1e-4 ? 'text-emerald-700' : 'text-red-600'}>
                            {compTotal}%
                          </strong>
                        </div>
                        {!isReadOnlyTemplate && form.components.length > 1 && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => removeComponent(compIdx)}
                            className="text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="w-4 h-4" /> Remove Component
                          </Button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3">
                        <div>
                          <Label className="text-xs">Component Key</Label>
                          <Input
                            disabled={isReadOnlyTemplate}
                            value={comp.componentKey}
                            onChange={(e) => updateComponent(compIdx, { componentKey: e.target.value })}
                            className="mt-1 bg-white"
                          />
                        </div>
                        <div>
                          <Label className="text-xs">Type</Label>
                          <select
                            disabled={isReadOnlyTemplate}
                            value={comp.evaluationType}
                            onChange={(e) => updateComponent(compIdx, { evaluationType: e.target.value })}
                            className="mt-1 w-full rounded-md border border-gray-300 bg-white px-2.5 py-2 text-xs"
                          >
                            {COMPONENT_TYPES.map((ct) => (
                              <option key={ct} value={ct}>{ct}</option>
                            ))}
                          </select>
                        </div>
                        <div className="md:col-span-2">
                          <Label className="text-xs">Label</Label>
                          <Input
                            disabled={isReadOnlyTemplate}
                            value={comp.label}
                            onChange={(e) => updateComponent(compIdx, { label: e.target.value })}
                            className="mt-1 bg-white"
                          />
                        </div>
                        <div>
                          <Label className="text-xs">Weight (%)</Label>
                          <Input
                            type="number"
                            disabled={isReadOnlyTemplate}
                            value={comp.weight}
                            onChange={(e) => updateComponent(compIdx, { weight: Number(e.target.value) })}
                            className="mt-1 bg-white"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-6 text-xs text-gray-700 bg-gray-50 p-3 rounded-lg">
                        <label className="inline-flex items-center gap-2 font-medium">
                          <input
                            type="checkbox"
                            disabled={isReadOnlyTemplate}
                            checked={Boolean(comp.allowCustomGoals)}
                            onChange={(e) =>
                              updateComponent(compIdx, {
                                allowCustomGoals: e.target.checked,
                                maxCustomGoalWeight: e.target.checked ? Number(comp.maxCustomGoalWeight || 20) : 0,
                              })
                            }
                          />
                          Allow Custom Goals (`EvaluationAssignment.customGoals`)
                        </label>
                        {comp.allowCustomGoals && (
                          <label className="inline-flex items-center gap-2">
                            <span>Max Custom Goal Weight (%):</span>
                            <Input
                              type="number"
                              disabled={isReadOnlyTemplate}
                              value={comp.maxCustomGoalWeight || 0}
                              onChange={(e) =>
                                updateComponent(compIdx, { maxCustomGoalWeight: Number(e.target.value) })
                              }
                              className="w-24 h-8 bg-white"
                            />
                          </label>
                        )}
                      </div>

                      {/* Fixed Criteria */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-gray-700">Fixed Criteria</span>
                          {!isReadOnlyTemplate && (
                            <Button type="button" variant="outline" size="sm" onClick={() => addCriterion(compIdx)}>
                              <Plus className="w-3.5 h-3.5" /> Add Criterion
                            </Button>
                          )}
                        </div>
                        {crits.map((cr, crIdx) => (
                          <div key={crIdx} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                            <Input
                              placeholder="Key"
                              disabled={isReadOnlyTemplate}
                              value={cr.criterionKey}
                              onChange={(e) => updateCriterion(compIdx, crIdx, { criterionKey: e.target.value })}
                              className="md:col-span-3 bg-white text-xs"
                            />
                            <Input
                              placeholder="Criterion title"
                              disabled={isReadOnlyTemplate}
                              value={cr.title}
                              onChange={(e) => updateCriterion(compIdx, crIdx, { title: e.target.value })}
                              className="md:col-span-5 bg-white text-xs"
                            />
                            <Input
                              type="number"
                              placeholder="Weight %"
                              disabled={isReadOnlyTemplate}
                              value={cr.weight}
                              onChange={(e) => updateCriterion(compIdx, crIdx, { weight: Number(e.target.value) })}
                              className="md:col-span-2 bg-white text-xs"
                            />
                            <div className="md:col-span-2 flex items-center justify-end gap-2">
                              <label className="text-[11px] inline-flex items-center gap-1">
                                <input
                                  type="checkbox"
                                  disabled={isReadOnlyTemplate}
                                  checked={Boolean(cr.requiresEvidence)}
                                  onChange={(e) =>
                                    updateCriterion(compIdx, crIdx, { requiresEvidence: e.target.checked })
                                  }
                                />
                                Evidence
                              </label>
                              {!isReadOnlyTemplate && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => removeCriterion(compIdx, crIdx)}
                                  className="text-red-500 p-1"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </Button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              {!isReadOnlyTemplate && (
                <div className="flex justify-end gap-3 pt-4 border-t border-gray-100">
                  <Button type="button" variant="outline" onClick={() => setEditorOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={saving} className="bg-[#3b41c5] hover:bg-[#2f34a2] text-white">
                    <Save className="w-4 h-4" />
                    {saving ? 'Saving...' : form._id ? 'Save Draft Changes' : 'Create Draft Template'}
                  </Button>
                </div>
              )}
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
