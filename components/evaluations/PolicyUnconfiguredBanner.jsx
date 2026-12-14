'use client';

import React from 'react';
import { AlertTriangle, Lock } from 'lucide-react';

/**
 * Displays explicit unconfigured ASTU HR policy state without inventing defaults (DEC-07/08/09, COR-03).
 */
export default function PolicyUnconfiguredBanner({
  title = 'Institutional HR Policy Configuration Required',
  items = [],
  variant = 'warning',
}) {
  const isInfo = variant === 'info';
  const containerClass = isInfo
    ? 'bg-sky-50 border-sky-200 text-sky-900'
    : 'bg-amber-50 border-amber-200 text-amber-900';
  const Icon = isInfo ? Lock : AlertTriangle;

  return (
    <div className={`rounded-xl border p-4 text-sm ${containerClass}`} role="status">
      <div className="flex items-start gap-3">
        <Icon className="w-5 h-5 shrink-0 mt-0.5" />
        <div className="space-y-1.5">
          <p className="font-semibold">{title}</p>
          {items.length > 0 && (
            <ul className="list-disc list-inside space-y-1 text-xs leading-relaxed">
              {items.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
