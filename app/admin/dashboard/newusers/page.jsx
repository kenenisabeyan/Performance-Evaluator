'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { UserPlus, CheckCircle2, AlertCircle, ArrowLeft, ArrowRight, Upload } from 'lucide-react'
import { Card } from '@/components/ui/card'

const CATEGORY_OPTIONS = [
  { value: 'academic', label: 'Academic' },
  { value: 'administrative', label: 'Administrative' },
  { value: 'technical', label: 'Technical' },
  { value: 'management', label: 'Management' },
  { value: 'other', label: 'Other' },
]

const EMPLOYMENT_TYPE_OPTIONS = [
  { value: 'full-time', label: 'Full-Time' },
  { value: 'part-time', label: 'Part-Time' },
  { value: 'contract', label: 'Contract' },
  { value: 'visiting', label: 'Visiting' },
  { value: 'probation', label: 'Probation' },
]

const EMPLOYMENT_STATUS_OPTIONS = [
  { value: 'active', label: 'Active' },
  { value: 'probation', label: 'Probation' },
  { value: 'on_leave', label: 'On Leave' },
  { value: 'inactive', label: 'Inactive' },
]

const ROLE_OPTIONS = [
  { value: 'employee', label: 'Employee' },
  { value: 'team-leader', label: 'Team Leader' },
  { value: 'admin', label: 'Administrator' },
]

