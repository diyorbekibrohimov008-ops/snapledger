'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  Loader2,
  Mail,
  RefreshCw,
  Send,
} from 'lucide-react';
import type { WorkspaceState } from '@/lib/types';

interface InboxAndAccountingPanelProps {
  workspace: WorkspaceState;
  onUpdateWorkspace: (ws: WorkspaceState, toast?: string) => void;
  onError: (msg: string) => void;
}

const SAMPLE_FORWARD_EMAIL = `From: billing@figma.com
Subject: Your Figma invoice for November 2026
Date: 2026-11-11

Figma Organization
Design Seats (3 x $15.00)    $45.00
Sales Tax                     $0.00
Total Charged: $45.00
Paid with Amex ending in 1008`;

export function InboxAndAccountingPanel({
  workspace,
  onUpdateWorkspace,
  onError,
}: InboxAndAccountingPanelProps) {
  const [syncingInbox, setSyncingInbox] = useState(false);
  const [parsingEmail, setParsingEmail] = useState(false);
  const [emailRaw, setEmailRaw] = useState(SAMPLE_FORWARD_EMAIL);
  const [copiedForward, setCopiedForward] = useState(false);
  const [togglingProvider, setTogglingProvider] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  async function handleSyncInboxes() {
    setSyncingInbox(true);
    try {
      const res = await fetch('/api/inbox/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'sync' }),
      });
      if (!res.ok) {
        throw new Error('Could not check email inboxes.');
      }
      const data = (await res.json()) as {
        addedCount: number;
        workspace: WorkspaceState;
      };
      onUpdateWorkspace(
        data.workspace,
        data.addedCount > 0
          ? `Imported ${data.addedCount} new ${
              data.addedCount === 1 ? 'receipt' : 'receipts'
            } from email`
          : 'Email inboxes are already up to date'
      );
    } catch {
      onError('Could not check connected email inboxes. Please try again.');
    } finally {
      setSyncingInbox(false);
    }
  }

  async function handleParseEmail(e: React.FormEvent) {
    e.preventDefault();
    if (!emailRaw.trim()) return;
    setParsingEmail(true);
    try {
      const res = await fetch('/api/inbox/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'parse',
          emailRaw,
          source: 'forward_email',
        }),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || 'Could not read that email.');
      }
      const data = (await res.json()) as {
        workspace: WorkspaceState;
        addedReceipts?: Array<{ merchant: string; totalCents: number }>;
      };
      const first = data.addedReceipts?.[0];
      onUpdateWorkspace(
        data.workspace,
        first
          ? `Imported ${first.merchant} ($${(first.totalCents / 100).toFixed(2)}) from email`
          : 'Email receipt imported'
      );
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : 'Could not import that email receipt. Please try again.'
      );
    } finally {
      setParsingEmail(false);
    }
  }

  async function toggleAccounting(provider: 'quickbooks' | 'xero') {
    setTogglingProvider(provider);
    try {
      const res = await fetch('/api/billing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ toggleAccounting: provider }),
      });
      if (!res.ok) {
        throw new Error('Could not update accounting connection.');
      }
      const data = (await res.json()) as { workspace: WorkspaceState };
      const label = provider === 'quickbooks' ? 'QuickBooks Online' : 'Xero';
      onUpdateWorkspace(data.workspace, `Updated ${label} connection`);
    } catch {
      onError('Could not update accounting connection. Please try again.');
    } finally {
      setTogglingProvider(null);
    }
  }

  async function copyForwardAddress() {
    try {
      await navigator.clipboard?.writeText(workspace.forwardingAddress);
      setCopiedForward(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopiedForward(false);
        copyTimerRef.current = null;
      }, 1800);
    } catch {
      onError('Could not copy address automatically. You can select and copy it manually.');
    }
  }

  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      <div className="grid grid-cols-1 divide-y divide-slate-200 lg:grid-cols-2 lg:divide-x lg:divide-y-0">
        {/* Left: Email Receipt Import */}
        <section className="flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/60 px-5 py-3.5">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Email receipt import
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Pull receipts from Gmail and Outlook or forward invoices by email.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSyncInboxes}
              disabled={syncingInbox}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-slate-800 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${syncingInbox ? 'animate-spin' : ''}`}
              />
              {syncingInbox ? 'Checking...' : 'Check inboxes'}
            </button>
          </div>

          <div className="divide-y divide-slate-200/80">
            {workspace.inboxes.map((inb) => (
              <div key={inb.id} className="px-5 py-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Mail className="h-4 w-4 text-slate-500" />
                    <span className="text-sm font-medium text-slate-900">
                      {inb.email}
                    </span>
                    <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] capitalize text-slate-600">
                      {inb.provider}
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-[#0f6e56] tabular-nums">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {inb.syncedCount} imported
                  </span>
                </div>

                <details className="mt-2">
                  <summary className="cursor-pointer text-xs text-slate-500 hover:text-slate-800">
                    Advanced filter rules ({inb.rules.length})
                  </summary>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {inb.rules.map((rule) => (
                      <span
                        key={rule}
                        className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-600"
                      >
                        {rule}
                      </span>
                    ))}
                  </div>
                </details>
              </div>
            ))}
          </div>

          {/* Forwarding Address */}
          <div className="border-t border-slate-200 bg-slate-50/40 px-5 py-4">
            <div className="text-xs font-medium text-slate-800">
              Email forwarding address
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Forward any vendor invoice here to add it to your ledger automatically.
            </p>
            <div className="mt-2.5 flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-3 py-2">
              <code className="truncate font-mono text-xs text-slate-800">
                {workspace.forwardingAddress}
              </code>
              <button
                type="button"
                onClick={copyForwardAddress}
                className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                <Copy className="h-3 w-3" />
                {copiedForward ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>

          {/* Paste Emailed Receipt */}
          <form
            onSubmit={handleParseEmail}
            className="space-y-3 border-t border-slate-200 px-5 py-4"
          >
            <label
              htmlFor="email-invoice-input"
              className="block text-xs font-medium text-slate-800"
            >
              Try importing a pasted email invoice
            </label>
            <textarea
              id="email-invoice-input"
              rows={5}
              value={emailRaw}
              onChange={(e) => setEmailRaw(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white p-3 font-mono text-xs text-slate-800"
            />
            <button
              type="submit"
              disabled={parsingEmail || !emailRaw.trim()}
              className="inline-flex items-center gap-2 rounded-md bg-[#0f6e56] px-4 py-2 text-xs font-medium text-white transition hover:bg-[#0b5643] disabled:opacity-50"
            >
              {parsingEmail ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              Import email receipt
            </button>
          </form>
        </section>

        {/* Right: Accounting Exports */}
        <section className="flex flex-col">
          <div className="border-b border-slate-200 bg-slate-50/60 px-5 py-3.5">
            <h2 className="text-sm font-semibold text-slate-900">
              Accounting exports
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Download spreadsheets formatted for QuickBooks, Xero, or your accountant.
            </p>
          </div>

          <div className="divide-y divide-slate-200/80">
            {workspace.accounting.map((acc) => (
              <div
                key={acc.provider}
                className="flex items-center justify-between gap-3 px-5 py-4"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">
                      {acc.provider === 'quickbooks' ? 'QuickBooks Online' : 'Xero'}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-medium ${
                        acc.connected ? 'text-[#0f6e56]' : 'text-slate-500'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          acc.connected ? 'bg-[#0f6e56]' : 'bg-slate-400'
                        }`}
                      />
                      {acc.connected ? 'Connected' : 'Not connected'}
                    </span>
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    {acc.companyName}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => toggleAccounting(acc.provider)}
                  disabled={togglingProvider === acc.provider}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                    acc.connected
                      ? 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      : 'bg-[#0f6e56] text-white hover:bg-[#0b5643]'
                  }`}
                >
                  {acc.connected ? 'Disconnect' : 'Connect'}
                </button>
              </div>
            ))}
          </div>

          <div className="border-t border-slate-200 bg-slate-50/40 px-5 py-5">
            <div className="text-xs font-medium text-slate-800">
              Download your ledger
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Includes line items, expense categories, and matched bank transaction IDs.
            </p>
            <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <a
                href="/api/export?format=quickbooks"
                className="flex items-center justify-center gap-1.5 rounded-md bg-[#0f6e56] px-3 py-2.5 text-xs font-medium text-white transition hover:bg-[#0b5643]"
              >
                <Download className="h-3.5 w-3.5" />
                QuickBooks CSV
              </a>
              <a
                href="/api/export?format=xero"
                className="flex items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2.5 text-xs font-medium text-slate-800 transition hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5 text-slate-600" />
                Xero CSV
              </a>
              <a
                href="/api/export?format=json"
                className="flex items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2.5 text-xs font-medium text-slate-800 transition hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5 text-slate-600" />
                JSON backup
              </a>
            </div>
          </div>

          <div className="mt-auto border-t border-slate-200 px-5 py-4 text-xs text-slate-500">
            All exports and email imports are unlocked at $0 with no monthly limits.
          </div>
        </section>
      </div>
    </div>
  );
}
