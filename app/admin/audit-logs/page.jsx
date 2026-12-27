'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { FileClock, Search, AlertCircle, Eye, X } from 'lucide-react'
import { Card } from '@/components/ui/card'

export default function AdminAuditLogsPage() {
  const [logs, setLogs] = useState([])
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selectedLog, setSelectedLog] = useState(null)

  const [filters, setFilters] = useState({
    action: '',
    targetEntity: '',
    startDate: '',
    endDate: '',
  })
  const [page, setPage] = useState(1)

  const loadLogs = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams()
      params.set('page', String(page))
      params.set('limit', '20')
      if (filters.action.trim()) params.set('action', filters.action.trim())
      if (filters.targetEntity) params.set('targetEntity', filters.targetEntity)
      if (filters.startDate) params.set('startDate', filters.startDate)
      if (filters.endDate) params.set('endDate', filters.endDate)

      const res = await fetch(`/api/admin/audit-logs?${params.toString()}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to load audit logs')
      setLogs(data.logs || [])
      setPagination(data.pagination || { page: 1, limit: 20, total: 0, totalPages: 1 })
    } catch (err) {
      setError(err.message || 'Failed to load audit logs')
    } finally {
      setLoading(false)
    }
  }, [filters, page])

  useEffect(() => {
    loadLogs()
  }, [loadLogs])

  const updateFilter = (field, val) => {
    setPage(1)
    setFilters((prev) => ({ ...prev, [field]: val }))
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
          <FileClock className="w-6 h-6 text-[#3b41c5]" /> System Audit Logs
        </h1>
        <p className="text-sm text-gray-500 mt-1">
          Append-only administrative trail covering employee onboarding, HR updates, assignments, units, and teams.
        </p>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <Card className="p-4 bg-white border border-gray-200 rounded-2xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="flex items-center border border-gray-300 rounded-lg px-3 py-2 bg-white">
          <Search className="w-4 h-4 text-gray-500 mr-2" />
          <input
            type="text"
            aria-label="Filter by audit action"
            placeholder="Filter by action (e.g. USER_UPDATED)"
            value={filters.action}
            onChange={(e) => updateFilter('action', e.target.value)}
            className="w-full text-sm outline-none"
          />
        </div>
        <select
          aria-label="Filter by target entity"
          value={filters.targetEntity}
          onChange={(e) => updateFilter('targetEntity', e.target.value)}
          className="px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
        >
          <option value="">All Target Entities</option>
          <option value="User">User</option>
          <option value="Department">Department</option>
          <option value="Team">Team</option>
          <option value="EmploymentAssignment">EmploymentAssignment</option>
          <option value="Evaluation">Evaluation</option>
          <option value="Task">Task</option>
          <option value="EvaluationCycle">EvaluationCycle</option>
          <option value="EvaluationTemplate">EvaluationTemplate</option>
          <option value="EvaluationAssignment">EvaluationAssignment</option>
          <option value="EvaluationEvidence">EvaluationEvidence</option>
          <option value="EvaluationAppeal">EvaluationAppeal</option>
          <option value="Notification">Notification</option>
        </select>
        <input
          type="date"
          aria-label="Start date"
          value={filters.startDate}
          onChange={(e) => updateFilter('startDate', e.target.value)}
          className="px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
        />
        <input
          type="date"
          aria-label="End date"
          value={filters.endDate}
          onChange={(e) => updateFilter('endDate', e.target.value)}
          className="px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
        />
      </Card>

      <Card className="p-0 bg-white border border-gray-200 rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-12 flex justify-center">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[#3b41c5]" />
          </div>
        ) : logs.length === 0 ? (
          <div className="p-12 text-center text-gray-500 text-sm">No audit logs found for the selected filters.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-200 text-gray-600 text-xs uppercase">
                <tr>
                  <th className="px-4 py-3 text-left font-bold">Timestamp</th>
                  <th className="px-4 py-3 text-left font-bold">Actor</th>
                  <th className="px-4 py-3 text-left font-bold">Action</th>
                  <th className="px-4 py-3 text-left font-bold">Entity</th>
                  <th className="px-4 py-3 text-left font-bold">Summary</th>
                  <th className="px-4 py-3 text-right font-bold">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {logs.map((log) => (
                  <tr key={log._id} className="hover:bg-gray-50">
                    <td className="px-4 py-3 text-xs text-gray-600 whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-gray-900">
                        {log.actor
                          ? log.actor.fullName || `${log.actor.firstName || ''} ${log.actor.lastName || ''}`.trim()
                          : 'System'}
                      </div>
                      <div className="text-xs text-gray-500 capitalize">{log.actorRole || 'system'}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[#3b41c5]">{log.action}</td>
                    <td className="px-4 py-3 text-xs">
                      <span className="font-semibold text-gray-800">{log.targetEntity}</span>
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-700 max-w-[220px] xl:max-w-xs truncate" title={log.summary || ''}>
                      {log.summary || '—'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedLog(log)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200 text-xs font-semibold"
                      >
                        <Eye className="w-3.5 h-3.5" /> Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="px-4 py-3 border-t border-gray-100 flex items-center justify-between text-xs text-gray-600 bg-gray-50">
          <span>
            Page {pagination.page} of {pagination.totalPages || 1} ({pagination.total} entries)
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1 rounded border border-gray-300 bg-white disabled:opacity-50"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= (pagination.totalPages || 1)}
              onClick={() => setPage((p) => p + 1)}
              className="px-3 py-1 rounded border border-gray-300 bg-white disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
      </Card>

      {selectedLog && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="audit-log-modal-title"
          onKeyDown={(e) => {
            if (e.key === 'Escape') setSelectedLog(null)
          }}
        >
          <Card className="w-full max-w-2xl p-6 bg-white rounded-2xl shadow-xl max-h-[85vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between">
              <h2 id="audit-log-modal-title" className="text-lg font-bold text-gray-900 font-mono">{selectedLog.action}</h2>
              <button
                type="button"
                aria-label="Close audit log details"
                onClick={() => setSelectedLog(null)}
                className="p-1 text-gray-600 hover:text-gray-900 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="text-xs text-gray-600 space-y-1">
              <div>Target: <strong>{selectedLog.targetEntity}</strong> ({selectedLog.targetId || '—'})</div>
              <div>Summary: {selectedLog.summary || '—'}</div>
              {selectedLog.correlationId && (
                <div>Correlation ID: <span className="font-mono">{selectedLog.correlationId}</span></div>
              )}
            </div>
            {(selectedLog.changes?.before || selectedLog.before) && (
              <div>
                <div className="text-xs font-bold text-gray-700 mb-1">Before</div>
                <pre className="p-3 bg-gray-50 rounded-xl text-xs overflow-x-auto border border-gray-200">
                  {JSON.stringify(selectedLog.changes?.before || selectedLog.before, null, 2)}
                </pre>
              </div>
            )}
            {(selectedLog.changes?.after || selectedLog.after) && (
              <div>
                <div className="text-xs font-bold text-gray-700 mb-1">After</div>
                <pre className="p-3 bg-gray-50 rounded-xl text-xs overflow-x-auto border border-gray-200">
                  {JSON.stringify(selectedLog.changes?.after || selectedLog.after, null, 2)}
                </pre>
              </div>
            )}
            {(selectedLog.changes || selectedLog.metadata) && (
              <div>
                <div className="text-xs font-bold text-gray-700 mb-1">Recorded Details / Changes</div>
                <pre className="p-3 bg-gray-50 rounded-xl text-xs overflow-x-auto border border-gray-200">
                  {JSON.stringify(selectedLog.changes || selectedLog.metadata, null, 2)}
                </pre>
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  )
}
