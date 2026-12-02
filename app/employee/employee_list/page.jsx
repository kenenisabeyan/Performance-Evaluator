'use client'

import React, { useEffect } from 'react'
import Link from 'next/link'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { ShieldAlert, ArrowRight } from 'lucide-react'
import { Card } from '@/components/ui/card'

export default function LegacyEmployeeListRedirect() {
  const { data: session, status } = useSession()
  const router = useRouter()

  useEffect(() => {
    if (status !== 'authenticated') return
    if (session?.user?.role === 'admin') {
      router.replace('/admin/employee_list')
    } else if (session?.user?.role === 'team-leader') {
      router.replace('/team-leader/teams')
    }
  }, [status, session, router])

  return (
    <div className="max-w-xl mx-auto mt-10">
      <Card className="p-8 bg-white border border-gray-200 rounded-2xl shadow-sm text-center space-y-4">
        <div className="w-12 h-12 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h1 className="text-xl font-bold text-gray-900">Employee Directory Access</h1>
        <p className="text-sm text-gray-600">
          Directory management is scoped by role. Administrators manage staff in the Admin Directory, and Team Leaders view team rosters in Team Management.
        </p>
        <div className="pt-2 flex justify-center gap-3">
          {session?.user?.role === 'admin' && (
            <Link href="/admin/employee_list" className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#3b41c5] text-white text-sm font-semibold">
              Go to Admin Directory <ArrowRight className="w-4 h-4" />
            </Link>
          )}
          {session?.user?.role === 'team-leader' && (
            <Link href="/team-leader/teams" className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#3b41c5] text-white text-sm font-semibold">
              Go to Team Roster <ArrowRight className="w-4 h-4" />
            </Link>
          )}
          <Link href="/employee/employee-dashboard" className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-gray-300 text-gray-700 text-sm font-semibold">
            Back to Dashboard
          </Link>
        </div>
      </Card>
    </div>
  )
}
