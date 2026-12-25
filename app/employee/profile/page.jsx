"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Building2, User, Briefcase, Phone, Mail, Users, CheckCircle2, History } from "lucide-react";

export default function EmployeeProfilePage() {
  const [user, setUser] = useState(null);
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    async function loadProfile() {
      try {
        const res = await fetch("/api/employee/profile");
        if (!res.ok) {
          throw new Error("Failed to load employee profile");
        }
        const data = await res.json();
        setUser(data.user || null);

        if (data.user?.id) {
          const histRes = await fetch(`/api/admin/employees/${data.user.id}/assignments?limit=10`);
          if (histRes.ok) {
            const histData = await histRes.json();
            setAssignments(histData.assignments || []);
          }
        }
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    }
    loadProfile();
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-slate-200 border-t-indigo-600"></div>
      </div>
    );
  }

  if (error || !user) {
    return (
      <div className="max-w-3xl mx-auto mt-10 p-6 bg-red-50 border border-red-200 rounded-xl text-red-700">
        {error || "Profile unavailable."}
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-8 py-4 min-w-0">
      <div className="flex flex-wrap justify-between items-center gap-3 border-b border-gray-200 pb-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-gray-900">Employee Profile</h1>
          <p className="text-sm text-gray-500">Institutional identity and organizational assignment</p>
        </div>
        <Link
          href="/employee/employee_profile_edit"
          className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 transition shrink-0"
        >
          Edit Profile
        </Link>
      </div>

      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 sm:p-8">
        <div className="flex flex-col md:flex-row gap-8 items-start min-w-0">
          <div className="flex-shrink-0 flex flex-col items-center">
            <div className="w-36 h-36 relative rounded-2xl border border-gray-200 overflow-hidden bg-gray-50">
              <Image
                src={user.profileImage || "/image/astuLogo.png"}
                alt={user.fullName || "Profile"}
                fill
                className="object-cover"
              />
            </div>
            <span
              className={`mt-4 inline-flex items-center rounded-full px-3 py-1 text-xs font-medium ${
                user.isActive
                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                  : "bg-amber-50 text-amber-700 border border-amber-200"
              }`}
            >
              <CheckCircle2 className="w-3 h-3 mr-1.5" />
              {user.employmentStatus || (user.isActive ? "active" : "inactive")}
            </span>
          </div>

          <div className="flex-1 w-full min-w-0">
            <h2 className="text-2xl font-bold text-gray-900">{user.fullName}</h2>
            <p className="text-indigo-600 font-medium mb-6">{user.position || "Staff Member"}</p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[
                { icon: User, label: "Employee ID", value: user.employeeId || "Not Assigned" },
                { icon: Mail, label: "Institutional Email", value: user.email },
                { icon: Building2, label: "Department / Unit", value: user.department || "Not Assigned" },
                { icon: Users, label: "Team", value: user.team || "None" },
                { icon: Briefcase, label: "Category / Type", value: [user.employeeCategory, user.employmentType].filter(Boolean).join(" / ") || "Not Specified" },
                { icon: Phone, label: "Phone", value: user.phone || "Not Provided" },
              ].map((item, idx) => (
                <div key={idx} className="flex items-center gap-3 bg-gray-50 border border-gray-100 rounded-xl p-4">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                    <item.icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs uppercase tracking-wider text-gray-500 font-semibold">{item.label}</p>
                    <p className="text-sm font-medium text-gray-900 truncate">{item.value}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
            <History className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-gray-900">Assignment History</h3>
            <p className="text-sm text-gray-500">Recorded organizational placements and transfers</p>
          </div>
        </div>

        {assignments.length === 0 ? (
          <p className="text-sm text-gray-500">No historical assignment records recorded yet.</p>
        ) : (
          <div className="overflow-x-auto border border-gray-200 rounded-xl">
            <table className="w-full text-sm text-left">
              <thead className="bg-gray-50 text-gray-600 border-b border-gray-200">
                <tr>
                  <th className="px-4 py-3 font-semibold">Effective Date</th>
                  <th className="px-4 py-3 font-semibold">Department</th>
                  <th className="px-4 py-3 font-semibold">Team</th>
                  <th className="px-4 py-3 font-semibold">Position</th>
                  <th className="px-4 py-3 font-semibold">Change Type</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {assignments.map((a) => (
                  <tr key={a._id}>
                    <td className="px-4 py-3">{new Date(a.effectiveDate).toLocaleDateString()}</td>
                    <td className="px-4 py-3">{a.department?.name || "-"}</td>
                    <td className="px-4 py-3">{a.team?.name || "None"}</td>
                    <td className="px-4 py-3">{a.position || "-"}</td>
                    <td className="px-4 py-3 capitalize">{(a.changeType || "").replace(/_/g, " ")}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${
                          a.isCurrent ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-600"
                        }`}
                      >
                        {a.isCurrent ? "Current" : "Historical"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
