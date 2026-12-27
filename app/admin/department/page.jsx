'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  Building2,
  Plus,
  Search,
  GitBranch,
  Table as TableIcon,
  Edit3,
  Eye,
  Power,
  AlertCircle,
  CheckCircle2,
  X,
} from 'lucide-react'
import { Card } from '@/components/ui/card'

const UNIT_TYPES = [
  'university',
  'college',
  'school',
  'institute',
  'faculty',
  'directorate',
  'department',
  'administrative_office',
  'section',
  'team',
]

function buildTreeNodes(units) {
  const map = new Map()
  const roots = []
  for (const unit of units) {
    map.set(String(unit._id), { ...unit, children: [] })
  }
  for (const node of map.values()) {
    const parentId = node.parentUnit?._id || node.parentUnit
    if (parentId && map.has(String(parentId))) {
      map.get(String(parentId)).children.push(node)
    } else {
      roots.push(node)
    }
  }
  return roots
}

export default function AdminDepartmentPage() {
  const [departments, setDepartments] = useState([])
  const [employees, setEmployees] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [viewMode, setViewMode] = useState('tree')
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')

  const [showFormModal, setShowFormModal] = useState(false)
  const [editingUnit, setEditingUnit] = useState(null)
  const [formState, setFormState] = useState({
    name: '',
    code: '',
    description: '',
    unitType: 'department',
    parentUnit: '',
    manager: '',
    isActive: true,
  })
  const [saving, setSaving] = useState(false)

  const [detailUnit, setDetailUnit] = useState(null)
  const [detailSubunits, setDetailSubunits] = useState([])
  const [loadingDetail, setLoadingDetail] = useState(false)
  const lastTriggerRef = useRef(null)
  const modalFirstInputRef = useRef(null)

  const closeFormModal = useCallback(() => {
    setShowFormModal(false)
    const prev = lastTriggerRef.current
    if (prev && typeof prev.focus === 'function') {
      requestAnimationFrame(() => prev.focus())
    }
  }, [])

  const closeDetailModal = useCallback(() => {
    setDetailUnit(null)
    setDetailSubunits([])
    const prev = lastTriggerRef.current
    if (prev && typeof prev.focus === 'function') {
      requestAnimationFrame(() => prev.focus())
    }
  }, [])

  useEffect(() => {
    if (!showFormModal && !detailUnit && !loadingDetail) return undefined
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        if (showFormModal) closeFormModal()
        else closeDetailModal()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [showFormModal, detailUnit, loadingDetail, closeFormModal, closeDetailModal])

  useEffect(() => {
    if (showFormModal) {
      requestAnimationFrame(() => modalFirstInputRef.current?.focus())
    }
  }, [showFormModal])

  const loadData = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [deptRes, empRes] = await Promise.all([
        fetch('/api/admin/departments?includeInactive=true'),
        fetch('/api/admin/employees?limit=100'),
      ])
      const [deptData, empData] = await Promise.all([deptRes.json(), empRes.json()])
      if (!deptRes.ok) throw new Error(deptData.error || 'Failed to load organizational units')
      setDepartments(deptData.departments || [])
      if (empRes.ok) setEmployees(empData.employees || [])
    } catch (err) {
      setError(err.message || 'Failed to load organizational units')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadData()
  }, [loadData])

  const filteredDepartments = useMemo(() => {
    return departments.filter((d) => {
      if (typeFilter && d.unitType !== typeFilter) return false
      if (statusFilter === 'active' && d.isActive === false) return false
      if (statusFilter === 'inactive' && d.isActive !== false) return false
      if (search.trim()) {
        const q = search.trim().toLowerCase()
        const hay = `${d.name || ''} ${d.code || ''} ${d.unitType || ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [departments, typeFilter, statusFilter, search])

  const treeRoots = useMemo(() => buildTreeNodes(filteredDepartments), [filteredDepartments])

  const openCreate = () => {
    lastTriggerRef.current = document.activeElement
    setEditingUnit(null)
    setFormState({
      name: '',
      code: '',
      description: '',
      unitType: 'department',
      parentUnit: '',
      manager: '',
      isActive: true,
    })
    setShowFormModal(true)
  }

  const openEdit = (unit) => {
    lastTriggerRef.current = document.activeElement
    setEditingUnit(unit)
    setFormState({
      name: unit.name || '',
      code: unit.code || '',
      description: unit.description || '',
      unitType: unit.unitType || 'department',
      parentUnit: unit.parentUnit?._id || unit.parentUnit || '',
      manager: unit.manager?._id || unit.manager || '',
      isActive: unit.isActive !== false,
    })
    setShowFormModal(true)
  }

  const handleSave = async (e) => {
    e.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const payload = {
        name: formState.name.trim(),
        code: formState.code.trim(),
        description: formState.description.trim(),
        unitType: formState.unitType,
        parentUnit: formState.parentUnit || null,
        manager: formState.manager || null,
        isActive: formState.isActive,
      }

      const url = editingUnit ? `/api/admin/departments/${editingUnit._id}` : '/api/admin/departments'
      const method = editingUnit ? 'PUT' : 'POST'
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to save organizational unit')

      setNotice(editingUnit ? 'Organizational unit updated.' : 'Organizational unit created.')
      closeFormModal()
      await loadData()
    } catch (err) {
      setError(err.message || 'Failed to save organizational unit')
    } finally {
      setSaving(false)
    }
  }

  const toggleUnitActive = async (unit) => {
    setError('')
    setNotice('')
    try {
      const res = await fetch(`/api/admin/departments/${unit._id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: unit.isActive === false }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Status update failed')
      setNotice(`${unit.name} is now ${unit.isActive === false ? 'active' : 'inactive'}.`)
      await loadData()
    } catch (err) {
      setError(err.message || 'Status update failed')
    }
  }

  const openUnitDetail = async (unitId) => {
    setLoadingDetail(true)
    setError('')
    try {
      const res = await fetch(`/api/admin/departments/${unitId}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to load unit detail')
      setDetailUnit(data.department)
      setDetailSubunits(data.subordinateUnits || [])
    } catch (err) {
      setError(err.message || 'Failed to load unit detail')
    } finally {
      setLoadingDetail(false)
    }
  }

  const renderTreeBranch = (node, depth = 0) => (
    <div key={node._id} style={{ marginLeft: depth * 20 }} className="mt-2">
      <div className="p-3 rounded-xl border border-gray-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-gray-900 text-sm">{node.name}</span>
            <span className="px-2 py-0.5 text-xs font-mono bg-gray-100 text-gray-700 rounded">{node.code}</span>
            <span className="px-2 py-0.5 text-xs capitalize bg-indigo-50 text-indigo-700 rounded-full font-medium">
              {node.unitType || 'department'}
            </span>
            <span
              className={`px-2 py-0.5 text-xs rounded-full font-semibold ${
                node.isActive !== false ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-600'
              }`}
            >
              {node.isActive !== false ? 'Active' : 'Inactive'}
            </span>
          </div>
          <div className="text-xs text-gray-500 mt-1">
            Head: {node.manager ? `${node.manager.firstName || ''} ${node.manager.lastName || ''}`.trim() : 'Unassigned'}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => openUnitDetail(node._id)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-semibold hover:bg-indigo-100"
          >
            <Eye className="w-3.5 h-3.5" /> Inspect
          </button>
          <button
            type="button"
            onClick={() => openEdit(node)}
            className="p-1.5 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200"
            title="Edit Unit"
          >
            <Edit3 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => toggleUnitActive(node)}
            className="p-1.5 rounded-lg bg-amber-50 text-amber-700 hover:bg-amber-100"
            title={node.isActive !== false ? 'Deactivate Unit' : 'Activate Unit'}
          >
            <Power className="w-4 h-4" />
          </button>
        </div>
      </div>
      {node.children.map((child) => renderTreeBranch(child, depth + 1))}
    </div>
  )

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Building2 className="w-6 h-6 text-[#3b41c5]" /> Organizational Units & Hierarchy
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Configure colleges, schools, directorates, departments, parent-child links, and unit heads.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#3b41c5] text-white text-sm font-semibold hover:bg-[#2f34a2]"
        >
          <Plus className="w-4 h-4" /> New Organizational Unit
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="p-4 rounded-xl bg-green-50 border border-green-200 text-green-800 text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Filter & View Bar */}
      <Card className="p-4 bg-white border border-gray-200 rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
          <div className="flex items-center border border-gray-300 rounded-lg px-3 py-2 bg-white">
            <Search className="w-4 h-4 text-gray-500 mr-2" />
            <input
              type="text"
              aria-label="Search organizational units"
              placeholder="Search name or code..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full text-sm outline-none"
            />
          </div>
          <select
            aria-label="Filter by unit type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
          >
            <option value="">All Unit Types</option>
            {UNIT_TYPES.map((t) => (
              <option key={t} value={t} className="capitalize">{t}</option>
            ))}
          </select>
          <select
            aria-label="Filter by unit status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active Only</option>
            <option value="inactive">Inactive Only</option>
          </select>
        </div>
        <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setViewMode('tree')}
            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-semibold ${
              viewMode === 'tree' ? 'bg-white text-[#3b41c5] shadow-sm' : 'text-gray-600'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" /> Tree View
          </button>
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-semibold ${
              viewMode === 'table' ? 'bg-white text-[#3b41c5] shadow-sm' : 'text-gray-600'
            }`}
          >
            <TableIcon className="w-3.5 h-3.5" /> Table View
          </button>
        </div>
      </Card>

      {loading ? (
        <div className="p-12 flex justify-center">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[#3b41c5]" />
        </div>
      ) : filteredDepartments.length === 0 ? (
        <Card className="p-12 text-center text-gray-500 text-sm bg-white rounded-2xl">
          No organizational units match your filters.
        </Card>
      ) : viewMode === 'tree' ? (
        <div className="space-y-2">{treeRoots.map((root) => renderTreeBranch(root, 0))}</div>
      ) : (
        <Card className="p-0 bg-white border border-gray-200 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-200 text-gray-600 text-xs uppercase">
                <tr>
                  <th className="px-4 py-3 text-left font-bold">Unit</th>
                  <th className="px-4 py-3 text-left font-bold">Type</th>
                  <th className="px-4 py-3 text-left font-bold">Parent Unit</th>
                  <th className="px-4 py-3 text-left font-bold">Unit Head</th>
                  <th className="px-4 py-3 text-left font-bold">Status</th>
                  <th className="px-4 py-3 text-right font-bold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredDepartments.map((unit) => (
                  <tr key={unit._id} className="hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-gray-900">{unit.name}</div>
                      <div className="font-mono text-xs text-gray-500">{unit.code}</div>
                    </td>
                    <td className="px-4 py-3 capitalize">{unit.unitType || 'department'}</td>
                    <td className="px-4 py-3 text-gray-600">{unit.parentUnit?.name || 'Root'}</td>
                    <td className="px-4 py-3 text-gray-700">
                      {unit.manager ? `${unit.manager.firstName || ''} ${unit.manager.lastName || ''}`.trim() : 'Unassigned'}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 text-xs rounded-full font-semibold ${
                          unit.isActive !== false ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-600'
                        }`}
                      >
                        {unit.isActive !== false ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right space-x-1">
                      <button
                        type="button"
                        onClick={() => openUnitDetail(unit._id)}
                        className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-semibold"
                      >
                        Inspect
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(unit)}
                        className="px-2.5 py-1 rounded-lg bg-gray-100 text-gray-700 text-xs font-semibold"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleUnitActive(unit)}
                        className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-700 text-xs font-semibold"
                      >
                        {unit.isActive !== false ? 'Deactivate' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Create / Edit Modal */}
      {showFormModal && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="unit-form-modal-title"
        >
          <Card className="w-full max-w-lg p-6 bg-white rounded-2xl shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 id="unit-form-modal-title" className="text-lg font-bold text-gray-900">
                {editingUnit ? `Edit ${editingUnit.name}` : 'Create Organizational Unit'}
              </h2>
              <button
                type="button"
                aria-label="Close unit dialog"
                onClick={closeFormModal}
                className="p-1 text-gray-600 hover:text-gray-900 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="unit-name-input" className="block text-xs font-semibold text-gray-700 mb-1">Unit Name *</label>
                  <input
                    ref={modalFirstInputRef}
                    id="unit-name-input"
                    type="text"
                    required
                    value={formState.name}
                    onChange={(e) => setFormState((p) => ({ ...p, name: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="unit-code-input" className="block text-xs font-semibold text-gray-700 mb-1">Code *</label>
                  <input
                    id="unit-code-input"
                    type="text"
                    required
                    placeholder="e.g. CSE"
                    value={formState.code}
                    onChange={(e) => setFormState((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="unit-type-select" className="block text-xs font-semibold text-gray-700 mb-1">Unit Type</label>
                  <select
                    id="unit-type-select"
                    value={formState.unitType}
                    onChange={(e) => setFormState((p) => ({ ...p, unitType: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white capitalize"
                  >
                    {UNIT_TYPES.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="unit-parent-select" className="block text-xs font-semibold text-gray-700 mb-1">Parent Unit</label>
                  <select
                    id="unit-parent-select"
                    value={formState.parentUnit}
                    onChange={(e) => setFormState((p) => ({ ...p, parentUnit: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
                  >
                    <option value="">-- Root Unit --</option>
                    {departments
                      .filter((d) => !editingUnit || d._id !== editingUnit._id)
                      .map((d) => (
                        <option key={d._id} value={d._id}>{d.name} ({d.code})</option>
                      ))}
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="unit-manager-select" className="block text-xs font-semibold text-gray-700 mb-1">Unit Manager / Head</label>
                <select
                  id="unit-manager-select"
                  value={formState.manager}
                  onChange={(e) => setFormState((p) => ({ ...p, manager: e.target.value }))}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
                >
                  <option value="">-- Unassigned --</option>
                  {employees.map((emp) => (
                    <option key={emp._id} value={emp._id}>
                      {emp.fullName || `${emp.firstName} ${emp.lastName}`} ({emp.role})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="unit-description-input" className="block text-xs font-semibold text-gray-700 mb-1">Description</label>
                <textarea
                  id="unit-description-input"
                  rows={2}
                  value={formState.description}
                  onChange={(e) => setFormState((p) => ({ ...p, description: e.target.value }))}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
              </div>
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={formState.isActive}
                  onChange={(e) => setFormState((p) => ({ ...p, isActive: e.target.checked }))}
                />
                Organizational unit is active
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={closeFormModal}
                  className="px-4 py-2 rounded-lg border border-gray-300 text-sm font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-[#3b41c5] text-white text-sm font-semibold disabled:opacity-60"
                >
                  {saving ? 'Saving...' : 'Save Unit'}
                </button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* Unit Detail Modal */}
      {(detailUnit || loadingDetail) && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="unit-detail-modal-title"
        >
          <Card className="w-full max-w-2xl p-6 bg-white rounded-2xl shadow-xl max-h-[85vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between">
              <h2 id="unit-detail-modal-title" className="text-lg font-bold text-gray-900">
                {loadingDetail ? 'Loading Unit Details...' : `${detailUnit.name} (${detailUnit.code})`}
              </h2>
              <button
                type="button"
                aria-label="Close unit details dialog"
                onClick={closeDetailModal}
                className="p-1 text-gray-600 hover:text-gray-900 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {detailUnit && (
              <div className="space-y-4 text-sm">
                <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-gray-50 border border-gray-200">
                  <div>
                    <span className="text-xs text-gray-500 block">Unit Type</span>
                    <strong className="capitalize">{detailUnit.unitType}</strong>
                  </div>
                  <div>
                    <span className="text-xs text-gray-500 block">Manager</span>
                    <strong>
                      {detailUnit.manager
                        ? `${detailUnit.manager.firstName || ''} ${detailUnit.manager.lastName || ''}`.trim()
                        : 'Unassigned'}
                    </strong>
                  </div>
                  <div className="col-span-2">
                    <span className="text-xs text-gray-500 block">Description</span>
                    <span>{detailUnit.description || '—'}</span>
                  </div>
                </div>

                <div>
                  <h3 className="font-bold text-gray-800 mb-2">Subordinate Units ({detailSubunits.length})</h3>
                  {detailSubunits.length === 0 ? (
                    <p className="text-xs text-gray-500">No child units.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {detailSubunits.map((sub) => (
                        <div key={sub._id} className="p-2 rounded-lg border border-gray-200 flex justify-between">
                          <span className="font-medium">{sub.name} ({sub.code})</span>
                          <span className="text-xs capitalize text-gray-500">{sub.unitType}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="font-bold text-gray-800 mb-2">
                    Assigned Employees ({Array.isArray(detailUnit.employees) ? detailUnit.employees.length : 0})
                  </h3>
                  {!detailUnit.employees || detailUnit.employees.length === 0 ? (
                    <p className="text-xs text-gray-500">No employees assigned directly to this unit.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {detailUnit.employees.map((emp) => (
                        <Link
                          key={emp._id}
                          href={`/admin/employees/${emp._id}`}
                          className="p-2 rounded-lg border border-gray-200 flex items-center justify-between hover:bg-gray-50"
                        >
                          <span className="font-medium text-gray-900">
                            {emp.firstName} {emp.lastName} ({emp.employeeId})
                          </span>
                          <span className="text-xs text-gray-500 capitalize">{emp.position || emp.role}</span>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  )
}
