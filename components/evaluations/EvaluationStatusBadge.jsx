'use client';

import React from 'react';
import { Badge } from '@/components/ui/badge';

const STATUS_STYLES = {
  draft: 'bg-slate-100 text-slate-700 border-slate-200',
  scheduled: 'bg-sky-50 text-sky-700 border-sky-200',
  active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  published: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  review_locked: 'bg-amber-50 text-amber-800 border-amber-200',
  closed: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  archived: 'bg-gray-100 text-gray-600 border-gray-200',
  retired: 'bg-gray-100 text-gray-600 border-gray-200',
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  in_progress: 'bg-blue-50 text-blue-700 border-blue-200',
  ready_for_review: 'bg-cyan-50 text-cyan-800 border-cyan-200',
  under_review: 'bg-violet-50 text-violet-700 border-violet-200',
  revision_requested: 'bg-orange-50 text-orange-800 border-orange-200',
  submitted: 'bg-sky-50 text-sky-800 border-sky-200',
  approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  finalized: 'bg-green-100 text-green-800 border-green-300',
  locked: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  appealed: 'bg-rose-50 text-rose-800 border-rose-200',
  appeal_resolved: 'bg-purple-50 text-purple-800 border-purple-200',
  rejected: 'bg-red-50 text-red-700 border-red-200',
  exempt: 'bg-slate-100 text-slate-600 border-slate-200',
  suppressed_below_threshold: 'bg-amber-50 text-amber-800 border-amber-200',
};

const LABEL_MAP = {
  review_locked: 'Review Locked',
  in_progress: 'In Progress',
  ready_for_review: 'Ready for Review',
  under_review: 'Under Review',
  revision_requested: 'Revision Requested',
  appeal_resolved: 'Appeal Resolved',
  suppressed_below_threshold: 'Suppressed (< Min Peers)',
};

export default function EvaluationStatusBadge({ status }) {
  const key = String(status || 'pending').toLowerCase();
  const style = STATUS_STYLES[key] || 'bg-gray-100 text-gray-700 border-gray-200';
  const label =
    LABEL_MAP[key] ||
    key
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (ch) => ch.toUpperCase());

  return (
    <Badge
      variant="outline"
      className={`font-semibold text-xs whitespace-nowrap ${style}`}
    >
      {label}
    </Badge>
  );
}