export default function AdminRegisterUserPage() {
  const [step, setStep] = useState(1)
  const [departments, setDepartments] = useState([])
  const [teams, setTeams] = useState([])
  const [supervisors, setSupervisors] = useState([])
  const [loadingRefs, setLoadingRefs] = useState(true)

  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    gender: 'male',
    dob: '',
    address: '',
    employeeId: '',
    role: 'employee',
    department: '',
    team: '',
    supervisor: '',
    position: '',
    employeeCategory: 'administrative',
    employmentType: 'full-time',
    employmentStatus: 'active',
    hireDate: new Date().toISOString().slice(0, 10),
    academicRank: '',
    specialization: '',
    experience: '1',
    password: '',
    confirmPassword: '',
    isActive: false,
  })
  const [photoFile, setPhotoFile] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [createdUser, setCreatedUser] = useState(null)

  useEffect(() => {
    async function loadReferences() {
      try {
        const [deptRes, teamRes, empRes] = await Promise.all([
          fetch('/api/admin/departments'),
          fetch('/api/admin/teams'),
          fetch('/api/admin/employees?limit=100'),
        ])
        const [deptData, teamData, empData] = await Promise.all([
          deptRes.json(),
          teamRes.json(),
          empRes.json(),
        ])
        if (deptRes.ok) setDepartments(deptData.departments || [])
        if (teamRes.ok) setTeams(teamData.teams || [])
        if (empRes.ok) setSupervisors(empData.employees || [])
      } catch {
        setError('Unable to load organizational units and teams. Please refresh.')
      } finally {
        setLoadingRefs(false)
      }
    }
    loadReferences()
  }, [])

  const updateField = (field, value) => {
    setFormData((prev) => {
      const next = { ...prev, [field]: value }
      if (field === 'department' && prev.team) {
        const selectedTeam = teams.find((t) => t._id === prev.team)
        if (selectedTeam && selectedTeam.department?._id !== value && selectedTeam.department !== value) {
          next.team = ''
        }
      }
      return next
    })
  }

  const filteredTeams = formData.department
    ? teams.filter((t) => {
        const deptId = t.department?._id || t.department
        return String(deptId) === String(formData.department)
      })
    : teams

  const validateStep = (targetStep) => {
    setError('')
    if (targetStep >= 2) {
      if (!formData.firstName.trim() || !formData.lastName.trim() || !formData.email.trim()) {
        setError('First name, last name, and email are required.')
        return false
      }
    }
    if (targetStep >= 3) {
      if (!formData.department || !formData.position.trim()) {
        setError('Organizational unit and position are required.')
        return false
      }
    }
    return true
  }

  const handleNext = () => {
    const nextStep = step + 1
    if (validateStep(nextStep)) {
      setStep(nextStep)
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setCreatedUser(null)

    if (!validateStep(3)) return
    if (!formData.password || formData.password.length < 8) {
      setError('Password must be at least 8 characters.')
      return
    }
    if (formData.password !== formData.confirmPassword) {
      setError('Password and confirmation do not match.')
      return
    }

    setSubmitting(true)
    try {
      const payload = new FormData()
      Object.entries(formData).forEach(([key, val]) => {
        if (key === 'confirmPassword') return
        if (key === 'isActive') {
          payload.append('isActive', val ? 'true' : 'false')
        } else if (val !== '' && val !== null && val !== undefined) {
          payload.append(key, String(val))
        }
      })
      if (photoFile) {
        payload.append('photo', photoFile)
      }

      const res = await fetch('/api/new-user', {
        method: 'POST',
        body: payload,
      })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || 'Failed to register employee')
      }

      setCreatedUser(data.user)
      setStep(1)
      setPhotoFile(null)
      setFormData((prev) => ({
        ...prev,
        firstName: '',
        lastName: '',
        email: '',
        phone: '',
        dob: '',
        address: '',
        employeeId: '',
        position: '',
        academicRank: '',
        specialization: '',
        password: '',
        confirmPassword: '',
        team: '',
        supervisor: '',
        isActive: false,
      }))
    } catch (err) {
      setError(err.message || 'Failed to register employee')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Onboard New Employee</h1>
          <p className="text-sm text-gray-500 mt-1">
            Create an employee profile, assign organizational placement, and optionally activate portal login.
          </p>
        </div>
        <Link
          href="/admin/employee_list"
          className="inline-flex items-center gap-2 text-sm font-semibold text-[#3b41c5] hover:underline"
        >
          <ArrowLeft className="w-4 h-4" /> Employee Directory
        </Link>
      </div>

      {/* Stepper */}
      <div className="grid grid-cols-3 gap-3">
        {[
          { num: 1, title: 'Personal & Contact' },
          { num: 2, title: 'Org Placement & HR' },
          { num: 3, title: 'Account, Photo & Submit' },
        ].map((item) => (
          <button
            key={item.num}
            type="button"
            onClick={() => {
              if (item.num < step || validateStep(item.num)) setStep(item.num)
            }}
            className={`p-3 rounded-xl border text-left transition-colors ${
              step === item.num
                ? 'bg-[#3b41c5] text-white border-[#3b41c5]'
                : step > item.num
                ? 'bg-indigo-50 text-[#3b41c5] border-indigo-200'
                : 'bg-white text-gray-600 border-gray-200'
            }`}
          >
            <div className="text-xs font-bold uppercase opacity-80">Step {item.num}</div>
            <div className="text-sm font-semibold">{item.title}</div>
          </button>
        ))}
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {createdUser && (
        <div className="p-4 rounded-xl bg-green-50 border border-green-200 text-green-800 text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-green-600 shrink-0" />
            <span>
              Created employee <strong>{createdUser.firstName} {createdUser.lastName}</strong> ({createdUser.employeeId}) —
              Account Active: <strong>{createdUser.isActive ? 'Yes' : 'No (Pending Activation)'}</strong>.
            </span>
          </div>
          <Link
            href={`/admin/employees/${createdUser._id}`}
            className="px-3 py-1.5 rounded-lg bg-green-700 text-white text-xs font-semibold hover:bg-green-800 whitespace-nowrap"
          >
            Open HR Profile
          </Link>
        </div>
      )}

      <Card className="p-6 bg-white border border-gray-200 rounded-2xl shadow-sm">
        <form onSubmit={handleSubmit} className="space-y-6">
          {step === 1 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1" htmlFor="firstName">
                  First Name *
                </label>
                <input
                  id="firstName"
                  type="text"
                  required
                  value={formData.firstName}
                  onChange={(e) => updateField('firstName', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1" htmlFor="lastName">
                  Last Name *
                </label>
                <input
                  id="lastName"
                  type="text"
                  required
                  value={formData.lastName}
                  onChange={(e) => updateField('lastName', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1" htmlFor="email">
                  University Email *
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  value={formData.email}
                  onChange={(e) => updateField('email', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1" htmlFor="phone">
                  Phone Number
                </label>
                <input
                  id="phone"
                  type="tel"
                  value={formData.phone}
                  onChange={(e) => updateField('phone', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1" htmlFor="gender">
                  Gender
                </label>
                <select
                  id="gender"
                  value={formData.gender}
                  onChange={(e) => updateField('gender', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
                >
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1" htmlFor="dob">
                  Date of Birth
                </label>
                <input
                  id="dob"
                  type="date"
                  value={formData.dob}
                  onChange={(e) => updateField('dob', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-gray-700 mb-1" htmlFor="address">
                  Address
                </label>
                <input
                  id="address"
                  type="text"
                  value={formData.address}
                  onChange={(e) => updateField('address', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1" htmlFor="employeeId">
                  Employee ID (auto-generated if blank)
                </label>
                <input
                  id="employeeId"
                  type="text"
                  placeholder="e.g. EMP-2026-001"
                  value={formData.employeeId}
                  onChange={(e) => updateField('employeeId', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1" htmlFor="role">
                  System Role *
                </label>
                <select
                  id="role"
                  value={formData.role}
                  onChange={(e) => updateField('role', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
                >
                  {ROLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1" htmlFor="department">
                  Organizational Unit *
                </label>
                <select
                  id="department"
                  required
                  disabled={loadingRefs}
                  value={formData.department}
                  onChange={(e) => updateField('department', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
                >
                  <option value="">-- Select Organizational Unit --</option>
                  {departments.map((d) => (
                    <option key={d._id} value={d._id}>
                      {d.name} ({d.code || d.unitType || 'unit'})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1" htmlFor="team">
                  Team (Optional)
                </label>
                <select
                  id="team"
                  disabled={loadingRefs}
                  value={formData.team}
                  onChange={(e) => updateField('team', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
                >
                  <option value="">-- No Team Assigned --</option>
                  {filteredTeams.map((t) => (
                    <option key={t._id} value={t._id}>{t.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1" htmlFor="position">
                  Position / Job Title *
                </label>
                <input
                  id="position"
                  type="text"
                  required
                  placeholder="e.g. Assistant Lecturer"
                  value={formData.position}
                  onChange={(e) => updateField('position', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1" htmlFor="supervisor">
                  Reporting Supervisor
                </label>
                <select
                  id="supervisor"
                  disabled={loadingRefs}
                  value={formData.supervisor}
                  onChange={(e) => updateField('supervisor', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
                >
                  <option value="">-- None Selected --</option>
                  {supervisors.map((sup) => (
                    <option key={sup._id} value={sup._id}>
                      {sup.fullName || `${sup.firstName} ${sup.lastName}`} ({sup.role})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1" htmlFor="employeeCategory">
                  Employee Category
                </label>
                <select
                  id="employeeCategory"
                  value={formData.employeeCategory}
                  onChange={(e) => updateField('employeeCategory', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
                >
                  {CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1" htmlFor="employmentType">
                  Employment Type
                </label>
                <select
                  id="employmentType"
                  value={formData.employmentType}
                  onChange={(e) => updateField('employmentType', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
                >
                  {EMPLOYMENT_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1" htmlFor="employmentStatus">
                  Employment Status
                </label>
                <select
                  id="employmentStatus"
                  value={formData.employmentStatus}
                  onChange={(e) => updateField('employmentStatus', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
                >
                  {EMPLOYMENT_STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1" htmlFor="hireDate">
                  Hire Date
                </label>
                <input
                  id="hireDate"
                  type="date"
                  value={formData.hireDate}
                  onChange={(e) => updateField('hireDate', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1" htmlFor="academicRank">
                  Academic Rank (if applicable)
                </label>
                <input
                  id="academicRank"
                  type="text"
                  placeholder="e.g. Lecturer, Associate Professor"
                  value={formData.academicRank}
                  onChange={(e) => updateField('academicRank', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1" htmlFor="specialization">
                  Specialization / Expertise
                </label>
                <input
                  id="specialization"
                  type="text"
                  value={formData.specialization}
                  onChange={(e) => updateField('specialization', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1" htmlFor="experience">
                  Experience Summary
                </label>
                <input
                  id="experience"
                  type="text"
                  value={formData.experience}
                  onChange={(e) => updateField('experience', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1" htmlFor="password">
                    Initial Password (min 8 chars) *
                  </label>
                  <input
                    id="password"
                    type="password"
                    required
                    minLength={8}
                    value={formData.password}
                    onChange={(e) => updateField('password', e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1" htmlFor="confirmPassword">
                    Confirm Password *
                  </label>
                  <input
                    id="confirmPassword"
                    type="password"
                    required
                    minLength={8}
                    value={formData.confirmPassword}
                    onChange={(e) => updateField('confirmPassword', e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1" htmlFor="photo">
                  Profile Photo (optional, JPG/PNG/WebP up to 2MB)
                </label>
                <div className="flex items-center gap-3 p-3 border border-dashed border-gray-300 rounded-xl bg-gray-50">
                  <Upload className="w-5 h-5 text-gray-500" />
                  <input
                    id="photo"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => setPhotoFile(e.target.files?.[0] || null)}
                    className="text-sm text-gray-600"
                  />
                </div>
              </div>

              <label className="flex items-start gap-3 p-4 rounded-xl border border-indigo-100 bg-indigo-50/60 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.isActive}
                  onChange={(e) => updateField('isActive', e.target.checked)}
                  className="mt-0.5 rounded border-gray-300 text-[#3b41c5]"
                />
                <span className="text-sm text-gray-800">
                  <strong className="block">Activate user account immediately</strong>
                  <span className="text-xs text-gray-600">
                    When unchecked, the employee record is created as inactive (`pending` approval) until explicitly activated by an administrator.
                  </span>
                </span>
              </label>
            </div>
          )}

          <div className="flex items-center justify-between pt-4 border-t border-gray-100">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep(step - 1)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-gray-300 text-sm font-semibold text-gray-700 hover:bg-gray-50"
              >
                <ArrowLeft className="w-4 h-4" /> Previous
              </button>
            ) : (
              <div />
            )}

            {step < 3 ? (
              <button
                type="button"
                onClick={handleNext}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#3b41c5] text-white text-sm font-semibold hover:bg-[#2f34a2]"
              >
                Next <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#3b41c5] text-white text-sm font-semibold hover:bg-[#2f34a2] disabled:opacity-60"
              >
                <UserPlus className="w-4 h-4" />
                {submitting ? 'Creating Employee...' : 'Register Employee'}
              </button>
            )}
          </div>
        </form>
      </Card>
    </div>
  )
}
