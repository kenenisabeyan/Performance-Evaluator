'use client'

import React, { Suspense, useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import {
  Users,
  Search,
  UserPlus,
  CheckCircle2,
  XCircle,
  ArrowRightLeft,
  Edit3,
  ExternalLink,
  AlertCircle,
  X,
} from 'lucide-react'
import { Card } from '@/components/ui/card'

function AdminEmployeeDirectoryContent() {
  const searchParams = useSearchParams()
  const initialSearch = searchParams.get('search') || ''

  const [employees, setEmployees] = useState([])
  const [departments, setDepartments] = useState([])
  const [teams, setTeams] = useState([])
  const [pagination, setPagination] = useState({ page: 1, limit: 15, totalEmployees: 0, totalPages: 1 })
  const [statistics, setStatistics] = useState({ total: 0, roles: [], departments: [] })

  const [filters, setFilters] = useState({
    search: initialSearch,
    role: '',
    department: '',
    includeSubunits: true,
    team: '',
    employeeCategory: '',
    employmentStatus: '',
    isActive: '',
    approvalStatus: '',
    sortBy: 'createdAt',
    sortOrder: 'desc',
  })
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  // Quick edit dialog
  const [editingEmployee, setEditingEmployee] = useState(null)
  const [editForm, setEditForm] = useState({ role: 'employee', isActive: true, employmentStatus: 'active' })
  const [savingEdit, setSavingEdit] = useState(false)

  // Quick transfer dialog
  const [transferEmployee, setTransferEmployee] = useState(null)
  const [transferForm, setTransferForm] = useState({
    department: '',
    team: '',
    supervisor: '',
    position: '',
    changeType: 'transfer',
    reason: '',
  })
  const [savingTransfer, setSavingTransfer] = useState(false)

  const loadReferenceData = useCallback(async () => {
    try {
      const [deptRes, teamRes] = await Promise.all([
        fetch('/api/admin/departments?includeInactive=true'),
        fetch('/api/admin/teams?includeInactive=true'),
      ])
      const [deptData, teamData] = await Promise.all([deptRes.json(), teamRes.json()])
      if (deptRes.ok) setDepartments(deptData.departments || [])
      if (teamRes.ok) setTeams(teamData.teams || [])
    } catch {
      // Non-blocking reference fetch failure handled cleanly
    }
  }, [])

  const fetchEmployees = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams()
      params.set('page', String(page))
      params.set('limit', '15')
      if (filters.search.trim()) params.set('search', filters.search.trim())
      if (filters.role) params.set('role', filters.role)
      if (filters.department) {
        params.set('department', filters.department)
        params.set('includeSubunits', filters.includeSubunits ? 'true' : 'false')
      }
      if (filters.team) params.set('team', filters.team)
      if (filters.employeeCategory) params.set('employeeCategory', filters.employeeCategory)
      if (filters.employmentStatus) params.set('employmentStatus', filters.employmentStatus)
      if (filters.isActive) params.set('isActive', filters.isActive)
      if (filters.approvalStatus) params.set('approvalStatus', filters.approvalStatus)
      if (filters.sortBy) params.set('sortBy', filters.sortBy)
      if (filters.sortOrder) params.set('sortOrder', filters.sortOrder)

      const res = await fetch(`/api/admin/employees?${params.toString()}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to load employees')

      setEmployees(data.employees || [])
      setPagination(data.pagination || { page: 1, limit: 15, totalEmployees: 0, totalPages: 1 })
      setStatistics(data.statistics || { total: 0, roles: [], departments: [] })
    } catch (err) {
      setError(err.message || 'Failed to load employees')
    } finally {
      setLoading(false)
    }
  }, [filters, page])

  useEffect(() => {
    loadReferenceData()
  }, [loadReferenceData])

  useEffect(() => {
    fetchEmployees()
  }, [fetchEmployees])

  const updateFilter = (field, value) => {
    setPage(1)
    setFilters((prev) => ({ ...prev, [field]: value }))
  }

  const resetFilters = () => {
    setPage(1)
    setFilters({
      search: '',
      role: '',
      department: '',
      includeSubunits: true,
      team: '',
      employeeCategory: '',
      employmentStatus: '',
      isActive: '',
      approvalStatus: '',
      sortBy: 'createdAt',
      sortOrder: 'desc',
    })
  }

  const handleApproval = async (id, decision) => {
    setError('')
    setNotice('')
    try {
      const res = await fetch(`/api/admin/users/${id}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision,
          reason: decision === 'approve' ? 'Approved from employee directory' : 'Rejected from employee directory',
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Approval update failed')
      setNotice(data.message || `User ${decision}d successfully.`)
      await fetchEmployees()
    } catch (err) {
      setError(err.message || 'Approval update failed')
    }
  }

  const openQuickEdit = (emp) => {
    setEditingEmployee(emp)
    setEditForm({
      role: emp.role || 'employee',
      isActive: Boolean(emp.isActive),
      employmentStatus: emp.employmentStatus || 'active',
    })
  }

  const submitQuickEdit = async (e) => {
    e.preventDefault()
    if (!editingEmployee) return
    setSavingEdit(true)
    setError('')
    setNotice('')
    try {
      const res = await fetch(`/api/admin/employees/${editingEmployee._id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editForm),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to update employee')
      setNotice(`Updated access and status for ${editingEmployee.firstName} ${editingEmployee.lastName}.`)
      setEditingEmployee(null)
      await fetchEmployees()
    } catch (err) {
      setError(err.message || 'Failed to update employee')
    } finally {
      setSavingEdit(false)
    }
  }

  const openTransfer = (emp) => {
    setTransferEmployee(emp)
    setTransferForm({
      department: emp.department?._id || emp.department || '',
      team: emp.team?._id || emp.team || '',
      supervisor: emp.supervisor?._id || emp.supervisor || '',
      position: emp.position || '',
      changeType: 'department_transfer',
      reason: '',
    })
  }

  const submitTransfer = async (e) => {
    e.preventDefault()
    if (!transferEmployee) return
    setSavingTransfer(true)
    setError('')
    setNotice('')
    try {
      const payload = {
        department: transferForm.department || undefined,
        team: transferForm.team || null,
        supervisor: transferForm.supervisor || null,
        position: transferForm.position || undefined,
        changeType: transferForm.changeType,
        reason: transferForm.reason || 'Administrative reassignment',
      }
      const res = await fetch(`/api/admin/employees/${transferEmployee._id}/assignments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Transfer failed')
      setNotice(`Assignment recorded for ${transferEmployee.firstName} ${transferEmployee.lastName}.`)
      setTransferEmployee(null)
      await fetchEmployees()
    } catch (err) {
      setError(err.message || 'Transfer failed')
    } finally {
      setSavingTransfer(false)
    }
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Users className="w-6 h-6 text-[#3b41c5]" /> Enterprise Employee Directory
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Search, filter across organizational sub-units, manage approvals, and inspect full HR lifecycle records.
          </p>
        </div>
        <Link
          href="/admin/dashboard/newusers"
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#3b41c5] text-white text-sm font-semibold hover:bg-[#2f34a2]"
        >
          <UserPlus className="w-4 h-4" /> Register Employee
        </Link>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="p-4 bg-white border border-gray-200 rounded-xl">
          <div className="text-xs font-semibold text-gray-500 uppercase">Total Employees</div>
          <div className="text-2xl font-bold text-gray-900 mt-1">{statistics.total ?? 0}</div>
        </Card>
        <Card className="p-4 bg-white border border-gray-200 rounded-xl">
          <div className="text-xs font-semibold text-gray-500 uppercase">Active Accounts</div>
          <div className="text-2xl font-bold text-green-700 mt-1">
            {Array.isArray(statistics.roles)
              ? statistics.roles.reduce((sum, r) => sum + (r.activeCount || 0), 0)
              : 0}
          </div>
        </Card>
        <Card className="p-4 bg-white border border-gray-200 rounded-xl">
          <div className="text-xs font-semibold text-gray-500 uppercase">Matching Current Filter</div>
          <div className="text-2xl font-bold text-indigo-700 mt-1">{pagination.totalEmployees ?? employees.length}</div>
        </Card>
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

      {/* Filter Bar */}
      <Card className="p-4 bg-white border border-gray-200 rounded-2xl space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="flex items-center border border-gray-300 rounded-lg px-3 py-2 bg-white">
            <Search className="w-4 h-4 text-gray-400 mr-2" />
            <input
              type="text"
              aria-label="Search employees"
              placeholder="Name, email, ID, position..."
              value={filters.search}
              onChange={(e) => updateFilter('search', e.target.value)}
              className="w-full text-sm outline-none"
            />
          </div>

          <select
            aria-label="Filter by organizational unit"
            value={filters.department}
            onChange={(e) => updateFilter('department', e.target.value)}
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
          >
            <option value="">All Organizational Units</option>
            {departments.map((d) => (
              <option key={d._id} value={d._id}>{d.name}</option>
            ))}
          </select>

          <select
            aria-label="Filter by team"
            value={filters.team}
            onChange={(e) => updateFilter('team', e.target.value)}
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
          >
            <option value="">All Teams</option>
            {teams.map((t) => (
              <option key={t._id} value={t._id}>{t.name}</option>
            ))}
          </select>

          <select
            aria-label="Filter by role"
            value={filters.role}
            onChange={(e) => updateFilter('role', e.target.value)}
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
          >
            <option value="">All Roles</option>
            <option value="employee">Employee</option>
            <option value="team-leader">Team Leader</option>
            <option value="admin">Admin</option>
          </select>

          <select
            aria-label="Filter by category"
            value={filters.employeeCategory}
            onChange={(e) => updateFilter('employeeCategory', e.target.value)}
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
          >
            <option value="">All Categories</option>
            <option value="academic">Academic</option>
            <option value="administrative">Administrative</option>
            <option value="technical">Technical</option>
            <option value="management">Management</option>
            <option value="other">Other</option>
          </select>

          <select
            aria-label="Filter by employment status"
            value={filters.employmentStatus}
            onChange={(e) => updateFilter('employmentStatus', e.target.value)}
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
          >
            <option value="">All Employment Statuses</option>
            <option value="active">Active</option>
            <option value="on_leave">On Leave</option>
            <option value="suspended">Suspended</option>
            <option value="terminated">Terminated</option>
            <option value="retired">Retired</option>
            <option value="inactive">Inactive</option>
          </select>

          <select
            aria-label="Filter by approval status"
            value={filters.approvalStatus}
            onChange={(e) => updateFilter('approvalStatus', e.target.value)}
            className="px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
          >
            <option value="">All Approval States</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </select>

          <div className="flex gap-2">
            <select
              aria-label="Sort by"
              value={filters.sortBy}
              onChange={(e) => updateFilter('sortBy', e.target.value)}
              className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
            >
              <option value="createdAt">Newest Created</option>
              <option value="lastName">Last Name</option>
              <option value="firstName">First Name</option>
              <option value="hireDate">Hire Date</option>
              <option value="employeeId">Employee ID</option>
            </select>
            <select
              aria-label="Sort order"
              value={filters.sortOrder}
              onChange={(e) => updateFilter('sortOrder', e.target.value)}
              className="px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
            >
              <option value="desc">Desc</option>
              <option value="asc">Asc</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-4">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-gray-700 cursor-pointer">
              <input
                type="checkbox"
                checked={filters.includeSubunits}
                onChange={(e) => updateFilter('includeSubunits', e.target.checked)}
                className="rounded border-gray-300 text-[#3b41c5]"
              />
              Include child organizational units
            </label>
            <select
              aria-label="Filter by login activation"
              value={filters.isActive}
              onChange={(e) => updateFilter('isActive', e.target.value)}
              className="px-2.5 py-1 border border-gray-300 rounded-lg text-xs bg-white"
            >
              <option value="">Login: Any</option>
              <option value="true">Login: Active</option>
              <option value="false">Login: Inactive</option>
            </select>
          </div>
          <button
            type="button"
            onClick={resetFilters}
            className="text-xs font-semibold text-[#3b41c5] hover:underline"
          >
            Reset Filters
          </button>
        </div>
      </Card>

      {/* Table */}
      <Card className="p-0 bg-white border border-gray-200 rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-12 flex justify-center">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[#3b41c5]" />
          </div>
        ) : employees.length === 0 ? (
          <div className="p-12 text-center text-gray-500 text-sm">
            No employees match the selected filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-200 text-gray-600 text-xs uppercase">
                <tr>
                  <th className="px-4 py-3 text-left font-bold">Employee</th>
                  <th className="px-4 py-3 text-left font-bold">ID & Role</th>
                  <th className="px-4 py-3 text-left font-bold">Unit & Team</th>
                  <th className="px-4 py-3 text-left font-bold">Category</th>
                  <th className="px-4 py-3 text-left font-bold">Status</th>
                  <th className="px-4 py-3 text-right font-bold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {employees.map((emp) => (
                  <tr key={emp._id} className="hover:bg-gray-50/80 transition-colors">
                    <td className="px-4 py-3">
                      <Link href={`/admin/employees/${emp._id}`} className="font-semibold text-gray-900 hover:text-[#3b41c5]">
                        {emp.fullName || `${emp.firstName} ${emp.lastName}`}
                      </Link>
                      <div className="text-xs text-gray-500">{emp.email}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-mono text-xs text-gray-700">{emp.employeeId}</div>
                      <span className="inline-block mt-0.5 px-2 py-0.5 text-xs rounded-full bg-indigo-50 text-indigo-700 capitalize font-medium">
                        {emp.role}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-gray-800">{emp.department?.name || 'Unassigned'}</div>
                      <div className="text-xs text-gray-500">
                        {emp.position || '—'} {emp.team?.name ? `• ${emp.team.name}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3 capitalize text-xs text-gray-700">
                      <div>{emp.employeeCategory || 'other'}</div>
                      <div className="text-gray-500">{emp.employmentType || 'full-time'}</div>
                    </td>
                    <td className="px-4 py-3 space-y-1">
                      <div className="flex flex-wrap gap-1">
                        <span
                          className={`px-2 py-0.5 text-xs rounded-full font-semibold ${
                            emp.isActive ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-600'
                          }`}
                        >
                          {emp.isActive ? 'Login Active' : 'Login Disabled'}
                        </span>
                        <span className="px-2 py-0.5 text-xs rounded-full font-semibold bg-slate-100 text-slate-700 capitalize">
                          {emp.employmentStatus || 'active'}
                        </span>
                      </div>
                      {emp.approvalStatus === 'pending' && (
                        <div className="text-xs text-amber-600 font-semibold">Pending Approval</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Link
                          href={`/admin/employees/${emp._id}`}
                          title="Open Full HR Profile"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#3b41c5]/10 text-[#3b41c5] hover:bg-[#3b41c5]/20 text-xs font-semibold"
                        >
                          <ExternalLink className="w-3.5 h-3.5" /> Details
                        </Link>
                        {emp.approvalStatus === 'pending' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleApproval(emp._id, 'approve')}
                              title="Approve"
                              className="p-1.5 rounded-lg bg-green-50 text-green-700 hover:bg-green-100"
                            >
                              <CheckCircle2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApproval(emp._id, 'reject')}
                              title="Reject"
                              className="p-1.5 rounded-lg bg-red-50 text-red-700 hover:bg-red-100"
                            >
                              <XCircle className="w-4 h-4" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => openQuickEdit(emp)}
                          title="Quick Role/Status Edit"
                          className="p-1.5 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openTransfer(emp)}
                          title="Transfer / Reassign"
                          className="p-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100"
                        >
                          <ArrowRightLeft className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-gray-100 flex items-center justify-between text-xs text-gray-600 bg-gray-50">
          <span>
            Showing page {pagination.page} of {pagination.totalPages || 1} ({pagination.totalEmployees ?? 0} employees)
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

      {/* Quick Role & Status Modal */}
      {editingEmployee && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <Card className="w-full max-w-md p-6 bg-white rounded-2xl shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-gray-900">
                Access & Lifecycle: {editingEmployee.firstName} {editingEmployee.lastName}
              </h2>
              <button type="button" onClick={() => setEditingEmployee(null)} className="p-1 text-gray-500">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={submitQuickEdit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Role</label>
                <select
                  value={editForm.role}
                  onChange={(e) => setEditForm((p) => ({ ...p, role: e.target.value }))}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
                >
                  <option value="employee">Employee</option>
                  <option value="team-leader">Team Leader</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Employment Status</label>
                <select
                  value={editForm.employmentStatus}
                  onChange={(e) => setEditForm((p) => ({ ...p, employmentStatus: e.target.value }))}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
                >
                  <option value="active">Active</option>
                  <option value="on_leave">On Leave</option>
                  <option value="suspended">Suspended</option>
                  <option value="terminated">Terminated</option>
                  <option value="retired">Retired</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={editForm.isActive}
                  onChange={(e) => setEditForm((p) => ({ ...p, isActive: e.target.checked }))}
                />
                Login account active
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingEmployee(null)}
                  className="px-4 py-2 rounded-lg border border-gray-300 text-sm font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-4 py-2 rounded-lg bg-[#3b41c5] text-white text-sm font-semibold disabled:opacity-60"
                >
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* Quick Transfer Modal */}
      {transferEmployee && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <Card className="w-full max-w-lg p-6 bg-white rounded-2xl shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-gray-900">
                Reassign / Transfer: {transferEmployee.firstName} {transferEmployee.lastName}
              </h2>
              <button type="button" onClick={() => setTransferEmployee(null)} className="p-1 text-gray-500">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={submitTransfer} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Organizational Unit *</label>
                <select
                  required
                  value={transferForm.department}
                  onChange={(e) => setTransferForm((p) => ({ ...p, department: e.target.value, team: '' }))}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
                >
                  <option value="">-- Select Unit --</option>
                  {departments.map((d) => (
                    <option key={d._id} value={d._id}>{d.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Team</label>
                <select
                  value={transferForm.team}
                  onChange={(e) => setTransferForm((p) => ({ ...p, team: e.target.value }))}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
                >
                  <option value="">-- Unassigned --</option>
                  {teams
                    .filter((t) => !transferForm.department || String(t.department?._id || t.department) === String(transferForm.department))
                    .map((t) => (
                      <option key={t._id} value={t._id}>{t.name}</option>
                    ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Position</label>
                  <input
                    type="text"
                    value={transferForm.position}
                    onChange={(e) => setTransferForm((p) => ({ ...p, position: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Change Type</label>
                  <select
                    value={transferForm.changeType}
                    onChange={(e) => setTransferForm((p) => ({ ...p, changeType: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
                  >
                    <option value="department_transfer">Department Transfer</option>
                    <option value="position_change">Position Change</option>
                    <option value="team_change">Team Change</option>
                    <option value="supervisor_change">Supervisor Change</option>
                    <option value="reorganization">Reorganization</option>
                    <option value="status_change">Status Change</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Reason *</label>
                <input
                  type="text"
                  required
                  placeholder="Administrative reason for audit log"
                  value={transferForm.reason}
                  onChange={(e) => setTransferForm((p) => ({ ...p, reason: e.target.value }))}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTransferEmployee(null)}
                  className="px-4 py-2 rounded-lg border border-gray-300 text-sm font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingTransfer}
                  className="px-4 py-2 rounded-lg bg-[#3b41c5] text-white text-sm font-semibold disabled:opacity-60"
                >
                  {savingTransfer ? 'Saving...' : 'Confirm Transfer'}
                </button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </div>
  )
}

export default function AdminEmployeeDirectoryPage() {
  return (
    <Suspense
      fallback={
        <div className="p-12 flex justify-center">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[#3b41c5]" />
        </div>
      }
    >
      <AdminEmployeeDirectoryContent />
    </Suspense>
  )
}
