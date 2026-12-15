'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Paperclip, Upload, Download, Trash2, AlertCircle, CheckCircle2, ShieldAlert } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export default function EvidenceAttachmentPanel({
  assignmentId,
  currentUserId,
  userRole,
  criteriaOptions = [],
  canAttach = false,
  onEvidenceChanged,
}) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [criterionKey, setCriterionKey] = useState(criteriaOptions[0]?.criterionKey || 'general');
  const [selectedFile, setSelectedFile] = useState(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const loadEvidence = useCallback(async () => {
    if (!assignmentId) return;
    try {
      const res = await fetch(`/api/evaluation-evidence?assignmentId=${assignmentId}`);
      if (res.ok) {
        const data = await res.json();
        setItems(Array.isArray(data.items) ? data.items : []);
      }
    } catch (_) {
      // Ignore silent load errors
    } finally {
      setLoading(false);
    }
  }, [assignmentId]);

  useEffect(() => {
    loadEvidence();
  }, [loadEvidence]);

  useEffect(() => {
    if (criteriaOptions.length > 0 && !criteriaOptions.some((c) => c.criterionKey === criterionKey)) {
      setCriterionKey(criteriaOptions[0].criterionKey);
    }
  }, [criteriaOptions, criterionKey]);

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!selectedFile) {
      setErr('Please choose a PDF, JPEG, PNG, or WEBP file');
      return;
    }
    setUploading(true);
    setMsg('');
    setErr('');

    try {
      const fd = new FormData();
      fd.append('file', selectedFile);
      fd.append('assignmentId', assignmentId);
      fd.append('criterionKey', criterionKey || 'general');

      const res = await fetch('/api/evaluation-evidence', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to upload evidence');
      }

      setSelectedFile(null);
      setMsg(`Uploaded "${data.originalName}" securely into private storage.`);
      await loadEvidence();
      if (onEvidenceChanged) onEvidenceChanged();
    } catch (error) {
      setErr(error.message);
    } finally {
      setUploading(false);
    }
  };

  const handleArchive = async (evidenceId) => {
    setMsg('');
    setErr('');
    try {
      const res = await fetch(`/api/evaluation-evidence/${evidenceId}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Unable to archive evidence');
      }
      setMsg('Evidence attachment archived cleanly.');
      await loadEvidence();
      if (onEvidenceChanged) onEvidenceChanged();
    } catch (error) {
      setErr(error.message);
    }
  };

  return (
    <Card className="border-gray-200 bg-white shadow-sm">
      <CardHeader className="border-b border-gray-100 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Paperclip className="w-5 h-5 text-[#3b41c5]" />
          <CardTitle className="text-base font-bold text-gray-900">
            Private Supporting Evidence (`LocalPrivateStorageAdapter`)
          </CardTitle>
        </div>
        <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 inline-flex items-center gap-1">
          <ShieldAlert className="w-3 h-3" /> Isolated Dev Storage (AV Hook Interface Unconfigured)
        </span>
      </CardHeader>

      <CardContent className="pt-4 space-y-4">
        {err && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{err}</span>
          </div>
        )}
        {msg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{msg}</span>
          </div>
        )}

        {canAttach && (
          <form onSubmit={handleUpload} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end rounded-lg border border-gray-200 p-3 bg-gray-50/70">
            <div>
              <Label htmlFor="evidence-criterion" className="text-xs">Criterion Key</Label>
              {criteriaOptions.length > 0 ? (
                <select
                  id="evidence-criterion"
                  value={criterionKey}
                  onChange={(e) => setCriterionKey(e.target.value)}
                  className="mt-1 w-full rounded-md border border-gray-300 bg-white px-2.5 py-2 text-xs"
                >
                  {criteriaOptions.map((c) => (
                    <option key={c.criterionKey} value={c.criterionKey}>
                      {c.title} ({c.criterionKey})
                    </option>
                  ))}
                  <option value="appeal">Appeal Evidence</option>
                </select>
              ) : (
                <Input
                  id="evidence-criterion"
                  value={criterionKey}
                  onChange={(e) => setCriterionKey(e.target.value)}
                  className="mt-1 bg-white text-xs"
                />
              )}
            </div>

            <div className="sm:col-span-2">
              <Label htmlFor="evidence-file-input" className="text-xs">
                Attachment (PDF, JPEG, PNG, WEBP, max 5MB)
              </Label>
              <Input
                id="evidence-file-input"
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp"
                onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                className="mt-1 bg-white text-xs"
              />
            </div>

            <div>
              <Button type="submit" size="sm" disabled={uploading} className="w-full bg-[#3b41c5] text-white">
                <Upload className="w-4 h-4" />
                {uploading ? 'Uploading...' : 'Attach Private File'}
              </Button>
            </div>
          </form>
        )}

        {loading ? (
          <p className="text-xs text-gray-500 animate-pulse">Loading private evidence list...</p>
        ) : items.length === 0 ? (
          <p className="text-xs text-gray-500 py-2">No accessible supporting evidence files uploaded yet.</p>
        ) : (
          <div className="space-y-2">
            {items.map((ev) => {
              const canDelete =
                userRole === 'admin' || (currentUserId && String(ev.uploadedBy) === String(currentUserId));
              return (
                <div
                  key={ev._id}
                  className="rounded-lg border border-gray-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-semibold text-gray-900">{ev.originalName}</p>
                    <p className="text-gray-500">
                      Criterion: <span className="font-mono">{ev.criterionKey}</span> |{' '}
                      {Math.max(1, Math.round((ev.sizeBytes || 0) / 1024))} KB | Scan: {ev.scanStatus}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href={`/api/evaluation-evidence/${ev._id}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-gray-300 bg-white hover:bg-gray-50 text-gray-800 font-medium"
                    >
                      <Download className="w-3.5 h-3.5" /> Download
                    </a>
                    {canDelete && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleArchive(ev._id)}
                        className="text-red-700 border-red-200 hover:bg-red-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
