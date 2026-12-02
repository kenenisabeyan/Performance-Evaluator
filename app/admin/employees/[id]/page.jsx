'use client'

import React, { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import {
  ArrowLeft,
  Save,
  CheckCircle2,
  XCircle,
  AlertCircle,
  ArrowRightLeft,
  History,
  ShieldCheck,
  Plus,
  Trash2,
} from 'lucide-react'
import { Card } from '@/components/ui/card'

export default function AdminEmployeeDetailPage() {
  const { id } = useParams()

  const [employee, setEmployee] = useState(null)
  const [assignments, setAssignments] = useState([])
  const [auditLogs, setAuditLogs] = useState([])
  const [departments, setDepartments] = useState([])
  const [teams, setTeams] = useState([])
  const [allEmployees, setAllEmployees] = useState([])

  const [loading, setLoading] = useState(true)
  const [savingProfile, setSavingProfile] = useState(false)
  const [savingAssignment, setSavingAssignment] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [profileForm, setProfileForm] = useState({
    firstName: '',
    lastName: '',
    phone: '',
    address: '',
    role: 'employee',
    isActive: true,
    employeeCategory: 'other',
    employmentType: 'full_time',
    employmentStatus: 'active',
    hireDate: '',
    endDate: '',
    academicRank: '',
    specialization: '',
    position: '',
    experience: '',
    experienceYears: 0,
    skillsText: '',
    qualifications: [],
    certifications: [],
    emergencyContact: { name: '', relation: '', contact: '', occupation: '' },
    administrativeMetadata: { gender: '', dateOfBirth: '', country: '', region: '', level: '' },
  })

  const [assignmentForm, setAssignmentForm] = useState({
    department: '',
    team: '',
    supervisor: '',
    position: '',
    employeeCategory: '',
    employmentType: '',
    changeType: 'transfer',
    effectiveDate: new Date().toISOString().slice(0, 10),
    reason: '',
  })

  const loadData = useCallback(async () => {
    if (!id) return
    setLoading(true)
    setError('')
    try {
      const [empRes, deptRes, teamRes, listRes] = await Promise.all([
        fetch(`/api/admin/employees/${id}`),
        fetch('/api/admin/departments?includeInactive=true'),
        fetch('/api/admin/teams?includeInactive=true'),
        fetch('/api/admin/employees?limit=100'),
      ])
      const [empData, deptData, teamData, listData] = await Promise.all([
        empRes.json(),
        deptRes.json(),
        teamRes.json(),
        listRes.json(),
      ])

      if (!empRes.ok) throw new Error(empData.error || 'Failed to load employee')

      const emp = empData.employee
      setEmployee(emp)
      setAssignments(empData.assignments || [])
      setAuditLogs(empData.auditLogs || [])
      if (deptRes.ok) setDepartments(deptData.departments || [])
      if (teamRes.ok) setTeams(teamData.teams || [])
      if (listRes.ok) setAllEmployees(listData.employees || [])

      setProfileForm({
        firstName: emp.firstName || '',
        lastName: emp.lastName || '',
        phone: emp.phone || '',
        address: emp.address || '',
        role: emp.role || 'employee',
        isActive: Boolean(emp.isActive),
        employeeCategory: emp.employeeCategory || 'other',
        employmentType: emp.employmentType || 'full_time',
        employmentStatus: emp.employmentStatus || 'active',
        hireDate: emp.hireDate ? String(emp.hireDate).slice(0, 10) : '',
        endDate: emp.endDate ? String(emp.endDate).slice(0, 10) : '',
        academicRank: emp.academicRank || '',
        specialization: emp.specialization || '',
        position: emp.position || '',
        experience: emp.experience || '',
        experienceYears: emp.experienceYears ?? 0,
        skillsText: Array.isArray(emp.skills) ? emp.skills.join(', ') : '',
        qualifications: Array.isArray(emp.qualifications) ? emp.qualifications : [],
        certifications: Array.isArray(emp.certifications) ? emp.certifications : [],
        emergencyContact: {
          name: emp.emergencyContact?.name || '',
          relation: emp.emergencyContact?.relation || '',
          contact: emp.emergencyContact?.contact || '',
          occupation: emp.emergencyContact?.occupation || '',
        },
        administrativeMetadata: {
          gender: emp.administrativeMetadata?.gender || '',
          dateOfBirth: emp.administrativeMetadata?.dateOfBirth
            ? String(emp.administrativeMetadata.dateOfBirth).slice(0, 10)
            : '',
          country: emp.administrativeMetadata?.country || '',
          region: emp.administrativeMetadata?.region || '',
          level: emp.administrativeMetadata?.level || '',
        },
      })

      setAssignmentForm({
        department: emp.department?._id || emp.department || '',
        team: emp.team?._id || emp.team || '',
        supervisor: emp.supervisor?._id || emp.supervisor || '',
        position: emp.position || '',
        employeeCategory: emp.employeeCategory || 'other',
        employmentType: emp.employmentType || 'full_time',
        changeType: 'department_transfer',
        effectiveDate: new Date().toISOString().slice(0, 10),
        reason: '',
      })
    } catch (err) {
      setError(err.message || 'Failed to load employee details')
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    loadData()
  }, [loadData])

  const handleSaveProfile = async (e) => {
    e.preventDefault()
    setSavingProfile(true)
    setError('')
    setNotice('')
    try {
      const payload = {
        ...profileForm,
        experienceYears: Number(profileForm.experienceYears) || 0,
        skills: profileForm.skillsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        hireDate: profileForm.hireDate || undefined,
        endDate: profileForm.endDate || null,
      }
      delete payload.skillsText

      const res = await fetch(`/api/admin/employees/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to update HR profile')
      setNotice('HR profile and lifecycle status saved successfully.')
      await loadData()
    } catch (err) {
      setError(err.message || 'Failed to update HR profile')
    } finally {
      setSavingProfile(false)
    }
  }

  const handleApproval = async (decision) => {
    setError('')
    setNotice('')
    try {
      const res = await fetch(`/api/admin/users/${id}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision,
          reason: `Admin ${decision} from HR detail view`,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Approval update failed')
      setNotice(data.message || `Account ${decision}d.`)
      await loadData()
    } catch (err) {
      setError(err.message || 'Approval update failed')
    }
  }

  const handleAssignmentSubmit = async (e) => {
    e.preventDefault()
    setSavingAssignment(true)
    setError('')
    setNotice('')
    try {
      const payload = {
        department: assignmentForm.department || undefined,
        team: assignmentForm.team || null,
        supervisor: assignmentForm.supervisor || null,
        position: assignmentForm.position || undefined,
        employeeCategory: assignmentForm.employeeCategory || undefined,
        employmentType: assignmentForm.employmentType || undefined,
        changeType: assignmentForm.changeType,
        effectiveDate: assignmentForm.effectiveDate,
        reason: assignmentForm.reason || 'Administrative reassignment',
      }
      const res = await fetch(`/api/admin/employees/${id}/assignments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Assignment update failed')
      setNotice('Organizational reassignment recorded cleanly.')
      await loadData()
    } catch (err) {
      setError(err.message || 'Assignment update failed')
    } finally {
      setSavingAssignment(false)
    }
  }

  const addQualification = () => {
    setProfileForm((p) => ({
      ...p,
      qualifications: [...p.qualifications, { degree: '', institution: '', field: '', graduationYear: '' }],
    }))
  }

  const removeQualification = (idx) => {
    setProfileForm((p) => ({
      ...p,
      qualifications: p.qualifications.filter((_, i) => i !== idx),
    }))
  }

  const updateQualification = (idx, key, val) => {
    setProfileForm((p) => ({
      ...p,
      qualifications: p.qualifications.map((item, i) => (i === idx ? { ...item, [key]: val } : item)),
    }))
  }

  const addCertification = () => {
    setProfileForm((p) => ({
      ...p,
      certifications: [...p.certifications, { name: '', issuer: '', issuedDate: '', expiryDate: '' }],
    }))
  }

  const removeCertification = (idx) => {
    setProfileForm((p) => ({
      ...p,
      certifications: p.certifications.filter((_, i) => i !== idx),
    }))
  }

  const updateCertification = (idx, key, val) => {
    setProfileForm((p) => ({
      ...p,
      certifications: p.certifications.map((item, i) => (i === idx ? { ...item, [key]: val } : item)),
    }))
  }

  if (loading) {
    return (
      <div className="p-12 flex justify-center">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[#3b41c5]" />
      </div>
    )
  }

  if (!employee) {
    return (
      <div className="max-w-3xl mx-auto space-y-4">
        <Link href="/admin/employee_list" className="inline-flex items-center gap-2 text-sm font-semibold text-[#3b41c5]">
          <ArrowLeft className="w-4 h-4" /> Back to Directory
        </Link>
        <Card className="p-8 bg-white rounded-2xl text-center text-red-700">
          {error || 'Employee not found.'}
        </Card>
      </div>
    )
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <img
            src={employee.profileImage || '/image/astuLogo.png'}
            alt={`${employee.firstName} ${employee.lastName}`}
            className="w-16 h-16 rounded-2xl object-cover border border-gray-200 bg-white"
          />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold text-gray-900">
                {employee.fullName || `${employee.firstName} ${employee.lastName}`}
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-mono bg-gray-100 text-gray-700">
                {employee.employeeId}
              </span>
            </div>
            <p className="text-sm text-gray-500 mt-0.5">
              {employee.position || 'Staff'} • {employee.department?.name || 'No Unit'}
              {employee.team?.name ? ` • ${employee.team.name}` : ''}
            </p>
          </div>
        </div>
        <Link
          href="/admin/employee_list"
          className="inline-flex items-center gap-2 text-sm font-semibold text-[#3b41c5] hover:underline"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Directory
        </Link>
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

      {/* Account Approval & Status Banner */}
      <Card className="p-4 bg-white border border-gray-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <ShieldCheck className="w-5 h-5 text-[#3b41c5]" />
          <span>
            Approval State: <strong className="capitalize">{employee.approvalStatus || 'approved'}</strong>
          </span>
          <span>•</span>
          <span>
            Portal Login: <strong>{employee.isActive ? 'Enabled' : 'Disabled'}</strong>
          </span>
          <span>•</span>
          <span>
            Employment Lifecycle: <strong className="capitalize">{employee.employmentStatus || 'active'}</strong>
          </span>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => handleApproval('approve')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-green-600 text-white text-xs font-semibold hover:bg-green-700"
          >
            <CheckCircle2 className="w-4 h-4" /> Approve & Activate
          </button>
          <button
            type="button"
            onClick={() => handleApproval('reject')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700"
          >
            <XCircle className="w-4 h-4" /> Reject / Deactivate
          </button>
        </div>
      </Card>

      {/* Main HR & Lifecycle Form */}
      <Card className="p-6 bg-white border border-gray-200 rounded-2xl">
        <h2 className="text-lg font-bold text-gray-900 mb-4">HR Profile, Qualifications & Lifecycle</h2>
        <form onSubmit={handleSaveProfile} className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">First Name</label>
              <input
                type="text"
                required
                value={profileForm.firstName}
                onChange={(e) => setProfileForm((p) => ({ ...p, firstName: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Last Name</label>
              <input
                type="text"
                required
                value={profileForm.lastName}
                onChange={(e) => setProfileForm((p) => ({ ...p, lastName: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Email (Read-Only)</label>
              <input
                type="email"
                readOnly
                disabled
                value={employee.email || ''}
                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-gray-100 text-gray-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Phone</label>
              <input
                type="text"
                value={profileForm.phone}
                onChange={(e) => setProfileForm((p) => ({ ...p, phone: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Address</label>
              <input
                type="text"
                value={profileForm.address}
                onChange={(e) => setProfileForm((p) => ({ ...p, address: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Gender</label>
              <select
                value={profileForm.administrativeMetadata.gender}
                onChange={(e) =>
                  setProfileForm((p) => ({
                    ...p,
                    administrativeMetadata: { ...p.administrativeMetadata, gender: e.target.value },
                  }))
                }
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
              >
                <option value="">Unspecified</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="other">Other</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">System Role</label>
              <select
                value={profileForm.role}
                onChange={(e) => setProfileForm((p) => ({ ...p, role: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
              >
                <option value="employee">Employee</option>
                <option value="team-leader">Team Leader</option>
                <option value="admin">Admin</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Employee Category</label>
              <select
                value={profileForm.employeeCategory}
                onChange={(e) => setProfileForm((p) => ({ ...p, employeeCategory: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
              >
                <option value="academic">Academic</option>
                <option value="administrative">Administrative</option>
                <option value="technical">Technical</option>
                <option value="management">Management</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Employment Type</label>
              <select
                value={profileForm.employmentType}
                onChange={(e) => setProfileForm((p) => ({ ...p, employmentType: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
              >
                <option value="full_time">Full-Time</option>
                <option value="part_time">Part-Time</option>
                <option value="contract">Contract</option>
                <option value="temporary">Temporary</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Employment Lifecycle Status</label>
              <select
                value={profileForm.employmentStatus}
                onChange={(e) => setProfileForm((p) => ({ ...p, employmentStatus: e.target.value }))}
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
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Hire Date</label>
              <input
                type="date"
                value={profileForm.hireDate}
                onChange={(e) => setProfileForm((p) => ({ ...p, hireDate: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">End / Separation Date</label>
              <input
                type="date"
                value={profileForm.endDate}
                onChange={(e) => setProfileForm((p) => ({ ...p, endDate: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Position</label>
              <input
                type="text"
                value={profileForm.position}
                onChange={(e) => setProfileForm((p) => ({ ...p, position: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Academic Rank</label>
              <input
                type="text"
                value={profileForm.academicRank}
                onChange={(e) => setProfileForm((p) => ({ ...p, academicRank: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Specialization</label>
              <input
                type="text"
                value={profileForm.specialization}
                onChange={(e) => setProfileForm((p) => ({ ...p, specialization: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Experience Years</label>
              <input
                type="number"
                min={0}
                value={profileForm.experienceYears}
                onChange={(e) => setProfileForm((p) => ({ ...p, experienceYears: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-gray-700 mb-1">Skills (comma separated)</label>
              <input
                type="text"
                value={profileForm.skillsText}
                onChange={(e) => setProfileForm((p) => ({ ...p, skillsText: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm font-medium text-gray-800">
            <input
              type="checkbox"
              checked={profileForm.isActive}
              onChange={(e) => setProfileForm((p) => ({ ...p, isActive: e.target.checked }))}
            />
            Portal Login Account Active (automatically disabled if lifecycle status is terminated, retired, suspended, or inactive)
          </label>

          {/* Emergency Contact & Admin Metadata */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2 border-t border-gray-100">
            <div className="space-y-3">
              <h3 className="text-sm font-bold text-gray-800">Emergency Contact</h3>
              <input
                type="text"
                placeholder="Contact Name"
                value={profileForm.emergencyContact.name}
                onChange={(e) =>
                  setProfileForm((p) => ({
                    ...p,
                    emergencyContact: { ...p.emergencyContact, name: e.target.value },
                  }))
                }
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  placeholder="Relation"
                  value={profileForm.emergencyContact.relation}
                  onChange={(e) =>
                    setProfileForm((p) => ({
                      ...p,
                      emergencyContact: { ...p.emergencyContact, relation: e.target.value },
                    }))
                  }
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
                <input
                  type="text"
                  placeholder="Contact Phone"
                  value={profileForm.emergencyContact.contact}
                  onChange={(e) =>
                    setProfileForm((p) => ({
                      ...p,
                      emergencyContact: { ...p.emergencyContact, contact: e.target.value },
                    }))
                  }
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
                <input
                  type="text"
                  placeholder="Occupation"
                  value={profileForm.emergencyContact.occupation}
                  onChange={(e) =>
                    setProfileForm((p) => ({
                      ...p,
                      emergencyContact: { ...p.emergencyContact, occupation: e.target.value },
                    }))
                  }
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
              </div>
            </div>

            <div className="space-y-3">
              <h3 className="text-sm font-bold text-gray-800">Administrative Metadata (HR Records)</h3>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  aria-label="Date of birth"
                  value={profileForm.administrativeMetadata.dateOfBirth}
                  onChange={(e) =>
                    setProfileForm((p) => ({
                      ...p,
                      administrativeMetadata: { ...p.administrativeMetadata, dateOfBirth: e.target.value },
                    }))
                  }
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
                <input
                  type="text"
                  placeholder="Qualification Level"
                  value={profileForm.administrativeMetadata.level}
                  onChange={(e) =>
                    setProfileForm((p) => ({
                      ...p,
                      administrativeMetadata: { ...p.administrativeMetadata, level: e.target.value },
                    }))
                  }
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Country"
                  value={profileForm.administrativeMetadata.country}
                  onChange={(e) =>
                    setProfileForm((p) => ({
                      ...p,
                      administrativeMetadata: { ...p.administrativeMetadata, country: e.target.value },
                    }))
                  }
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
                <input
                  type="text"
                  placeholder="Region"
                  value={profileForm.administrativeMetadata.region}
                  onChange={(e) =>
                    setProfileForm((p) => ({
                      ...p,
                      administrativeMetadata: { ...p.administrativeMetadata, region: e.target.value },
                    }))
                  }
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
              </div>
            </div>
          </div>

          {/* Qualifications */}
          <div className="space-y-2 pt-2 border-t border-gray-100">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-gray-800">Qualifications</h3>
              <button
                type="button"
                onClick={addQualification}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#3b41c5]"
              >
                <Plus className="w-3.5 h-3.5" /> Add Qualification
              </button>
            </div>
            {profileForm.qualifications.map((q, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-center">
                <input
                  type="text"
                  placeholder="Degree"
                  value={q.degree || ''}
                  onChange={(e) => updateQualification(idx, 'degree', e.target.value)}
                  className="px-3 py-1.5 border border-gray-300 rounded-lg text-sm"
                />
                <input
                  type="text"
                  placeholder="Institution"
                  value={q.institution || ''}
                  onChange={(e) => updateQualification(idx, 'institution', e.target.value)}
                  className="px-3 py-1.5 border border-gray-300 rounded-lg text-sm"
                />
                <input
                  type="text"
                  placeholder="Field of Study"
                  value={q.field || ''}
                  onChange={(e) => updateQualification(idx, 'field', e.target.value)}
                  className="px-3 py-1.5 border border-gray-300 rounded-lg text-sm"
                />
                <div className="flex gap-2">
                  <input
                    type="number"
                    placeholder="Graduation Year"
                    value={q.graduationYear || ''}
                    onChange={(e) => updateQualification(idx, 'graduationYear', e.target.value)}
                    className="w-full px-3 py-1.5 border border-gray-300 rounded-lg text-sm"
                  />
                  <button type="button" onClick={() => removeQualification(idx)} className="p-1.5 text-red-600">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Certifications */}
          <div className="space-y-2 pt-2 border-t border-gray-100">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-gray-800">Certifications</h3>
              <button
                type="button"
                onClick={addCertification}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#3b41c5]"
              >
                <Plus className="w-3.5 h-3.5" /> Add Certification
              </button>
            </div>
            {profileForm.certifications.map((c, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center">
                <input
                  type="text"
                  placeholder="Certification Name"
                  value={c.name || ''}
                  onChange={(e) => updateCertification(idx, 'name', e.target.value)}
                  className="px-3 py-1.5 border border-gray-300 rounded-lg text-sm"
                />
                <input
                  type="text"
                  placeholder="Issuer"
                  value={c.issuer || ''}
                  onChange={(e) => updateCertification(idx, 'issuer', e.target.value)}
                  className="px-3 py-1.5 border border-gray-300 rounded-lg text-sm"
                />
                <div className="flex gap-2">
                  <input
                    type="date"
                    placeholder="Issued Date"
                    value={c.issuedDate ? String(c.issuedDate).slice(0, 10) : ''}
                    onChange={(e) => updateCertification(idx, 'issuedDate', e.target.value)}
                    className="w-full px-3 py-1.5 border border-gray-300 rounded-lg text-sm"
                  />
                  <button type="button" onClick={() => removeCertification(idx)} className="p-1.5 text-red-600">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={savingProfile}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#3b41c5] text-white text-sm font-semibold hover:bg-[#2f34a2] disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              {savingProfile ? 'Saving HR Profile...' : 'Save HR Profile'}
            </button>
          </div>
        </form>
      </Card>

      {/* Organizational Reassignment Form */}
      <Card className="p-6 bg-white border border-gray-200 rounded-2xl">
        <h2 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
          <ArrowRightLeft className="w-5 h-5 text-[#3b41c5]" /> Organizational Reassignment / Promotion / Transfer
        </h2>
        <form onSubmit={handleAssignmentSubmit} className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Organizational Unit</label>
            <select
              value={assignmentForm.department}
              onChange={(e) => setAssignmentForm((p) => ({ ...p, department: e.target.value, team: '' }))}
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
              value={assignmentForm.team}
              onChange={(e) => setAssignmentForm((p) => ({ ...p, team: e.target.value }))}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
            >
              <option value="">-- None --</option>
              {teams
                .filter((t) => !assignmentForm.department || String(t.department?._id || t.department) === String(assignmentForm.department))
                .map((t) => (
                  <option key={t._id} value={t._id}>{t.name}</option>
                ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Supervisor</label>
            <select
              value={assignmentForm.supervisor}
              onChange={(e) => setAssignmentForm((p) => ({ ...p, supervisor: e.target.value }))}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
            >
              <option value="">-- None --</option>
              {allEmployees
                .filter((other) => other._id !== id)
                .map((sup) => (
                  <option key={sup._id} value={sup._id}>
                    {sup.fullName || `${sup.firstName} ${sup.lastName}`} ({sup.role})
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">New Position</label>
            <input
              type="text"
              value={assignmentForm.position}
              onChange={(e) => setAssignmentForm((p) => ({ ...p, position: e.target.value }))}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Change Type</label>
            <select
              value={assignmentForm.changeType}
              onChange={(e) => setAssignmentForm((p) => ({ ...p, changeType: e.target.value }))}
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
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Effective Date</label>
            <input
              type="date"
              value={assignmentForm.effectiveDate}
              onChange={(e) => setAssignmentForm((p) => ({ ...p, effectiveDate: e.target.value }))}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-gray-700 mb-1">Reason *</label>
            <input
              type="text"
              required
              placeholder="Explain transfer, promotion, or team reassignment"
              value={assignmentForm.reason}
              onChange={(e) => setAssignmentForm((p) => ({ ...p, reason: e.target.value }))}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
            />
          </div>
          <div className="flex items-end justify-end">
            <button
              type="submit"
              disabled={savingAssignment}
              className="px-5 py-2 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-black disabled:opacity-60"
            >
              {savingAssignment ? 'Recording...' : 'Record Reassignment'}
            </button>
          </div>
        </form>
      </Card>

      {/* Assignment History & Audit Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-6 bg-white border border-gray-200 rounded-2xl space-y-4">
          <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
            <History className="w-5 h-5 text-[#3b41c5]" /> Employment Assignment History
          </h2>
          {assignments.length === 0 ? (
            <p className="text-sm text-gray-500">No recorded assignment history yet.</p>
          ) : (
            <div className="space-y-3">
              {assignments.map((a) => (
                <div key={a._id} className="p-3 rounded-xl border border-gray-200 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold capitalize text-gray-900">{a.changeType.replace('_', ' ')}</span>
                    <span
                      className={`px-2 py-0.5 text-xs rounded-full font-semibold ${
                        a.isCurrent ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-600'
                      }`}
                    >
                      {a.isCurrent ? 'Current' : 'Historical'}
                    </span>
                  </div>
                  <div className="text-gray-700 mt-1">
                    {a.department?.name || 'No Unit'} {a.team?.name ? `• ${a.team.name}` : ''} • {a.position || '—'}
                  </div>
                  <div className="text-xs text-gray-500 mt-1">
                    Effective: {a.effectiveDate ? new Date(a.effectiveDate).toLocaleDateString() : '—'}
                    {a.reason ? ` — ${a.reason}` : ''}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-6 bg-white border border-gray-200 rounded-2xl space-y-4">
          <h2 className="text-lg font-bold text-gray-900">Employee Audit Trail</h2>
          {auditLogs.length === 0 ? (
            <p className="text-sm text-gray-500">No audit entries recorded for this employee yet.</p>
          ) : (
            <div className="space-y-3 max-h-96 overflow-y-auto">
              {auditLogs.map((log) => (
                <div key={log._id} className="p-3 rounded-xl border border-gray-200 text-xs">
                  <div className="flex items-center justify-between font-semibold text-gray-900">
                    <span>{log.action}</span>
                    <span className="text-gray-500">{new Date(log.createdAt).toLocaleString()}</span>
                  </div>
                  <div className="text-gray-600 mt-1">
                    Actor: {log.actor?.fullName || `${log.actor?.firstName || ''} ${log.actor?.lastName || ''}`.trim() || 'System'}
                    {log.actorRole ? ` (${log.actorRole})` : ''}
                  </div>
                  {log.summary && <div className="text-gray-700 mt-1">{log.summary}</div>}
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
