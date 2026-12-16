'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useSearchParams } from 'next/navigation';
import { ChevronLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const initialToken = searchParams.get('token') || '';

  const [token, setToken] = useState(initialToken);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    try {
      setPending(true);
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error || 'Password reset failed.');
      } else {
        setSuccess(body.message || 'Password reset completed.');
        setPassword('');
        setConfirmPassword('');
      }
    } catch {
      setError('Network error while resetting password.');
    } finally {
      setPending(false);
    }
  };

  return (
    <form className="space-y-4" onSubmit={handleSubmit}>
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800" role="alert">
          {error}
        </div>
      )}
      {success && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800" role="status">
          {success}
        </div>
      )}

      <div>
        <label htmlFor="reset-token" className="block text-xs font-medium text-slate-700 mb-1">
          Reset Token
        </label>
        <Input
          id="reset-token"
          type="text"
          disabled={pending}
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="Paste reset token from your email"
          required
          className="h-11 bg-white text-slate-900 border-gray-300"
        />
      </div>

      <div>
        <label htmlFor="new-password" className="block text-xs font-medium text-slate-700 mb-1">
          New Password
        </label>
        <Input
          id="new-password"
          type="password"
          disabled={pending}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Minimum 8 chars (upper, lower, number)"
          required
          className="h-11 bg-white text-slate-900 border-gray-300"
        />
      </div>

      <div>
        <label htmlFor="confirm-password" className="block text-xs font-medium text-slate-700 mb-1">
          Confirm New Password
        </label>
        <Input
          id="confirm-password"
          type="password"
          disabled={pending}
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          placeholder="Repeat new password"
          required
          className="h-11 bg-white text-slate-900 border-gray-300"
        />
      </div>

      <Button
        type="submit"
        disabled={pending}
        className="w-full h-11 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold"
      >
        {pending ? 'Updating Password...' : 'Reset Password'}
      </Button>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="relative min-h-screen bg-[url('/image/astuget1.jpg')] bg-cover bg-center bg-no-repeat">
      <div className="absolute inset-0 bg-gradient-to-b from-black/80 via-black/40 to-black/80 z-0" />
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
            <div className="text-center space-y-1.5 mb-4">
              <h2 className="text-[22px] font-bold text-[#0f172a] tracking-tight">Set New Password</h2>
              <p className="text-[#64748b] text-sm">
                Enter your one-time reset token and choose a strong password.
              </p>
            </div>

            <Suspense fallback={<div className="text-sm text-center text-slate-500">Loading reset form...</div>}>
              <ResetPasswordForm />
            </Suspense>

            <Separator className="my-4" />
            <div className="text-center">
              <Link
                href="/auth/login"
                className="inline-flex items-center text-sm font-medium text-indigo-600 hover:underline"
              >
                <ChevronLeft className="w-4 h-4 mr-1" />
                Back to Sign In
              </Link>
            </div>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
