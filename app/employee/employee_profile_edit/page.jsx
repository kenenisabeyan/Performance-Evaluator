'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { signOut } from 'next-auth/react'
import {
  Save,
  KeyRound,
  AlertCircle,
  CheckCircle2,
  ArrowLeft,
  Upload,
  Plus,
  Trash2,
} from 'lucide-react'
import { Card } from '@/components/ui/card'

export default function EmployeeProfileEditPage() {
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [changingPassword, setChangingPassword] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [passwordNotice, setPasswordNotice] = useState('')

  const [formState, setFormState] = useState({
    firstName: '',
    lastName: '',
    phone: '',
    address: '',
    gender: 'male',
    dob: '',
    academicRank: '',
    specialization: '',
    experience: '',
    skillsText: '',
    qualifications: [],
    certifications: [],
    emergencyContact: { name: '', relation: '', contact: '', occupation: '' },
  })
  const [photoFile, setPhotoFile] = useState(null)
  const [removePhoto, setRemovePhoto] = useState(false)

  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  })

  useEffect(() => {
    async function loadProfile() {
      setLoading(true)
      setError('')
      try {
        const res = await fetch('/api/employee/profile')
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Failed to load profile')
        const user = data.user
        setProfile(user)
        setFormState({
          firstName: user.firstName || '',
          lastName: user.lastName || '',
          phone: user.phone || '',
          address: user.address || '',
          gender: user.gender || 'male',
          dob: user.dob ? String(user.dob).slice(0, 10) : '',
          academicRank: user.academicRank || '',
          specialization: user.specialization || '',
          experience: user.experience || '',
          skillsText: Array.isArray(user.skills) ? user.skills.join(', ') : '',
          qualifications: Array.isArray(user.qualifications) ? user.qualifications : [],
          certifications: Array.isArray(user.certifications) ? user.certifications : [],
          emergencyContact: {
            name: user.emergencyContact?.name || '',
            relation: user.emergencyContact?.relation || '',
            contact: user.emergencyContact?.contact || '',
            occupation: user.emergencyContact?.occupation || '',
          },
        })
      } catch (err) {
        setError(err.message || 'Failed to load profile')
      } finally {
        setLoading(false)
      }
    }
    loadProfile()
  }, [])

  const handleSaveProfile = async (e) => {
    e.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const skills = formState.skillsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)

      const payload = new FormData()
      payload.append('firstName', formState.firstName.trim())
      payload.append('lastName', formState.lastName.trim())
      payload.append('phone', formState.phone.trim())
      payload.append('address', formState.address.trim())
      payload.append('gender', formState.gender)
      if (formState.dob) payload.append('dob', formState.dob)
      payload.append('academicRank', formState.academicRank.trim())
      payload.append('specialization', formState.specialization.trim())
      payload.append('experience', formState.experience.trim())
      payload.append('skills', JSON.stringify(skills))
      payload.append('qualifications', JSON.stringify(formState.qualifications))
      payload.append('certifications', JSON.stringify(formState.certifications))
      payload.append('emergencyContact', JSON.stringify(formState.emergencyContact))
      if (photoFile) {
        payload.append('photo', photoFile)
      } else if (removePhoto) {
        payload.append('removePhoto', 'true')
      }
      payload.append('expectedProfileImage', profile?.profileImage || '/image/astuLogo.png')

      const res = await fetch('/api/employee/profile', {
        method: 'PUT',
        body: payload,
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to update profile')
      setProfile(data.user)
      setPhotoFile(null)
      setRemovePhoto(false)
      setNotice('Profile saved successfully.')
    } catch (err) {
      setError(err.message || 'Failed to update profile')
    } finally {
      setSaving(false)
    }
  }

  const handlePasswordChange = async (e) => {
    e.preventDefault()
    setPasswordError('')
    setPasswordNotice('')

    if (passwordForm.newPassword.length < 8) {
      setPasswordError('New password must be at least 8 characters.')
      return
    }
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setPasswordError('New password and confirmation do not match.')
      return
    }

    setChangingPassword(true)
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: passwordForm.currentPassword,
          newPassword: passwordForm.newPassword,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to change password')
      setPasswordNotice('Password updated cleanly. Active sessions revoked; redirecting to sign in...')
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' })
      setTimeout(() => {
        signOut({ callbackUrl: '/auth/login' })
      }, 1500)
    } catch (err) {
      setPasswordError(err.message || 'Failed to change password')
    } finally {
      setChangingPassword(false)
    }
  }

  const addQualification = () => {
    setFormState((p) => ({
      ...p,
      qualifications: [...p.qualifications, { degree: '', institution: '', field: '', graduationYear: '' }],
    }))
  }

  const updateQualification = (idx, key, val) => {
    setFormState((p) => ({
      ...p,
      qualifications: p.qualifications.map((item, i) => (i === idx ? { ...item, [key]: val } : item)),
    }))
  }

  const removeQualification = (idx) => {
    setFormState((p) => ({
      ...p,
      qualifications: p.qualifications.filter((_, i) => i !== idx),
    }))
  }

  const addCertification = () => {
    setFormState((p) => ({
      ...p,
      certifications: [...p.certifications, { name: '', issuer: '', issuedDate: '' }],
    }))
  }

  const updateCertification = (idx, key, val) => {
    setFormState((p) => ({
      ...p,
      certifications: p.certifications.map((item, i) => (i === idx ? { ...item, [key]: val } : item)),
    }))
  }

  const removeCertification = (idx) => {
    setFormState((p) => ({
      ...p,
      certifications: p.certifications.filter((_, i) => i !== idx),
    }))
  }

  if (loading) {
    return (
      <div className="p-12 flex justify-center">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[#0ea5e9]" />
      </div>
    )
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Edit My Profile</h1>
          <p className="text-sm text-gray-500 mt-1">
            Update contact details, academic/professional credentials, emergency contacts, and account password.
          </p>
        </div>
        <Link
          href={profile?.role === 'employee' ? '/employee/profile' : '/profile'}
          className="inline-flex items-center gap-2 text-sm font-semibold text-[#0ea5e9] hover:underline"
        >
          <ArrowLeft className="w-4 h-4" /> View Profile
        </Link>
      </div>

      {/* Read-only HR Placement Summary */}
      {profile && (
        <Card className="p-4 bg-sky-50/60 border border-sky-200 rounded-2xl">
          <div className="text-xs font-bold uppercase text-sky-800 mb-2">
            Official University Placement (Admin-Managed)
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs text-gray-700">
            <div>
              <span className="block text-gray-500">Employee ID</span>
              <strong className="font-mono">{profile.employeeId || '—'}</strong>
            </div>
            <div>
              <span className="block text-gray-500">Organizational Unit</span>
              <strong>{typeof profile.department === 'string' ? profile.department : profile.department?.name || 'Unassigned'}</strong>
            </div>
            <div>
              <span className="block text-gray-500">Team</span>
              <strong>{typeof profile.team === 'string' ? profile.team : profile.team?.name || 'Unassigned'}</strong>
            </div>
            <div>
              <span className="block text-gray-500">Position & Category</span>
              <strong className="capitalize">
                {profile.position || '—'} ({profile.employeeCategory || 'other'})
              </strong>
            </div>
          </div>
        </Card>
      )}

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

      {/* Self-Service Profile Form */}
      <Card className="p-6 bg-white border border-gray-200 rounded-2xl">
        <form onSubmit={handleSaveProfile} className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">First Name</label>
              <input
                type="text"
                required
                value={formState.firstName}
                onChange={(e) => setFormState((p) => ({ ...p, firstName: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Last Name</label>
              <input
                type="text"
                required
                value={formState.lastName}
                onChange={(e) => setFormState((p) => ({ ...p, lastName: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Phone</label>
              <input
                type="tel"
                value={formState.phone}
                onChange={(e) => setFormState((p) => ({ ...p, phone: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Address</label>
              <input
                type="text"
                value={formState.address}
                onChange={(e) => setFormState((p) => ({ ...p, address: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Gender</label>
              <select
                value={formState.gender}
                onChange={(e) => setFormState((p) => ({ ...p, gender: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
              >
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Date of Birth</label>
              <input
                type="date"
                value={formState.dob}
                onChange={(e) => setFormState((p) => ({ ...p, dob: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Academic Rank</label>
              <input
                type="text"
                value={formState.academicRank}
                onChange={(e) => setFormState((p) => ({ ...p, academicRank: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Specialization</label>
              <input
                type="text"
                value={formState.specialization}
                onChange={(e) => setFormState((p) => ({ ...p, specialization: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Experience Summary</label>
              <input
                type="text"
                value={formState.experience}
                onChange={(e) => setFormState((p) => ({ ...p, experience: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Skills (comma separated)</label>
              <input
                type="text"
                value={formState.skillsText}
                onChange={(e) => setFormState((p) => ({ ...p, skillsText: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            </div>
          </div>

          {/* Photo upload & removal */}
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">
              Update Profile Photo (JPG/PNG/WebP up to 2MB)
            </label>
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 border border-dashed border-gray-300 rounded-xl bg-gray-50">
              <div className="flex items-center gap-3">
                <Upload className="w-5 h-5 text-gray-500" />
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => {
                    const nextFile = e.target.files?.[0] || null
                    setPhotoFile(nextFile)
                    if (nextFile) setRemovePhoto(false)
                  }}
                  className="text-sm text-gray-600"
                />
              </div>
              {profile?.profileImage && profile.profileImage !== '/image/astuLogo.png' && !photoFile && (
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-red-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={removePhoto}
                    onChange={(e) => setRemovePhoto(e.target.checked)}
                  />
                  Remove current profile photo
                </label>
              )}
            </div>
          </div>

          {/* Emergency contact */}
          <div className="space-y-3 pt-2 border-t border-gray-100">
            <h2 className="text-sm font-bold text-gray-800">Emergency Contact</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                type="text"
                placeholder="Contact Name"
                value={formState.emergencyContact.name}
                onChange={(e) =>
                  setFormState((p) => ({
                    ...p,
                    emergencyContact: { ...p.emergencyContact, name: e.target.value },
                  }))
                }
                className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
              <input
                type="text"
                placeholder="Relation"
                value={formState.emergencyContact.relation}
                onChange={(e) =>
                  setFormState((p) => ({
                    ...p,
                    emergencyContact: { ...p.emergencyContact, relation: e.target.value },
                  }))
                }
                className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
              <input
                type="text"
                placeholder="Phone"
                value={formState.emergencyContact.contact}
                onChange={(e) =>
                  setFormState((p) => ({
                    ...p,
                    emergencyContact: { ...p.emergencyContact, contact: e.target.value },
                  }))
                }
                className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
              <input
                type="text"
                placeholder="Occupation"
                value={formState.emergencyContact.occupation}
                onChange={(e) =>
                  setFormState((p) => ({
                    ...p,
                    emergencyContact: { ...p.emergencyContact, occupation: e.target.value },
                  }))
                }
                className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            </div>
          </div>

          {/* Qualifications */}
          <div className="space-y-2 pt-2 border-t border-gray-100">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-gray-800">Qualifications</h2>
              <button
                type="button"
                onClick={addQualification}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0ea5e9]"
              >
                <Plus className="w-3.5 h-3.5" /> Add Qualification
              </button>
            </div>
            {formState.qualifications.map((q, idx) => (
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
              <h2 className="text-sm font-bold text-gray-800">Certifications</h2>
              <button
                type="button"
                onClick={addCertification}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0ea5e9]"
              >
                <Plus className="w-3.5 h-3.5" /> Add Certification
              </button>
            </div>
            {formState.certifications.map((c, idx) => (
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
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0ea5e9] text-white text-sm font-semibold hover:bg-sky-600 disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saving Changes...' : 'Save Profile'}
            </button>
          </div>
        </form>
      </Card>

      {/* Separate Change Password Card */}
      <Card className="p-6 bg-white border border-gray-200 rounded-2xl space-y-4">
        <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
          <KeyRound className="w-5 h-5 text-[#0ea5e9]" /> Change Password
        </h2>
        {passwordError && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
            {passwordError}
          </div>
        )}
        {passwordNotice && (
          <div className="p-3 rounded-xl bg-green-50 border border-green-200 text-green-800 text-sm">
            {passwordNotice}
          </div>
        )}
        <form onSubmit={handlePasswordChange} className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Current Password</label>
            <input
              type="password"
              required
              value={passwordForm.currentPassword}
              onChange={(e) => setPasswordForm((p) => ({ ...p, currentPassword: e.target.value }))}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">New Password (min 8 chars)</label>
            <input
              type="password"
              required
              minLength={8}
              value={passwordForm.newPassword}
              onChange={(e) => setPasswordForm((p) => ({ ...p, newPassword: e.target.value }))}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
            />
          </div>
          <div className="flex gap-2 items-end">
            <div className="flex-1">
              <label className="block text-xs font-semibold text-gray-700 mb-1">Confirm New Password</label>
              <input
                type="password"
                required
                minLength={8}
                value={passwordForm.confirmPassword}
                onChange={(e) => setPasswordForm((p) => ({ ...p, confirmPassword: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={changingPassword}
              className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-black disabled:opacity-60 whitespace-nowrap"
            >
              {changingPassword ? 'Updating...' : 'Update Password'}
            </button>
          </div>
        </form>
      </Card>
    </div>
  )
}
