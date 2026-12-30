'use client'

import React, { useState, useEffect } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { signOut } from 'next-auth/react'
import {
  Home,
  User,
  Menu,
  Users,
  UserPlus,
  Settings,
  BarChart3,
  Building2,
  Layers,
  FileClock,
  ClipboardCheck,
  Bell,
  LogOut,
} from 'lucide-react'

// Unified Admin Layout Component
export default function AdminLayout({ children }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [profile, setProfile] = useState({ name: 'System Admin', image: '/image/astuLogo.png' })
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function fetchProfile() {
      try {
        const res = await fetch('/api/profile')
        if (res.ok) {
          const data = await res.json()
          setProfile({
            name: data.user?.fullName || 'System Admin',
            image: data.user?.profileImage || '/image/astuLogo.png'
          })
        }
      } catch (_) {}
      setLoading(false)
    }
    fetchProfile()
  }, [])

  return (
    <div className="min-h-screen bg-[#f4f7fc] font-sans flex flex-col">
      {/* Top Navbar */}
      <header className="fixed top-0 left-0 right-0 h-16 bg-[#3b41c5] text-white z-50 flex items-center justify-between px-6 shadow-md">
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label="Toggle navigation drawer"
            aria-expanded={menuOpen}
            className="md:hidden p-1 mr-2 rounded hover:bg-white/20 transition-colors"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            <Menu className="w-6 h-6" />
          </button>
          <div className="w-10 h-10 bg-white rounded-full flex items-center justify-center p-1 shadow-sm">
             <Image src="/image/astuLogo.png" width={40} height={40} alt="Logo" className="object-contain" />
          </div>
          <span className="text-lg font-bold tracking-wide">Admin Portal</span>
        </div>

        <div className="flex items-center gap-4">
          <Link href="/admin/dashboard" className="text-sm font-medium hover:text-white/80 transition-colors">
            Dashboard
          </Link>
          <Link
            href="/profile"
            aria-label="My Profile"
            className="p-1.5 rounded-full bg-white/20 hover:bg-white/30 transition-colors"
          >
            <User className="w-5 h-5" />
          </Link>
          <button
            type="button"
            aria-label="Sign Out"
            onClick={() => signOut({ callbackUrl: '/auth/login' })}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-semibold transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </div>
      </header>

      <div className="flex flex-1 pt-16">
        {/* Fixed Left Sidebar */}
        <aside 
          className={`fixed top-16 left-0 h-[calc(100vh-4rem)] w-64 bg-white shadow-[2px_0_8px_rgba(0,0,0,0.05)] z-40 transition-transform duration-300 ${
            menuOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"
          } flex flex-col`}
        >
          {loading ? (
             <div className="bg-[#3b41c5] text-white p-4 m-3 rounded-xl text-sm font-medium animate-pulse text-center">
               Loading...
             </div>
          ) : (
            <>
              {/* Profile Card */}
              <div className="bg-gradient-to-br from-[#3b41c5] to-[#5b61e5] text-white p-5 m-3 rounded-xl shadow-sm flex flex-col items-center gap-3">
                <div className="relative w-16 h-16 rounded-full bg-white p-1">
                  <Image src={profile.image} fill alt="Profile" className="rounded-full object-cover" />
                </div>
                <div className="text-center">
                  <span className="block font-bold text-base leading-tight">{profile.name}</span>
                  <span className="block text-xs text-indigo-100 font-medium mt-0.5">Administrator</span>
                </div>
              </div>
              
              {/* Navigation Links */}
              <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
                <Link href="/admin/dashboard" className="flex items-center gap-3 px-4 py-2.5 rounded-xl text-gray-600 hover:bg-[#f0f4f8] hover:text-[#3b41c5] transition-all font-semibold text-sm">
                  <Home className="w-5 h-5" /> Dashboard
                </Link>
                <Link href="/admin/dashboard/newusers" className="flex items-center gap-3 px-4 py-2.5 rounded-xl text-gray-600 hover:bg-[#f0f4f8] hover:text-[#3b41c5] transition-all font-semibold text-sm">
                  <UserPlus className="w-5 h-5" /> Register Users
                </Link>
                <Link href="/admin/employee_list" className="flex items-center gap-3 px-4 py-2.5 rounded-xl text-gray-600 hover:bg-[#f0f4f8] hover:text-[#3b41c5] transition-all font-semibold text-sm">
                  <Users className="w-5 h-5" /> Employee Directory
                </Link>
                <Link href="/admin/department" className="flex items-center gap-3 px-4 py-2.5 rounded-xl text-gray-600 hover:bg-[#f0f4f8] hover:text-[#3b41c5] transition-all font-semibold text-sm">
                  <Building2 className="w-5 h-5" /> Org Units
                </Link>
                <Link href="/admin/teams" className="flex items-center gap-3 px-4 py-2.5 rounded-xl text-gray-600 hover:bg-[#f0f4f8] hover:text-[#3b41c5] transition-all font-semibold text-sm">
                  <Layers className="w-5 h-5" /> Teams
                </Link>
                <Link href="/evaluations/admin" className="flex items-center gap-3 px-4 py-2.5 rounded-xl text-gray-600 hover:bg-[#f0f4f8] hover:text-[#3b41c5] transition-all font-semibold text-sm">
                  <ClipboardCheck className="w-5 h-5" /> Evaluation Hub
                </Link>
                <Link href="/evaluations/inbox" className="flex items-center gap-3 px-4 py-2.5 rounded-xl text-gray-600 hover:bg-[#f0f4f8] hover:text-[#3b41c5] transition-all font-semibold text-sm">
                  <Bell className="w-5 h-5" /> Action Inbox
                </Link>
                <Link href="/admin/audit-logs" className="flex items-center gap-3 px-4 py-2.5 rounded-xl text-gray-600 hover:bg-[#f0f4f8] hover:text-[#3b41c5] transition-all font-semibold text-sm">
                  <FileClock className="w-5 h-5" /> Audit Logs
                </Link>
                <Link href="/admin/reports" className="flex items-center gap-3 px-4 py-2.5 rounded-xl text-gray-600 hover:bg-[#f0f4f8] hover:text-[#3b41c5] transition-all font-semibold text-sm">
                  <BarChart3 className="w-5 h-5" /> Reports
                </Link>
                <Link href="/admin/setting" className="flex items-center gap-3 px-4 py-2.5 rounded-xl text-gray-600 hover:bg-[#f0f4f8] hover:text-[#3b41c5] transition-all font-semibold text-sm">
                  <Settings className="w-5 h-5" /> Settings
                </Link>
              </nav>

              <div className="p-4 mt-auto border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => signOut({ callbackUrl: '/auth/login' })}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-gray-100 text-gray-700 hover:bg-red-50 hover:text-red-700 transition-colors text-sm font-semibold"
                >
                  <LogOut className="w-4 h-4" /> Sign Out
                </button>
              </div>
            </>
          )}
        </aside>

        {/* Mobile Sidebar Overlay */}
        {menuOpen && (
          <div 
            className="fixed inset-0 bg-black/30 backdrop-blur-sm z-30 md:hidden transition-opacity"
            onClick={() => setMenuOpen(false)}
          />
        )}

        {/* Main Content Area */}
        <main className="flex-1 p-6 md:p-10 w-full overflow-x-hidden md:ml-64">
          {children}
        </main>
      </div>
    </div>
  )
}
