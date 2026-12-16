'use client';

import React, { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { signOut } from 'next-auth/react';
import {
  Menu,
  User,
  LogOut,
  ClipboardCheck,
  LayoutDashboard,
  FileSpreadsheet,
  CalendarClock,
  Users,
  ShieldCheck,
  ArrowLeft,
  Bell,
  CheckSquare,
  BarChart3,
} from 'lucide-react';

export default function EvaluationsShell({ children }) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [profile, setProfile] = useState(null);
  const [hasUnitManagement, setHasUnitManagement] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function loadNavContext() {
      try {
        const [profRes, tplRes, ntfRes] = await Promise.all([
          fetch('/api/profile'),
          fetch('/api/evaluation-templates?limit=1'),
          fetch('/api/notifications?unreadOnly=true&limit=1'),
        ]);
        if (!active) return;

        if (profRes.ok) {
          const profData = await profRes.json();
          setProfile(profData.user || null);
        }
        // GET /api/evaluation-templates returns 200 for admin, team-leader, or delegated Department.manager/Team.leader
        if (tplRes.ok) {
          setHasUnitManagement(true);
        } else {
          setHasUnitManagement(false);
        }
        if (ntfRes.ok) {
          const ntfData = await ntfRes.json();
          setUnreadCount(ntfData.unreadCount || 0);
        }
      } catch (_) {
        if (active) setHasUnitManagement(false);
      } finally {
        if (active) setLoading(false);
      }
    }
    loadNavContext();
    return () => {
      active = false;
    };
  }, []);

  const role = profile?.role || 'employee';
  const isAdmin = role === 'admin';
  const isUnitLeader = isAdmin || role === 'team-leader' || hasUnitManagement;

  const portalHomeHref =
    role === 'admin'
      ? '/admin/dashboard'
      : role === 'team-leader'
      ? '/team-leader/dashboard'
      : '/employee/employee-dashboard';

  const navItems = [
    { href: '/evaluations', label: 'My Evaluations', icon: ClipboardCheck, exact: true },
    { href: '/evaluations/inbox', label: 'Action Inbox', icon: Bell, exact: false, badge: unreadCount },
    { href: '/evaluations/reports', label: 'Reports & Exports', icon: BarChart3, exact: false },
    ...(isUnitLeader
      ? [
          { href: '/evaluations/manage', label: 'Unit & Team Hub', icon: Users, exact: false },
          { href: '/evaluations/review', label: 'Review Queue', icon: CheckSquare, exact: false },
        ]
      : []),
    ...(isAdmin
      ? [
          { href: '/evaluations/admin', label: 'Admin Overview', icon: LayoutDashboard, exact: true },
          { href: '/evaluations/admin/templates', label: 'Templates', icon: FileSpreadsheet, exact: false },
          { href: '/evaluations/admin/cycles', label: 'Evaluation Cycles', icon: CalendarClock, exact: false },
          { href: '/evaluations/admin/assignments', label: 'Assignments', icon: ShieldCheck, exact: false },
        ]
      : []),
  ];

  return (
    <div className="min-h-screen bg-[#f4f7fc] font-sans text-slate-900 flex flex-col">
      {/* Single Top Navbar */}
      <header className="fixed top-0 left-0 right-0 h-16 bg-[#3b41c5] text-white z-50 flex items-center justify-between px-4 sm:px-6 shadow-md">
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label="Toggle navigation drawer"
            onClick={() => setMenuOpen((o) => !o)}
            className="md:hidden p-1.5 rounded-lg hover:bg-white/20 transition-colors"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="w-9 h-9 bg-white rounded-full flex items-center justify-center p-1 shadow-sm shrink-0">
            <Image src="/image/astuLogo.png" width={36} height={36} alt="ASTU" className="object-contain" />
          </div>
          <div>
            <span className="text-base sm:text-lg font-bold tracking-wide block leading-tight">
              ASTU Evaluation Workspace
            </span>
            <span className="text-[11px] text-indigo-100 hidden sm:block">
              Phase 04 Evaluation Execution & Appraisal Workspace
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <Link
            href={portalHomeHref}
            className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Portal Home
          </Link>
          <Link
            href="/profile"
            aria-label="My Profile"
            className="p-2 rounded-full bg-white/15 hover:bg-white/25 transition-colors"
          >
            <User className="w-4 h-4" />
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
        {/* Single Left Sidebar */}
        <aside
          className={`fixed top-16 left-0 h-[calc(100vh-4rem)] w-64 bg-white border-r border-gray-200 shadow-sm z-40 transition-transform duration-300 flex flex-col ${
            menuOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
          }`}
        >
          <div className="m-3 p-4 rounded-xl bg-gradient-to-br from-[#3b41c5] to-[#5b61e5] text-white shadow-sm">
            {loading ? (
              <div className="text-xs font-medium animate-pulse">Loading profile...</div>
            ) : (
              <div className="flex items-center gap-3">
                <div className="relative w-11 h-11 rounded-full bg-white overflow-hidden shrink-0">
                  <Image
                    src={profile?.profileImage || '/image/astuLogo.png'}
                    fill
                    alt="User"
                    sizes="44px"
                    className="object-cover"
                  />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold truncate">
                    {profile?.fullName || 'ASTU Staff'}
                  </p>
                  <p className="text-[11px] text-indigo-100 capitalize truncate">
                    {role === 'employee' && hasUnitManagement
                      ? 'Employee (Delegated Manager)'
                      : role}
                  </p>
                </div>
              </div>
            )}
          </div>

          <nav aria-label="Evaluation Navigation" className="flex-1 px-3 py-2 space-y-1 overflow-y-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = item.exact
                ? pathname === item.href
                : pathname === item.href || pathname?.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMenuOpen(false)}
                  className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                    isActive
                      ? 'bg-indigo-50 text-[#3b41c5] border border-indigo-100'
                      : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="flex-1">{item.label}</span>
                  {item.badge > 0 && (
                    <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-[#3b41c5] text-white">
                      {item.badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          <div className="p-3 border-t border-gray-100 space-y-2">
            <Link
              href={portalHomeHref}
              onClick={() => setMenuOpen(false)}
              className="flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Return to Portal
            </Link>
          </div>
        </aside>

        {menuOpen && (
          <div
            className="fixed inset-0 bg-black/30 z-30 md:hidden"
            onClick={() => setMenuOpen(false)}
          />
        )}

        <main className="flex-1 p-4 sm:p-6 md:p-8 md:ml-64 w-full min-w-0">
          {children}
        </main>
      </div>
    </div>
  );
}
