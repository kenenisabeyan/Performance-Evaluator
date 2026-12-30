"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Image from "next/image";
import { signOut } from "next-auth/react";
import {
  Menu,
  User,
  FileText,
  Home,
  ChevronLeft,
  ChevronRight,
  Users,
  BarChart,
  LogOut,
  UserCog,
  ClipboardCheck,
  Bell,
  FileSpreadsheet,
} from "lucide-react";

export default function DashboardLayout({ children }) {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const pathname = usePathname();

  const toggleSidebar = () => {
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      setMobileDrawerOpen((prev) => !prev);
    } else {
      setSidebarOpen((prev) => !prev);
    }
  };

  const navLinks = [
    { name: "Profile", href: "/employee/profile", icon: User },
    { name: "Edit Profile", href: "/employee/employee_profile_edit", icon: UserCog },
    { name: "Dashboard", href: "/employee/employee-dashboard", icon: Home },
    { name: "Evaluation Workspace", href: "/evaluations", icon: ClipboardCheck },
    { name: "Action Inbox", href: "/evaluations/inbox", icon: Bell },
    { name: "Transcripts & Exports", href: "/evaluations/reports", icon: FileSpreadsheet },
    { name: "Self Evaluation", href: "/employee/self-evaluation-form", icon: FileText },
    { name: "Peer Evaluation", href: "/employee/peer-evaluation", icon: Users },
    { name: "Evaluation Results", href: "/employee/employee-result", icon: BarChart },
  ];

  return (
    <div className="flex min-h-screen bg-[#f8f9fa] font-sans text-slate-800 overflow-x-hidden">
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-20 bg-black/40 md:hidden"
          onClick={() => setMobileDrawerOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`${
          mobileDrawerOpen
            ? "fixed inset-y-0 left-0 w-64 z-30 flex"
            : "hidden"
        } md:static md:z-20 ${
          sidebarOpen ? "md:flex md:w-64" : "md:hidden"
        } bg-white border-r border-gray-200 flex-shrink-0 flex-col transition-all duration-300`}
      >
        <div className="flex flex-col h-full">
          {/* Logo Area */}
          <div className="p-4 flex flex-col items-center justify-center border-b border-gray-100">
            <div className="relative w-20 h-20 mb-2">
              {/* Replace with actual logo if needed */}
              <div className="w-full h-full rounded-full border-2 border-red-600 flex items-center justify-center overflow-hidden bg-white">
                 <Image src="/image/astuLogo.png" alt="ASTU Logo" width={80} height={80} className="object-contain" />
              </div>
            </div>
            <div className="text-center">
              <p className="text-[#0369a1] text-xs font-semibold">ASTU Staff Portal</p>
            </div>
          </div>

          {/* Navigation Links */}
          <nav className="flex-1 py-4 overflow-y-auto">
            <ul className="space-y-1">
              {navLinks.map((link) => {
                const isActive = pathname === link.href || pathname?.startsWith(link.href);
                return (
                  <li key={link.name}>
                    <Link
                      href={link.href}
                      className={`flex items-center px-6 py-2.5 text-sm transition-colors ${
                        isActive
                          ? "text-[#0369a1] bg-sky-50 font-medium border-l-4 border-[#0369a1]"
                          : "text-gray-600 hover:bg-gray-50 hover:text-gray-900 border-l-4 border-transparent"
                      }`}
                    >
                      <link.icon className="w-4 h-4 mr-3" />
                      {link.name}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>

          <div className="p-4 border-t border-gray-100">
            <button
              type="button"
              onClick={() => signOut({ callbackUrl: "/auth/login" })}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-gray-100 text-gray-700 hover:bg-red-50 hover:text-red-700 transition-colors text-xs font-semibold"
            >
              <LogOut className="w-4 h-4" />
              Sign Out
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Navbar */}
        <header className="h-14 bg-white border-b border-gray-200 flex items-center justify-between px-4 sticky top-0 z-10">
          <button
            onClick={toggleSidebar}
            aria-label="Toggle Sidebar"
            className="p-2 rounded-md text-gray-500 hover:bg-gray-100 hover:text-gray-700 transition-colors"
          >
            <Menu className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-2">
            <Link
              href="/employee/profile"
              aria-label="My Profile"
              className="p-2 rounded-full text-gray-500 hover:bg-gray-100 transition-colors"
            >
              <User className="w-5 h-5" />
            </Link>
            <button
              type="button"
              onClick={() => signOut({ callbackUrl: "/auth/login" })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-200 text-gray-700 hover:bg-red-50 hover:text-red-700 text-xs font-semibold transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 p-6 overflow-y-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
