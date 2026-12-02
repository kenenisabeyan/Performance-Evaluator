"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import { Calendar, User, BookOpen, MapPin, Award, CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export default function EmployeeProfilePage() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  // Mock data to match the dark aesthetic
  useEffect(() => {
    setTimeout(() => {
      setUser({
        fullName: "Kenenisa Beyan Habesha",
        idNumber: "UGR/30772/15",
        admissionYear: "2022/2023",
        dormitory: "B359, R-44",
        program: "Computer Science and Engineering",
        admission: "Undergraduate Regular",
        classYear: "Fourth Year",
        section: "Section 2",
        profileImage: "/image/astuLogo.png",
      });
      setLoading(false);
    }, 500);
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#030712]">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-slate-800 border-t-sky-500"></div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#030712] text-white font-sans pb-24 relative overflow-hidden">
      {/* Dynamic Background */}
      <div className="absolute top-0 left-0 w-full h-full overflow-hidden -z-10 pointer-events-none">
        <div className="absolute -top-[10%] right-[10%] w-[30%] h-[40%] bg-sky-600/10 blur-[120px] rounded-full mix-blend-screen" />
        <div className="absolute bottom-[20%] -left-[10%] w-[40%] h-[50%] bg-indigo-600/10 blur-[120px] rounded-full mix-blend-screen" />
      </div>

      {/* Top Nav */}
      <nav className="border-b border-white/10 bg-[#0f172a]/80 backdrop-blur-md fixed top-0 w-full z-50 h-16 flex items-center px-6">
        <Link href="/" className="flex items-center gap-2 text-slate-300 hover:text-white transition">
          <ArrowLeft className="w-5 h-5" />
          <span className="font-semibold tracking-wide">Back to Dashboard</span>
        </Link>
        <div className="ml-auto font-bold tracking-wide text-white">Employee Profile</div>
      </nav>

      <div className="max-w-6xl mx-auto px-6 pt-28 space-y-8">
        
        {/* Profile Card */}
        <div className="relative rounded-[2rem] border border-white/10 bg-slate-950/50 backdrop-blur-xl p-8 shadow-2xl">
          <div className="absolute inset-0 bg-gradient-to-br from-indigo-500/5 to-transparent rounded-[2rem] pointer-events-none" />
          
          <div className="relative flex flex-col md:flex-row gap-10 items-start">
            {/* Profile Picture */}
            <div className="flex-shrink-0 relative group">
              <div className="absolute -inset-1 bg-gradient-to-r from-sky-500 to-indigo-500 rounded-2xl blur opacity-25 group-hover:opacity-50 transition duration-500" />
              <div className="w-48 h-56 relative rounded-2xl border border-white/10 overflow-hidden bg-slate-900 shadow-xl">
                {user?.profileImage && (
                  <Image
                    src={user.profileImage}
                    alt={user.fullName || "Profile"}
                    fill
                    className="object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                )}
              </div>
              <div className="mt-4 text-center">
                <span className="inline-flex items-center rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-400 border border-emerald-500/20">
                  <CheckCircle2 className="w-3 h-3 mr-1.5" />
                  Active Status
                </span>
              </div>
            </div>

            {/* Profile Details */}
            <div className="flex-1 w-full">
              <h1 className="text-3xl md:text-4xl font-extrabold text-white mb-2">{user?.fullName}</h1>
              <p className="text-sky-400 font-medium tracking-wide mb-8">{user?.program}</p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {[
                  { icon: User, label: "ID Number", value: user?.idNumber },
                  { icon: BookOpen, label: "Class Year", value: user?.classYear },
                  { icon: Calendar, label: "Admission Year", value: user?.admissionYear },
                  { icon: BookOpen, label: "Section", value: user?.section },
                  { icon: Award, label: "Admission", value: user?.admission },
                  { icon: MapPin, label: "Dormitory", value: user?.dormitory },
                ].map((item, idx) => (
                  <div key={idx} className="flex items-center gap-4 bg-white/5 border border-white/5 rounded-xl p-4 transition hover:bg-white/10">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-indigo-500/20">
                      <item.icon className="h-5 w-5 text-indigo-400" />
                    </div>
                    <div>
                      <p className="text-xs uppercase tracking-wider text-slate-500 font-semibold">{item.label}</p>
                      <p className="text-sm font-medium text-slate-200 mt-0.5">{item.value}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Events Table Section */}
        <div className="rounded-[2rem] border border-white/10 bg-slate-950/50 backdrop-blur-xl p-8 shadow-2xl">
          <div className="flex items-center mb-6">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-violet-500/20 mr-4">
              <Calendar className="w-6 h-6 text-violet-400" />
            </div>
            <div>
              <h3 className="text-xl font-bold text-white">Upcoming Evaluation Events</h3>
              <p className="text-sm text-slate-400">Important dates for your academic review cycle</p>
            </div>
          </div>

          <div className="overflow-hidden border border-white/10 rounded-2xl bg-slate-900/50">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-800/50 text-slate-300 font-semibold border-b border-white/10">
                <tr>
                  <th className="px-6 py-4">Date Range</th>
                  <th className="px-6 py-4">Activity Name</th>
                  <th className="px-6 py-4 text-right">Applicability</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 text-slate-400">
                {[
                  { date: "Feb 16 - Apr 23, 2026", activity: "Goal Setting & Add/Drop Approval", target: "Undergraduate Regular" },
                  { date: "Feb 09 - May 29, 2026", activity: "Continuous Mid-Term Assessment", target: "Undergraduate Regular" },
                  { date: "Feb 09 - Jun 07, 2026", activity: "Final Grade Submission & Review", target: "Undergraduate Regular" },
                ].map((row, idx) => (
                  <tr key={idx} className="hover:bg-white/5 transition-colors">
                    <td className="px-6 py-4 font-medium text-slate-200">{row.date}</td>
                    <td className="px-6 py-4">{row.activity}</td>
                    <td className="px-6 py-4 text-right">
                      <span className="inline-flex rounded-full bg-slate-800 px-3 py-1 text-xs text-slate-300 border border-slate-700">
                        {row.target}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
