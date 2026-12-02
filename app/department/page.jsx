'use client'

import { useEffect, useState } from 'react'
import { Card } from '@/components/ui/card'
import Link from 'next/link'
import { ArrowLeft, Building2, AlertCircle } from 'lucide-react'

export default function DepartmentList() {
  const [departments, setDepartments] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const fetchDepartments = async () => {
      try {
        const res = await fetch('/api/departments')
        const data = await res.json()
        if (!res.ok) {
          throw new Error(data.error || 'Failed to fetch departments')
        }
        setDepartments(Array.isArray(data.departments) ? data.departments : [])
      } catch (err) {
        setError(err.message || 'Failed to fetch departments')
      } finally {
        setLoading(false)
      }
    }
    fetchDepartments()
  }, [])

  return (
    <div className="min-h-screen bg-[#f4f7fc] font-sans pb-24">
      <nav className="bg-[#3b41c5] text-white h-16 flex items-center px-6 shadow-md fixed top-0 w-full z-50">
        <Link href="/" className="flex items-center gap-2 hover:text-indigo-200 transition">
          <ArrowLeft className="w-5 h-5" />
          <span className="font-semibold tracking-wide">Back to Home</span>
        </Link>
        <div className="ml-auto font-bold tracking-wide flex items-center gap-2">
          <Building2 className="w-5 h-5" />
          <span>Organizational Directory</span>
        </div>
      </nav>

      <div className="text-center mt-28 mb-10 px-4">
        <h1 className="text-3xl md:text-4xl font-extrabold text-gray-900 tracking-tight">
          University Organizational Units
        </h1>
        <p className="text-gray-500 mt-2 text-base font-medium">
          Active divisions, colleges, schools, departments, and offices across ASTU.
        </p>
      </div>

      <div className="max-w-6xl mx-auto px-6">
        {error && (
          <div className="mb-4 p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <Card className="p-0 shadow-sm rounded-2xl bg-white border border-gray-200 overflow-hidden">
          {loading ? (
            <div className="p-12 flex justify-center">
              <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[#3b41c5]"></div>
            </div>
          ) : departments.length === 0 ? (
            <div className="p-12 text-center text-gray-500 text-sm">
              No active organizational units found.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-gray-50 border-b border-gray-200 text-gray-600 uppercase text-xs tracking-wider">
                  <tr>
                    <th className="px-6 py-4 font-bold text-left">Unit Name</th>
                    <th className="px-6 py-4 font-bold text-left">Code</th>
                    <th className="px-6 py-4 font-bold text-left">Type</th>
                    <th className="px-6 py-4 font-bold text-left">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {departments.map((dept) => (
                    <tr key={dept._id || dept.id} className="hover:bg-gray-50 transition-colors">
                      <td className="px-6 py-4 font-semibold text-gray-900">{dept.name}</td>
                      <td className="px-6 py-4 font-mono text-xs text-gray-600">{dept.code || '—'}</td>
                      <td className="px-6 py-4 capitalize text-gray-700">{dept.unitType || 'department'}</td>
                      <td className="px-6 py-4">
                        <span
                          className={`px-2.5 py-1 text-xs font-semibold rounded-full ${
                            dept.isActive !== false
                              ? 'text-green-700 bg-green-100'
                              : 'text-gray-600 bg-gray-100'
                          }`}
                        >
                          {dept.isActive !== false ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
