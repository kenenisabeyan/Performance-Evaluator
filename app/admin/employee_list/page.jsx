'use client'

import React, { useState, useEffect, useCallback } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Search,
  Filter,
  Edit,
  Trash2,
  UserPlus,
  Users,
  ArrowRightLeft,
  CheckCircle,
  XCircle,
  MoreHorizontal,
} from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

export default function EmployeeList() {
  const [employees, setEmployees] = useState([])
  const [departments, setDepartments] = useState([])
  const [teams, setTeams] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filters, setFilters] = useState({
    search: '',
    role: '',
    department: '',
    isActive: '',
    approvalStatus: '',
  })
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
  })
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false)
  const [editingEmployee, setEditingEmployee] = useState(null)
  const [editForm, setEditForm] = useState({
    role: '',
    permissions: [],
    isActive: true,
  })

  const [isTransferDialogOpen, setIsTransferDialogOpen] = useState(false)
  const [transferEmployee, setTransferEmployee] = useState(null)
  const [transferForm, setTransferForm] = useState({
    department: '',
    team: '',
    position: '',
    changeType: 'department_transfer',
    reason: '',
  })

  const fetchReferenceData = useCallback(async () => {
    try {
      const [deptRes, teamRes] = await Promise.all([
        fetch('/api/admin/departments?limit=200'),
        fetch('/api/admin/teams?limit=200'),
      ])
      if (deptRes.ok) {
        const dData = await deptRes.json()
        setDepartments(dData.departments || [])
      }
      if (teamRes.ok) {
        const tData = await teamRes.json()
        setTeams(tData.teams || [])
      }
    } catch {
      // ignore non-critical reference fetch failures
    }
  }, [])

  const fetchEmployees = useCallback(async () => {
    try {
      setLoading(true)
      const params = new URLSearchParams({
        page: pagination.page.toString(),
        limit: pagination.limit.toString(),
      })
      if (filters.search) params.set('search', filters.search)
      if (filters.role) params.set('role', filters.role)
      if (filters.department) params.set('department', filters.department)
      if (filters.isActive) params.set('isActive', filters.isActive)
      if (filters.approvalStatus) params.set('approvalStatus', filters.approvalStatus)

      const response = await fetch(`/api/admin/employees?${params.toString()}`)
      if (!response.ok) throw new Error('Failed to fetch employees')
      const data = await response.json()

      setEmployees(data.employees || [])
      setPagination((prev) => ({
        ...prev,
        total: data.pagination?.totalEmployees || 0,
        totalPages: data.pagination?.totalPages || 0,
      }))
      setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [filters, pagination.page, pagination.limit])

  useEffect(() => {
    fetchReferenceData()
  }, [fetchReferenceData])

  useEffect(() => {
    fetchEmployees()
  }, [fetchEmployees])

  const handleFilterChange = (key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value }))
    setPagination((prev) => ({ ...prev, page: 1 }))
  }

  const handleEdit = (employee) => {
    setEditingEmployee(employee)
    setEditForm({
      role: employee.role,
      permissions: employee.permissions || [],
      isActive: employee.isActive,
    })
    setIsEditDialogOpen(true)
  }

  const handleEditSubmit = async (e) => {
    e.preventDefault()
    try {
      const response = await fetch(`/api/roles/${editingEmployee._id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editForm),
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.error || 'Failed to update employee')
      }

      setIsEditDialogOpen(false)
      setEditingEmployee(null)
      fetchEmployees()
    } catch (err) {
      setError(err.message)
    }
  }

  const openTransferDialog = (employee) => {
    setTransferEmployee(employee)
    setTransferForm({
      department: employee.department?._id || '',
      team: employee.team?._id || '',
      position: employee.position || '',
      changeType: 'department_transfer',
      reason: '',
    })
    setIsTransferDialogOpen(true)
  }

  const handleTransferSubmit = async (e) => {
    e.preventDefault()
    try {
      const response = await fetch(`/api/admin/employees/${transferEmployee._id}/assignments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          department: transferForm.department,
          team: transferForm.team || null,
          position: transferForm.position,
          changeType: transferForm.changeType,
          reason: transferForm.reason,
        }),
      })
      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.error || 'Failed to transfer employee')
      }
      setIsTransferDialogOpen(false)
      setTransferEmployee(null)
      fetchEmployees()
    } catch (err) {
      setError(err.message)
    }
  }

  const handleApproval = async (employeeId, decision) => {
    try {
      const response = await fetch(`/api/admin/users/${employeeId}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision }),
      })
      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.error || `Failed to ${decision} account`)
      }
      fetchEmployees()
    } catch (err) {
      setError(err.message)
    }
  }

  const handleDelete = async (employeeId) => {
    if (!confirm('Are you sure you want to deactivate this employee?')) return

    try {
      const response = await fetch(`/api/roles/${employeeId}`, {
        method: 'DELETE',
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.error || 'Failed to deactivate employee')
      }

      fetchEmployees()
    } catch (err) {
      setError(err.message)
    }
  }

  const getRoleColor = (role) => {
    switch (role) {
      case 'admin':
        return 'bg-red-100 text-red-800'
      case 'team-leader':
        return 'bg-blue-100 text-blue-800'
      case 'employee':
        return 'bg-green-100 text-green-800'
      default:
        return 'bg-gray-100 text-gray-800'
    }
  }

  const getStatusColor = (isActive) => {
    return isActive ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
  }

  if (loading && employees.length === 0) {
    return (
      <div className="flex justify-center items-center min-h-[50vh]">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-indigo-600 mx-auto"></div>
          <p className="mt-4 text-gray-600 font-medium">Loading employees...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex justify-between items-center mb-8 border-b border-gray-200 pb-6">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 tracking-tight">Employee Management</h1>
          <p className="text-gray-500 mt-2 text-sm font-medium">
            Manage accounts, approvals, roles, and organizational assignments
          </p>
        </div>

        <Button
          onClick={() => (window.location.href = '/admin/dashboard/newusers')}
          className="bg-indigo-600 hover:bg-indigo-700"
        >
          <UserPlus className="w-4 h-4 mr-2" />
          Add New Employee
        </Button>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">
          {error}
        </div>
      )}

      <Card className="mb-6">
        <CardHeader>
          <CardTitle className="flex items-center">
            <Filter className="w-5 h-5 mr-2" />
            Filters
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
            <div>
              <Label htmlFor="search">Search</Label>
              <div className="relative">
                <Search className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
                <Input
                  id="search"
                  placeholder="Search employees..."
                  value={filters.search}
                  onChange={(e) => handleFilterChange('search', e.target.value)}
                  className="pl-10"
                />
              </div>
            </div>

            <div>
              <Label htmlFor="role">Role</Label>
              <Select value={filters.role} onValueChange={(value) => handleFilterChange('role', value)}>
                <SelectTrigger>
                  <SelectValue placeholder="All roles" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">All roles</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                  <SelectItem value="team-leader">Team Leader</SelectItem>
                  <SelectItem value="employee">Employee</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label htmlFor="department">Department</Label>
              <Select
                value={filters.department}
                onValueChange={(value) => handleFilterChange('department', value)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="All departments" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">All departments</SelectItem>
                  {departments.map((dept) => (
                    <SelectItem key={dept._id} value={dept._id}>
                      {dept.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label htmlFor="status">Status</Label>
              <Select
                value={filters.isActive}
                onValueChange={(value) => handleFilterChange('isActive', value)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="All statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">All statuses</SelectItem>
                  <SelectItem value="true">Active</SelectItem>
                  <SelectItem value="false">Inactive</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label htmlFor="approval">Approval</Label>
              <Select
                value={filters.approvalStatus}
                onValueChange={(value) => handleFilterChange('approvalStatus', value)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="All approvals" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">All approvals</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="approved">Approved</SelectItem>
                  <SelectItem value="rejected">Rejected</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between">
            <span>Employees ({pagination.total})</span>
            <div className="text-sm text-gray-500">
              Page {pagination.page} of {Math.max(pagination.totalPages, 1)}
            </div>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {employees.length === 0 ? (
            <div className="text-center py-8 text-gray-500">
              <Users className="w-16 h-16 mx-auto mb-4 text-gray-300" />
              <p>No employees found matching your criteria.</p>
            </div>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Employee</TableHead>
                    <TableHead>ID</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Department</TableHead>
                    <TableHead>Team</TableHead>
                    <TableHead>Position</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {employees.map((employee) => (
                    <TableRow key={employee._id}>
                      <TableCell>
                        <div className="flex items-center space-x-3">
                          <div className="w-10 h-10 bg-gray-200 rounded-full flex items-center justify-center">
                            <span className="text-sm font-medium text-gray-600">
                              {employee.firstName?.[0]}
                              {employee.lastName?.[0]}
                            </span>
                          </div>
                          <div>
                            <div className="font-medium">{employee.fullName}</div>
                            <div className="text-sm text-gray-500">{employee.email}</div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{employee.employeeId}</Badge>
                      </TableCell>
                      <TableCell>
                        <Badge className={getRoleColor(employee.role)}>{employee.role}</Badge>
                      </TableCell>
                      <TableCell>{employee.department?.name || 'Not Assigned'}</TableCell>
                      <TableCell>{employee.team?.name || 'None'}</TableCell>
                      <TableCell>{employee.position || '-'}</TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-1">
                          <Badge className={getStatusColor(employee.isActive)}>
                            {employee.isActive ? 'Active' : 'Inactive'}
                          </Badge>
                          {employee.approvalStatus === 'pending' && (
                            <Badge variant="outline" className="text-amber-700 border-amber-300">
                              Pending Approval
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="sm">
                              <MoreHorizontal className="w-4 h-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => handleEdit(employee)}>
                              <Edit className="w-4 h-4 mr-2" />
                              Edit Role / Status
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => openTransferDialog(employee)}>
                              <ArrowRightLeft className="w-4 h-4 mr-2" />
                              Transfer / Reassign
                            </DropdownMenuItem>
                            {employee.approvalStatus === 'pending' && (
                              <>
                                <DropdownMenuItem onClick={() => handleApproval(employee._id, 'approve')}>
                                  <CheckCircle className="w-4 h-4 mr-2 text-green-600" />
                                  Approve Account
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleApproval(employee._id, 'reject')}>
                                  <XCircle className="w-4 h-4 mr-2 text-red-600" />
                                  Reject Account
                                </DropdownMenuItem>
                              </>
                            )}
                            <DropdownMenuItem
                              onClick={() => handleDelete(employee._id)}
                              className="text-red-600"
                            >
                              <Trash2 className="w-4 h-4 mr-2" />
                              Deactivate
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>

              {pagination.totalPages > 1 && (
                <div className="flex justify-between items-center mt-6">
                  <Button
                    variant="outline"
                    disabled={pagination.page === 1}
                    onClick={() => setPagination((prev) => ({ ...prev, page: prev.page - 1 }))}
                  >
                    Previous
                  </Button>

                  <div className="text-sm text-gray-600">
                    Page {pagination.page} of {pagination.totalPages}
                  </div>

                  <Button
                    variant="outline"
                    disabled={pagination.page === pagination.totalPages}
                    onClick={() => setPagination((prev) => ({ ...prev, page: prev.page + 1 }))}
                  >
                    Next
                  </Button>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* Edit Employee Role/Status Dialog */}
      <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Employee: {editingEmployee?.fullName}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleEditSubmit} className="space-y-4">
            <div>
              <Label htmlFor="edit-role">Role</Label>
              <Select value={editForm.role} onValueChange={(value) => setEditForm({ ...editForm, role: value })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="admin">Admin</SelectItem>
                  <SelectItem value="team-leader">Team Leader</SelectItem>
                  <SelectItem value="employee">Employee</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label htmlFor="edit-status">Status</Label>
              <Select
                value={editForm.isActive.toString()}
                onValueChange={(value) => setEditForm({ ...editForm, isActive: value === 'true' })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="true">Active</SelectItem>
                  <SelectItem value="false">Inactive</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex justify-end space-x-2">
              <Button type="button" variant="outline" onClick={() => setIsEditDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" className="bg-indigo-600 hover:bg-indigo-700">
                Update Employee
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Transfer / Reassign Employee Dialog */}
      <Dialog open={isTransferDialogOpen} onOpenChange={setIsTransferDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Transfer / Reassign: {transferEmployee?.fullName}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleTransferSubmit} className="space-y-4">
            <div>
              <Label htmlFor="transfer-dept">Department *</Label>
              <select
                id="transfer-dept"
                value={transferForm.department}
                onChange={(e) => setTransferForm({ ...transferForm, department: e.target.value, team: '' })}
                className="mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm"
                required
              >
                <option value="">Select department</option>
                {departments.map((d) => (
                  <option key={d._id} value={d._id}>
                    {d.name} ({d.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <Label htmlFor="transfer-team">Team (Optional)</Label>
              <select
                id="transfer-team"
                value={transferForm.team}
                onChange={(e) => setTransferForm({ ...transferForm, team: e.target.value })}
                className="mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">No team</option>
                {teams
                  .filter((t) => !transferForm.department || (t.department?._id || t.department) === transferForm.department)
                  .map((t) => (
                    <option key={t._id} value={t._id}>
                      {t.name} ({t.code})
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <Label htmlFor="transfer-position">Position</Label>
              <Input
                id="transfer-position"
                value={transferForm.position}
                onChange={(e) => setTransferForm({ ...transferForm, position: e.target.value })}
                placeholder="Job title / position"
              />
            </div>

            <div>
              <Label htmlFor="transfer-type">Change Type</Label>
              <select
                id="transfer-type"
                value={transferForm.changeType}
                onChange={(e) => setTransferForm({ ...transferForm, changeType: e.target.value })}
                className="mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm"
              >
                <option value="department_transfer">Department Transfer</option>
                <option value="team_change">Team Change</option>
                <option value="position_change">Position Change</option>
                <option value="reorganization">Reorganization</option>
              </select>
            </div>

            <div>
              <Label htmlFor="transfer-reason">Reason</Label>
              <Input
                id="transfer-reason"
                value={transferForm.reason}
                onChange={(e) => setTransferForm({ ...transferForm, reason: e.target.value })}
                placeholder="Optional reason for assignment change"
              />
            </div>

            <div className="flex justify-end space-x-2">
              <Button type="button" variant="outline" onClick={() => setIsTransferDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" className="bg-indigo-600 hover:bg-indigo-700">
                Save Assignment
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
