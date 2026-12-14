'use client'

import React, { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Users, UserPlus, Settings, BarChart3, Search, Building2, Layers, FileClock, ClipboardCheck } from 'lucide-react'

export default function AdminDashboard() {
  const [searchTerm, setSearchTerm] = useState('')
  const router = useRouter()

  const handleSearchSubmit = (e) => {
    e.preventDefault()
    const trimmed = searchTerm.trim()
    if (trimmed) {
      router.push(`/admin/employee_list?search=${encodeURIComponent(trimmed)}`)
    } else {
      router.push('/admin/employee_list')
    }
  }

  return (
    <div className="max-w-6xl mx-auto space-y-10">
      {/* Header and Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 pb-6 border-b border-gray-200">
        <div>
          <h1 className="text-3xl font-extrabold text-gray-900 tracking-tight">
            Dashboard Overview
          </h1>
          <p className="text-gray-500 mt-2 text-sm font-medium">
            Manage employees, organizational units, teams, and audit history across ASTU.
          </p>
        </div>

        <form
          onSubmit={handleSearchSubmit}
          className="flex items-center w-full md:max-w-md bg-white rounded-full shadow-sm border border-gray-200 px-4 py-2.5 focus-within:ring-2 focus-within:ring-[#3b41c5]/50 focus-within:border-[#3b41c5] transition-all"
        >
          <Search className="w-5 h-5 text-gray-400 mr-3" />
          <input
            id="search"
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search employees by name, ID, or email..."
            className="w-full bg-transparent outline-none text-gray-700 text-sm placeholder-gray-400 font-medium"
          />
          <button
            type="submit"
            className="ml-2 px-3 py-1 rounded-full bg-[#3b41c5] text-white text-xs font-semibold hover:bg-[#2f34a2] transition-colors"
          >
            Find
          </button>
        </form>
      </div>

      {/* Action Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        <Link
          href="/admin/dashboard/newusers"
          className="group flex flex-col bg-white border border-gray-100 rounded-2xl p-6 shadow-sm hover:shadow-xl hover:border-indigo-100 hover:-translate-y-1 transition-all duration-300"
        >
          <div className="w-12 h-12 flex items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 group-hover:bg-indigo-600 group-hover:text-white transition-colors">
            <UserPlus size={24} />
          </div>
          <h2 className="text-lg font-bold text-gray-900 mt-5 group-hover:text-indigo-600 transition-colors">Register User</h2>
          <p className="text-gray-500 mt-2 text-sm font-medium">
            Onboard employees with unit & role assignments.
          </p>
        </Link>

        <Link
          href="/admin/employee_list"
          className="group flex flex-col bg-white border border-gray-100 rounded-2xl p-6 shadow-sm hover:shadow-xl hover:border-green-100 hover:-translate-y-1 transition-all duration-300"
        >
          <div className="w-12 h-12 flex items-center justify-center rounded-xl bg-green-50 text-green-600 group-hover:bg-green-600 group-hover:text-white transition-colors">
            <Users size={24} />
          </div>
          <h2 className="text-lg font-bold text-gray-900 mt-5 group-hover:text-green-600 transition-colors">Employee Directory</h2>
          <p className="text-gray-500 mt-2 text-sm font-medium">
            Search, approve, transfer, or update lifecycle state.
          </p>
        </Link>

        <Link
          href="/admin/department"
          className="group flex flex-col bg-white border border-gray-100 rounded-2xl p-6 shadow-sm hover:shadow-xl hover:border-blue-100 hover:-translate-y-1 transition-all duration-300"
        >
          <div className="w-12 h-12 flex items-center justify-center rounded-xl bg-blue-50 text-blue-600 group-hover:bg-blue-600 group-hover:text-white transition-colors">
            <Building2 size={24} />
          </div>
          <h2 className="text-lg font-bold text-gray-900 mt-5 group-hover:text-blue-600 transition-colors">Org Units</h2>
          <p className="text-gray-500 mt-2 text-sm font-medium">
            Manage hierarchy trees, heads, and units.
          </p>
        </Link>

        <Link
          href="/admin/teams"
          className="group flex flex-col bg-white border border-gray-100 rounded-2xl p-6 shadow-sm hover:shadow-xl hover:border-teal-100 hover:-translate-y-1 transition-all duration-300"
        >
          <div className="w-12 h-12 flex items-center justify-center rounded-xl bg-teal-50 text-teal-600 group-hover:bg-teal-600 group-hover:text-white transition-colors">
            <Layers size={24} />
          </div>
          <h2 className="text-lg font-bold text-gray-900 mt-5 group-hover:text-teal-600 transition-colors">Teams</h2>
          <p className="text-gray-500 mt-2 text-sm font-medium">
            Configure operational teams and leaders.
          </p>
        </Link>

        <Link
          href="/admin/audit-logs"
          className="group flex flex-col bg-white border border-gray-100 rounded-2xl p-6 shadow-sm hover:shadow-xl hover:border-slate-200 hover:-translate-y-1 transition-all duration-300"
        >
          <div className="w-12 h-12 flex items-center justify-center rounded-xl bg-slate-100 text-slate-700 group-hover:bg-slate-700 group-hover:text-white transition-colors">
            <FileClock size={24} />
          </div>
          <h2 className="text-lg font-bold text-gray-900 mt-5 group-hover:text-slate-700 transition-colors">Audit Logs</h2>
          <p className="text-gray-500 mt-2 text-sm font-medium">
            Review employee, org, and approval audit trail.
          </p>
        </Link>

        <Link
          href="/admin/reports"
          className="group flex flex-col bg-white border border-gray-100 rounded-2xl p-6 shadow-sm hover:shadow-xl hover:border-amber-100 hover:-translate-y-1 transition-all duration-300"
        >
          <div className="w-12 h-12 flex items-center justify-center rounded-xl bg-amber-50 text-amber-600 group-hover:bg-amber-500 group-hover:text-white transition-colors">
            <BarChart3 size={24} />
          </div>
          <h2 className="text-lg font-bold text-gray-900 mt-5 group-hover:text-amber-600 transition-colors">Analytics</h2>
          <p className="text-gray-500 mt-2 text-sm font-medium">
            Track evaluation metrics across units.
          </p>
        </Link>

        <Link
          href="/evaluations/admin"
          className="group flex flex-col bg-white border border-gray-100 rounded-2xl p-6 shadow-sm hover:shadow-xl hover:border-indigo-100 hover:-translate-y-1 transition-all duration-300"
        >
          <div className="w-12 h-12 flex items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 group-hover:bg-indigo-600 group-hover:text-white transition-colors">
            <ClipboardCheck size={24} />
          </div>
          <h2 className="text-lg font-bold text-gray-900 mt-5 group-hover:text-indigo-600 transition-colors">Evaluation Hub</h2>
          <p className="text-gray-500 mt-2 text-sm font-medium">
            Manage evaluation templates, cycles, and assignments.
          </p>
        </Link>

        <Link
          href="/admin/setting"
          className="group flex flex-col bg-white border border-gray-100 rounded-2xl p-6 shadow-sm hover:shadow-xl hover:border-purple-100 hover:-translate-y-1 transition-all duration-300"
        >
          <div className="w-12 h-12 flex items-center justify-center rounded-xl bg-purple-50 text-purple-600 group-hover:bg-purple-600 group-hover:text-white transition-colors">
            <Settings size={24} />
          </div>
          <h2 className="text-lg font-bold text-gray-900 mt-5 group-hover:text-purple-600 transition-colors">Settings</h2>
          <p className="text-gray-500 mt-2 text-sm font-medium">
            System configs and evaluation periods.
          </p>
        </Link>
      </div>

      {/* Info Banner */}
      <div className="bg-gradient-to-r from-[#3b41c5] to-[#5b61e5] rounded-2xl p-8 shadow-md text-white">
        <h2 className="text-2xl font-bold mb-2">ASTU Enterprise Employee & Performance Portal</h2>
        <p className="text-indigo-100 font-medium max-w-2xl leading-relaxed">
          Manage organizational structures, employee lifecycle transitions, team rosters, and audit trails with transactional assignment history.
        </p>
      </div>
    </div>
  )
}
