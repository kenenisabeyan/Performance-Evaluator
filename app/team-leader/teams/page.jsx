'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { Users, Search, Eye, AlertCircle, X, Briefcase, Building2 } from 'lucide-react'
import { Card } from '@/components/ui/card'

export default function TeamLeaderTeamsPage() {
  const [teamInfo, setTeamInfo] = useState(null)
  const [members, setMembers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')

  const [selectedMember, setSelectedMember] = useState(null)
  const [memberAssignments, setMemberAssignments] = useState([])
  const [loadingProfile, setLoadingProfile] = useState(false)

  useEffect(() => {
    async function fetchMembers() {
      setLoading(true)
      setError('')
      try {
        const res = await fetch('/api/team/members')
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Failed to fetch team members')
        setTeamInfo(data.team || null)
        setMembers(Array.isArray(data.users) ? data.users : Array.isArray(data.members) ? data.members : [])
      } catch (err) {
        setError(err.message || 'Failed to load team roster')
      } finally {
        setLoading(false)
      }
    }
    fetchMembers()
  }, [])

  const filteredMembers = useMemo(() => {
    if (!search.trim()) return members
    const q = search.trim().toLowerCase()
    return members.filter((m) => {
      const hay = `${m.fullName || ''} ${m.firstName || ''} ${m.lastName || ''} ${m.email || ''} ${m.employeeId || ''} ${m.position || ''}`.toLowerCase()
      return hay.includes(q)
    })
  }, [members, search])

  const openMemberProfile = async (memberId) => {
    setLoadingProfile(true)
    setError('')
    try {
      const res = await fetch(`/api/team/members/${memberId}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Unable to inspect team member profile')
      setSelectedMember(data.member)
      setMemberAssignments(data.assignments || [])
    } catch (err) {
      setError(err.message || 'Unable to inspect team member profile')
    } finally {
      setLoadingProfile(false)
    }
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Users className="w-6 h-6 text-[#8D92EB]" /> Team Roster & Member Profiles
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            {teamInfo ? `Active Team: ${teamInfo.name} (${teamInfo.code}) — ` : ''}
            Inspect active team members, reporting hierarchy, and organizational placement.
          </p>
        </div>
        <div className="flex items-center border border-gray-300 rounded-xl px-3 py-2 bg-white w-full sm:w-72">
          <Search className="w-4 h-4 text-gray-400 mr-2" />
          <input
            type="text"
            placeholder="Search team members..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full text-sm outline-none"
          />
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <Card className="p-0 bg-white border border-gray-200 rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-12 flex justify-center">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[#8D92EB]" />
          </div>
        ) : filteredMembers.length === 0 ? (
          <div className="p-12 text-center text-gray-500 text-sm">No team members found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-200 text-gray-600 text-xs uppercase">
                <tr>
                  <th className="px-4 py-3 text-left font-bold">Employee</th>
                  <th className="px-4 py-3 text-left font-bold">ID & Position</th>
                  <th className="px-4 py-3 text-left font-bold">Unit / Team</th>
                  <th className="px-4 py-3 text-left font-bold">Category</th>
                  <th className="px-4 py-3 text-left font-bold">Status</th>
                  <th className="px-4 py-3 text-right font-bold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredMembers.map((member) => (
                  <tr key={member._id} className="hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-gray-900">
                        {member.fullName || `${member.firstName} ${member.lastName}`}
                      </div>
                      <div className="text-xs text-gray-500">{member.email}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-mono text-xs text-gray-700">{member.employeeId}</div>
                      <div className="text-xs text-gray-600">{member.position || '—'}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-700">
                      <div>{member.department?.name || '—'}</div>
                      <div className="text-gray-500">{member.team?.name || '—'}</div>
                    </td>
                    <td className="px-4 py-3 capitalize text-xs text-gray-700">
                      {member.employeeCategory || 'other'}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 text-xs rounded-full font-semibold capitalize ${
                          member.employmentStatus === 'active' || member.isActive
                            ? 'bg-green-100 text-green-700'
                            : 'bg-gray-100 text-gray-600'
                        }`}
                      >
                        {member.employmentStatus || (member.isActive ? 'active' : 'inactive')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openMemberProfile(member._id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-xs font-semibold"
                      >
                        <Eye className="w-3.5 h-3.5" /> View Profile
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {(selectedMember || loadingProfile) && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <Card className="w-full max-w-2xl p-6 bg-white rounded-2xl shadow-xl max-h-[85vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-gray-900">
                {loadingProfile
                  ? 'Loading Member Profile...'
                  : `${selectedMember.fullName || `${selectedMember.firstName} ${selectedMember.lastName}`}`}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setSelectedMember(null)
                  setMemberAssignments([])
                }}
                className="p-1 text-gray-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {selectedMember && (
              <div className="space-y-4 text-sm">
                <div className="grid grid-cols-2 gap-3 p-4 rounded-xl bg-gray-50 border border-gray-200">
                  <div>
                    <span className="text-xs text-gray-500 block">Employee ID</span>
                    <strong className="font-mono">{selectedMember.employeeId}</strong>
                  </div>
                  <div>
                    <span className="text-xs text-gray-500 block">Email / Phone</span>
                    <div>{selectedMember.email}</div>
                    <div className="text-xs text-gray-500">{selectedMember.phone || '—'}</div>
                  </div>
                  <div className="flex items-start gap-2">
                    <Building2 className="w-4 h-4 text-gray-400 mt-0.5" />
                    <div>
                      <span className="text-xs text-gray-500 block">Organizational Unit</span>
                      <strong>{selectedMember.department?.name || '—'}</strong>
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <Briefcase className="w-4 h-4 text-gray-400 mt-0.5" />
                    <div>
                      <span className="text-xs text-gray-500 block">Position & Team</span>
                      <strong>{selectedMember.position || '—'}</strong>
                      <div className="text-xs text-gray-500">{selectedMember.team?.name || '—'}</div>
                    </div>
                  </div>
                </div>

                {Array.isArray(selectedMember.skills) && selectedMember.skills.length > 0 && (
                  <div>
                    <h3 className="font-bold text-gray-800 mb-1">Skills</h3>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedMember.skills.map((s, idx) => (
                        <span key={idx} className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-xs">
                          {s}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <h3 className="font-bold text-gray-800 mb-2">Assignment History</h3>
                  {memberAssignments.length === 0 ? (
                    <p className="text-xs text-gray-500">No assignment records available.</p>
                  ) : (
                    <div className="space-y-2">
                      {memberAssignments.map((a) => (
                        <div key={a._id} className="p-2.5 rounded-lg border border-gray-200 text-xs">
                          <div className="flex justify-between font-semibold">
                            <span className="capitalize">{a.changeType.replace('_', ' ')}</span>
                            <span>{a.effectiveDate ? new Date(a.effectiveDate).toLocaleDateString() : '—'}</span>
                          </div>
                          <div className="text-gray-600 mt-0.5">
                            {a.department?.name || 'No Unit'} • {a.position || '—'}
                          </div>
                        </div>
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
