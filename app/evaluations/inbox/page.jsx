'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Bell, CheckCheck, AlertCircle, ArrowRight } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

export default function NotificationsInboxPage() {
  const [items, setItems] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const loadInbox = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setErr('');
    try {
      const res = await fetch('/api/notifications?limit=50');
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to load notifications');
      setItems(Array.isArray(data.items) ? data.items : []);
      setUnreadCount(data.unreadCount || 0);
    } catch (error) {
      setErr(error.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInbox();
  }, [loadInbox]);

  const markRead = async (id) => {
    setErr('');
    try {
      const res = await fetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || 'Failed to update notification');
      }
      await loadInbox({ silent: true });
    } catch (error) {
      setErr(error.message);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-gray-200 pb-4">
        <div>
          <h1 className="text-2xl font-extrabold text-gray-900 flex items-center gap-2">
            <Bell className="w-6 h-6 text-[#3b41c5]" /> Action Inbox & Workflow Alerts
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            In-app notification feed for submitted evaluations, approval steps, revisions, and releases ({unreadCount} unread).
          </p>
        </div>
        {unreadCount > 0 && (
          <Button type="button" variant="outline" size="sm" onClick={() => markRead('all')}>
            <CheckCheck className="w-4 h-4" /> Mark All Read
          </Button>
        )}
      </div>

      {err && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{err}</span>
        </div>
      )}

      <Card className="border-gray-200 bg-white shadow-sm">
        <CardHeader className="border-b border-gray-100 pb-3">
          <CardTitle className="text-base font-bold text-gray-900">Notifications</CardTitle>
        </CardHeader>
        <CardContent className="pt-4">
          {loading ? (
            <div className="py-8 text-center text-sm text-gray-500 animate-pulse">Loading inbox...</div>
          ) : items.length === 0 ? (
            <div className="py-10 text-center text-sm text-gray-500 bg-gray-50 rounded-lg border border-dashed border-gray-200">
              You have no workflow notifications yet.
            </div>
          ) : (
            <div className="space-y-3">
              {items.map((n) => (
                <div
                  key={n._id}
                  className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    n.readAt ? 'border-gray-200 bg-white' : 'border-indigo-200 bg-indigo-50/40'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      {!n.readAt && (
                        <span className="inline-block w-2 h-2 rounded-full bg-[#3b41c5]" aria-label="Unread" />
                      )}
                      <p className="font-bold text-sm text-gray-900">{n.title}</p>
                      <span className="text-[11px] font-mono text-gray-500">{n.type}</span>
                    </div>
                    <p className="text-xs text-gray-700">{n.message}</p>
                    <p className="text-[11px] text-gray-400">
                      {n.createdAt ? new Date(n.createdAt).toLocaleString() : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {!n.readAt && (
                      <Button type="button" variant="outline" size="sm" onClick={() => markRead(n._id)}>
                        Mark Read
                      </Button>
                    )}
                    <Link href={n.link || '/evaluations'}>
                      <Button size="sm" className="bg-[#3b41c5] text-white">
                        Open <ArrowRight className="w-4 h-4" />
                      </Button>
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
