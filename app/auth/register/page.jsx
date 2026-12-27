'use client'

import { Button } from '@/components/ui/button'
import {
  Card,
  CardHeader,
  CardContent,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { ChevronLeft } from 'lucide-react'

export default function Register() {
  const [form, setForm] = useState({ 
    firstName: '', 
    lastName: '', 
    email: '', 
    password: '',
    confirmPassword: ''
  })
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const router = useRouter()

  const handleSubmit = async (e) => {
    e.preventDefault()
    setPending(true)
    setError('')
    
    if (form.password !== form.confirmPassword) {
      setError('Passwords do not match')
      setPending(false)
      return
    }

    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firstName: form.firstName,
          lastName: form.lastName,
          email: form.email,
          password: form.password,
          role: 'employee' // Default to employee
        }),
      })

      const data = await res.json()

      if (!res.ok) {
        setError(data.error || 'Registration failed')
      } else {
        setSuccess(true)
        setTimeout(() => {
          router.push('/auth/login')
        }, 3000)
      }
    } catch (err) {
      setError('An error occurred during registration')
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="relative min-h-screen bg-[url('/image/astuget1.jpg')] bg-cover bg-center bg-no-repeat">
      {/* Overlay */}
      <div className="absolute inset-0 bg-gradient-to-b from-black/80 via-black/40 to-black/80 z-0" />
      
      {/* Main Content - Centered */}
      <main className="relative z-10 flex items-center justify-center min-h-screen px-4 py-8">
        <Card className="w-full max-w-md p-6 sm:p-8 shadow-xl backdrop-blur-md bg-white/95 rounded-xl border border-gray-200">
          <CardHeader className="space-y-4 pb-6 border-b border-gray-100 mb-6">
            <div className="flex flex-col items-center justify-center space-y-3">
              <Image
                src="/image/astuLogo.png"
                alt="ASTU Logo"
                width={70}
                height={70}
                className="rounded-full shadow-md"
              />
              <h1 className="text-xl font-bold text-gray-800 text-center uppercase tracking-wide">
                ASTU Staff Performance Evaluator
              </h1>
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="animate-in fade-in slide-in-from-right-4 duration-300">
              <Link 
                href="/auth/login"
                className="mb-6 inline-flex items-center text-sm font-medium text-gray-500 hover:text-indigo-600 transition-colors"
              >
                <ChevronLeft className="w-4 h-4 mr-1" /> Back to login
              </Link>
              
              <div className="text-left space-y-1.5 mb-6">
                <h2 className="text-[26px] font-bold text-[#0f172a] tracking-tight">Create Account</h2>
                <p className="text-[#64748b] text-[15px]">Register to access your employee portal.</p>
              </div>

              {error && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm mb-4">
                  {error}
                </div>
              )}

              {success && (
                <div className="p-3 bg-green-50 border border-green-200 text-green-700 rounded-lg text-sm mb-4">
                  Registration successful! Your account is pending admin approval. Redirecting...
                </div>
              )}

              <form className="space-y-4" onSubmit={handleSubmit}>
                <div className="grid grid-cols-2 gap-4">
                  <div className="relative">
                    <Input
                      id="register-first-name"
                      type="text"
                      name="firstName"
                      disabled={pending || success}
                      value={form.firstName}
                      onChange={(e) => setForm({ ...form, firstName: e.target.value })}
                      placeholder=" "
                      className="peer h-12 px-5 bg-gray-50 border-gray-300 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 rounded-full transition-all"
                      required
                    />
                    <label
                      htmlFor="register-first-name"
                      className="absolute left-4 -top-2.5 bg-white px-1 text-slate-600 text-sm transition-all peer-placeholder-shown:top-3 peer-placeholder-shown:text-slate-600 peer-placeholder-shown:text-base peer-focus:-top-2.5 peer-focus:text-indigo-700 peer-focus:text-sm"
                    >
                      First Name
                    </label>
                  </div>
                  <div className="relative">
                    <Input
                      id="register-last-name"
                      type="text"
                      name="lastName"
                      disabled={pending || success}
                      value={form.lastName}
                      onChange={(e) => setForm({ ...form, lastName: e.target.value })}
                      placeholder=" "
                      className="peer h-12 px-5 bg-gray-50 border-gray-300 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 rounded-full transition-all"
                      required
                    />
                    <label
                      htmlFor="register-last-name"
                      className="absolute left-4 -top-2.5 bg-white px-1 text-slate-600 text-sm transition-all peer-placeholder-shown:top-3 peer-placeholder-shown:text-slate-600 peer-placeholder-shown:text-base peer-focus:-top-2.5 peer-focus:text-indigo-700 peer-focus:text-sm"
                    >
                      Last Name
                    </label>
                  </div>
                </div>

                <div className="relative">
                  <Input
                    id="register-email"
                    type="email"
                    name="email"
                    disabled={pending || success}
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    placeholder=" "
                    className="peer h-12 px-5 bg-gray-50 border-gray-300 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 rounded-full transition-all"
                    required
                  />
                  <label
                    htmlFor="register-email"
                    className="absolute left-4 -top-2.5 bg-white px-1 text-slate-600 text-sm transition-all peer-placeholder-shown:top-3 peer-placeholder-shown:text-slate-600 peer-placeholder-shown:text-base peer-focus:-top-2.5 peer-focus:text-indigo-700 peer-focus:text-sm"
                  >
                    Email Address
                  </label>
                </div>

                <div className="relative">
                  <Input
                    id="register-password"
                    type="password"
                    name="password"
                    disabled={pending || success}
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    placeholder=" "
                    className="peer h-12 px-5 bg-gray-50 border-gray-300 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 rounded-full transition-all"
                    required
                  />
                  <label
                    htmlFor="register-password"
                    className="absolute left-4 -top-2.5 bg-white px-1 text-slate-600 text-sm transition-all peer-placeholder-shown:top-3 peer-placeholder-shown:text-slate-600 peer-placeholder-shown:text-base peer-focus:-top-2.5 peer-focus:text-indigo-700 peer-focus:text-sm"
                  >
                    Password
                  </label>
                </div>

                <div className="relative">
                  <Input
                    id="register-confirm-password"
                    type="password"
                    name="confirmPassword"
                    disabled={pending || success}
                    value={form.confirmPassword}
                    onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
                    placeholder=" "
                    className="peer h-12 px-5 bg-gray-50 border-gray-300 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 rounded-full transition-all"
                    required
                  />
                  <label
                    htmlFor="register-confirm-password"
                    className="absolute left-4 -top-2.5 bg-white px-1 text-slate-600 text-sm transition-all peer-placeholder-shown:top-3 peer-placeholder-shown:text-slate-600 peer-placeholder-shown:text-base peer-focus:-top-2.5 peer-focus:text-indigo-700 peer-focus:text-sm"
                  >
                    Confirm Password
                  </label>
                </div>

                <Button
                  type="submit"
                  disabled={pending || success}
                  className="w-full h-12 bg-indigo-600 hover:bg-indigo-700 text-white font-medium rounded-full transition-colors shadow-md mt-4"
                >
                  {pending ? (
                    <span className="flex items-center justify-center">
                      <svg className="animate-spin -ml-1 mr-2 h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg>
                      Registering...
                    </span>
                  ) : "Create Account"}
                </Button>
              </form>
            </div>
          </CardContent>
        </Card>
      </main>
    </div>
  )
}
