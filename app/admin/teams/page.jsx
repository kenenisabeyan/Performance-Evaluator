'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Layers, Plus, Search, Edit3, Power, AlertCircle, CheckCircle2, X } from 'lucide-react'
import { Card } from '@/components/ui/card'

export default function AdminTeamsPage() {
  const [teams, setTeams] = useState([])
  const [departments, setDepartments] = useState([])
  const [employees, setEmployees] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [search, setSearch] = useState('')
  const [departmentFilter, setDepartmentFilter] = useState('')
  const [includeInactive, setIncludeInactive] = useState(true)

  const [modalOpen, setModalOpen] = useState(false)
  const [editingTeam, setEditingTeam] = useState(null)
  const [saving, setSaving] = useState(false)
  const [formState, setFormState] = useState({
    name: '',
    code: '',
    description: '',
    department: '',
    leader: '',
    members: [],
    isActive: true,
  })
  const lastTriggerRef = useRef(null)
  const firstInputRef = useRef(null)

  const closeModal = useCallback(() => {
    setModalOpen(false)
    const prev = lastTriggerRef.current
    if (prev && typeof prev.focus === 'function') {
      requestAnimationFrame(() => prev.focus())
    }
  }, [])

  useEffect(() => {
    if (!modalOpen) return undefined
    requestAnimationFrame(() => firstInputRef.current?.focus())
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        closeModal()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [modalOpen, closeModal])

  const loadData = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [teamRes, deptRes, empRes] = await Promise.all([
        fetch(`/api/admin/teams?includeInactive=${includeInactive ? 'true' : 'false'}`),
        fetch('/api/admin/departments'),
        fetch('/api/admin/employees?limit=100'),
      ])
      const [teamData, deptData, empData] = await Promise.all([
        teamRes.json(),
        deptRes.json(),
        empRes.json(),
      ])
      if (!teamRes.ok) throw new Error(teamData.error || 'Failed to load teams')
      setTeams(teamData.teams || [])
      if (deptRes.ok) setDepartments(deptData.departments || [])
      if (empRes.ok) setEmployees(empData.employees || [])
    } catch (err) {
      setError(err.message || 'Failed to load teams')
    } finally {
      setLoading(false)
    }
  }, [includeInactive])

  useEffect(() => {
    loadData()
  }, [loadData])

  const filteredTeams = useMemo(() => {
    return teams.filter((team) => {
      if (departmentFilter) {
        const deptId = team.department?._id || team.department
        if (String(deptId) !== String(departmentFilter)) return false
      }
      if (search.trim()) {
        const q = search.trim().toLowerCase()
        const hay = `${team.name || ''} ${team.code || ''} ${team.department?.name || ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [teams, departmentFilter, search])

  const openCreate = () => {
    lastTriggerRef.current = document.activeElement
    setEditingTeam(null)
    setFormState({
      name: '',
      code: '',
      description: '',
      department: departments[0]?._id || '',
      leader: '',
      members: [],
      isActive: true,
    })
    setModalOpen(true)
  }

  const openEdit = (team) => {
    lastTriggerRef.current = document.activeElement
    setEditingTeam(team)
    setFormState({
      name: team.name || '',
      code: team.code || '',
      description: team.description || '',
      department: team.department?._id || team.department || '',
      leader: team.leader?._id || team.leader || '',
      members: Array.isArray(team.members) ? team.members.map((m) => String(m._id || m)) : [],
      isActive: team.isActive !== false,
    })
    setModalOpen(true)
  }

  const toggleMember = (empId) => {
    const idStr = String(empId)
    setFormState((p) => ({
      ...p,
      members: p.members.includes(idStr)
        ? p.members.filter((m) => m !== idStr)
        : [...p.members, idStr],
    }))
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
        department: formState.department,
        leader: formState.leader || null,
        members: formState.members,
        isActive: formState.isActive,
      }
      const url = editingTeam ? `/api/admin/teams/${editingTeam._id}` : '/api/admin/teams'
      const method = editingTeam ? 'PUT' : 'POST'
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to save team')
      setNotice(editingTeam ? 'Team updated and membership history synced.' : 'Team created successfully.')
      setModalOpen(false)
      await loadData()
    } catch (err) {
      setError(err.message || 'Failed to save team')
    } finally {
      setSaving(false)
    }
  }

  const handleToggleActive = async (team) => {
    setError('')
    setNotice('')
    try {
      const res = await fetch(`/api/admin/teams/${team._id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: team.isActive === false }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to update team status')
      setNotice(`Team ${team.name} is now ${team.isActive === false ? 'active' : 'inactive'}.`)
      await loadData()
    } catch (err) {
      setError(err.message || 'Failed to update team status')
    }
  }

  const eligibleEmployees = formState.department
    ? employees.filter((e) => !e.department || String(e.department?._id || e.department) === String(formState.department))
    : employees

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Layers className="w-6 h-6 text-[#3b41c5]" /> Team Management
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Create teams inside organizational units, assign team leaders, and synchronize member rosters.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#3b41c5] text-white text-sm font-semibold hover:bg-[#2f34a2]"
        >
          <Plus className="w-4 h-4" /> Create Team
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

      <Card className="p-4 bg-white border border-gray-200 rounded-2xl flex flex-col md:flex-row md:items-center gap-3">
        <div className="flex items-center border border-gray-300 rounded-lg px-3 py-2 bg-white flex-1">
          <Search className="w-4 h-4 text-gray-500 mr-2" />
          <input
            type="text"
            aria-label="Search teams"
            placeholder="Search team name, code, or unit..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full text-sm outline-none"
          />
        </div>
        <select
          aria-label="Filter by organizational unit"
          value={departmentFilter}
          onChange={(e) => setDepartmentFilter(e.target.value)}
          className="px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
        >
          <option value="">All Organizational Units</option>
          {departments.map((d) => (
            <option key={d._id} value={d._id}>{d.name}</option>
          ))}
        </select>
        <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-700">
          <input
            type="checkbox"
            checked={includeInactive}
            onChange={(e) => setIncludeInactive(e.target.checked)}
          />
          Include inactive teams
        </label>
      </Card>

      <Card className="p-0 bg-white border border-gray-200 rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-12 flex justify-center">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[#3b41c5]" />
          </div>
        ) : filteredTeams.length === 0 ? (
          <div className="p-12 text-center text-gray-500 text-sm">No teams match your filters.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-200 text-gray-600 text-xs uppercase">
                <tr>
                  <th className="px-4 py-3 text-left font-bold">Team</th>
                  <th className="px-4 py-3 text-left font-bold">Organizational Unit</th>
                  <th className="px-4 py-3 text-left font-bold">Team Leader</th>
                  <th className="px-4 py-3 text-center font-bold">Members</th>
                  <th className="px-4 py-3 text-left font-bold">Status</th>
                  <th className="px-4 py-3 text-right font-bold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredTeams.map((team) => (
                  <tr key={team._id} className="hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-gray-900">{team.name}</div>
                      <div className="text-xs font-mono text-gray-500">{team.code || '—'}</div>
                    </td>
                    <td className="px-4 py-3 text-gray-700">{team.department?.name || '—'}</td>
                    <td className="px-4 py-3 text-gray-700">
                      {team.leader ? `${team.leader.firstName || ''} ${team.leader.lastName || ''}`.trim() : 'Unassigned'}
                    </td>
                    <td className="px-4 py-3 text-center font-semibold text-gray-900">
                      {Array.isArray(team.members) ? team.members.length : 0}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 text-xs rounded-full font-semibold ${
                          team.isActive !== false ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-600'
                        }`}
                      >
                        {team.isActive !== false ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right space-x-1">
                      <button
                        type="button"
                        onClick={() => openEdit(team)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gray-100 text-gray-700 text-xs font-semibold hover:bg-gray-200"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleActive(team)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-700 text-xs font-semibold hover:bg-amber-100"
                      >
                        <Power className="w-3.5 h-3.5" /> {team.isActive !== false ? 'Deactivate' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="team-modal-title"
        >
          <Card className="w-full max-w-2xl p-6 bg-white rounded-2xl shadow-xl max-h-[90vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between">
              <h2 id="team-modal-title" className="text-lg font-bold text-gray-900">
                {editingTeam ? `Edit Team: ${editingTeam.name}` : 'Create New Team'}
              </h2>
              <button
                type="button"
                aria-label="Close team dialog"
                onClick={closeModal}
                className="p-1 text-gray-600 hover:text-gray-900 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="team-name-input" className="block text-xs font-semibold text-gray-700 mb-1">Team Name *</label>
                  <input
                    ref={firstInputRef}
                    id="team-name-input"
                    type="text"
                    required
                    value={formState.name}
                    onChange={(e) => setFormState((p) => ({ ...p, name: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="team-code-input" className="block text-xs font-semibold text-gray-700 mb-1">Team Code</label>
                  <input
                    id="team-code-input"
                    type="text"
                    value={formState.code}
                    onChange={(e) => setFormState((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="team-dept-select" className="block text-xs font-semibold text-gray-700 mb-1">Organizational Unit *</label>
                  <select
                    id="team-dept-select"
                    required
                    value={formState.department}
                    onChange={(e) => setFormState((p) => ({ ...p, department: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
                  >
                    <option value="">-- Select Unit --</option>
                    {departments.map((d) => (
                      <option key={d._id} value={d._id}>{d.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="team-leader-select" className="block text-xs font-semibold text-gray-700 mb-1">Team Leader</label>
                  <select
                    id="team-leader-select"
                    value={formState.leader}
                    onChange={(e) => setFormState((p) => ({ ...p, leader: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
                  >
                    <option value="">-- Unassigned --</option>
                    {eligibleEmployees.map((emp) => (
                      <option key={emp._id} value={emp._id}>
                        {emp.fullName || `${emp.firstName} ${emp.lastName}`} ({emp.role})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="team-desc-input" className="block text-xs font-semibold text-gray-700 mb-1">Description</label>
                <textarea
                  id="team-desc-input"
                  rows={2}
                  value={formState.description}
                  onChange={(e) => setFormState((p) => ({ ...p, description: e.target.value }))}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-2">
                  Team Members ({formState.members.length} selected)
                </label>
                <div className="max-h-48 overflow-y-auto border border-gray-200 rounded-xl p-2 space-y-1">
                  {eligibleEmployees.length === 0 ? (
                    <p className="text-xs text-gray-500 p-2">No employees found for this unit.</p>
                  ) : (
                    eligibleEmployees.map((emp) => (
                      <label
                        key={emp._id}
                        className="flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-gray-50 text-xs cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={formState.members.includes(String(emp._id))}
                            onChange={() => toggleMember(emp._id)}
                          />
                          <span className="font-medium text-gray-900">
                            {emp.fullName || `${emp.firstName} ${emp.lastName}`}
                          </span>
                          <span className="text-gray-500">({emp.employeeId})</span>
                        </span>
                        <span className="capitalize text-gray-500">{emp.role}</span>
                      </label>
                    ))
                  )}
                </div>
              </div>

              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={formState.isActive}
                  onChange={(e) => setFormState((p) => ({ ...p, isActive: e.target.checked }))}
                />
                Team is active
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-gray-300 text-sm font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-[#3b41c5] text-white text-sm font-semibold disabled:opacity-60"
                >
                  {saving ? 'Saving...' : 'Save Team'}
                </button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </div>
  )
}
