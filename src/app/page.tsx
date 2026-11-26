'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Download,
  Loader2,
  Receipt as ReceiptIcon,
  RotateCcw,
  Smartphone,
} from 'lucide-react';
import { CameraCaptureModal } from '@/components/CameraCaptureModal';
import { InboxAndAccountingPanel } from '@/components/InboxAndAccountingPanel';
import { PricingAndSwitcherBanner } from '@/components/PricingAndSwitcherBanner';
import { ReconciliationBoard } from '@/components/ReconciliationBoard';
import type { WorkspaceState } from '@/lib/types';

type TabKey = 'reconcile' | 'inbox';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function fmtUsd(cents: number): string {
  return `$${(cents / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function HomePage() {
  const [workspace, setWorkspace] = useState<WorkspaceState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('reconcile');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [toast, setToast] = useState<{ text: string; tone: 'success' | 'error' } | null>(
    null
  );
  const [resetting, setResetting] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(
    null
  );
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((text: string, tone: 'success' | 'error' = 'success') => {
    setToast({ text, tone });
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 4000);
  }, []);

  const fetchWorkspace = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/workspace', { cache: 'no-store', signal });
      if (!res.ok) {
        throw new Error('Could not load your bookkeeping ledger.');
      }
      const data = (await res.json()) as WorkspaceState;
      setWorkspace(data);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Could not load your bookkeeping ledger.'
      );
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchWorkspace(controller.signal);

    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => {
      controller.abort();
      window.removeEventListener('beforeinstallprompt', handler);
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, [fetchWorkspace]);

  function handleUpdateWorkspace(next: WorkspaceState, message?: string) {
    setWorkspace(next);
    if (message) {
      showToast(message, 'success');
    }
  }

  async function handleResetDemo() {
    setResetting(true);
    try {
      const res = await fetch('/api/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reset' }),
      });
      if (!res.ok) {
        throw new Error('Could not reset sample data.');
      }
      const fresh = (await res.json()) as WorkspaceState;
      handleUpdateWorkspace(fresh, 'Sample ledger reset');
    } catch {
      showToast('Could not reset sample data. Please try again.', 'error');
    } finally {
      setResetting(false);
    }
  }

  async function triggerInstallPwa() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f6f8fa] px-4">
        <div className="flex flex-col items-center gap-3 text-slate-600">
          <Loader2 className="h-6 w-6 animate-spin text-[#0f6e56]" />
          <p className="text-sm font-medium">Opening your ledger...</p>
        </div>
      </main>
    );
  }

  if (loadError || !workspace) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f6f8fa] px-4">
        <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 text-center">
          <AlertCircle className="mx-auto h-7 w-7 text-rose-600" />
          <h1 className="mt-3 text-base font-semibold text-slate-900">
            Could not open SnapLedger
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {loadError || 'Check your connection and try again.'}
          </p>
          <button
            type="button"
            onClick={() => fetchWorkspace()}
            className="mt-4 inline-flex items-center gap-2 rounded-md bg-[#0f6e56] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#0b5643]"
          >
            Try again
          </button>
        </div>
      </main>
    );
  }

  const matchedTxs = workspace.transactions.filter((t) => t.status === 'reconciled');
  const needsLookTxs = workspace.transactions.filter((t) => t.status === 'needs_review');
  const missingTxs = workspace.transactions.filter((t) => t.status === 'missing_receipt');

  const matchedCents = matchedTxs.reduce((sum, t) => sum + t.amountCents, 0);
  const missingCents = missingTxs.reduce((sum, t) => sum + t.amountCents, 0);

  return (
    <div className="min-h-screen bg-[#f6f8fa] pb-24 sm:pb-12">
      {/* Top Ledger Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#0f6e56] text-white">
              <ReceiptIcon className="h-4 w-4" />
            </div>
            <div className="flex min-w-0 items-baseline gap-3">
              <span className="text-base font-semibold tracking-tight text-slate-900">
                SnapLedger
              </span>
              <span
                className="hidden h-3.5 w-px bg-slate-200 sm:inline-block"
                aria-hidden="true"
              />
              <span className="hidden truncate text-xs text-slate-500 sm:inline">
                {workspace.businessName}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {installPrompt && (
              <button
                type="button"
                onClick={triggerInstallPwa}
                className="hidden items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 sm:inline-flex"
              >
                <Smartphone className="h-3.5 w-3.5 text-[#0f6e56]" />
                Install app
              </button>
            )}

            <button
              type="button"
              onClick={handleResetDemo}
              disabled={resetting}
              title="Reset sample data"
              aria-label="Reset sample data"
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
            >
              <RotateCcw className={`h-3.5 w-3.5 ${resetting ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Reset sample</span>
            </button>
          </div>
        </div>
      </header>

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed right-4 top-16 z-40 max-w-sm rounded-md border px-4 py-3 text-sm font-medium shadow-md ${
            toast.tone === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-900'
              : 'border-emerald-200 bg-white text-slate-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {toast.tone === 'error' ? (
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0f6e56]" />
            )}
            <span>{toast.text}</span>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-6xl space-y-4 px-3.5 pt-4 sm:space-y-5 sm:px-6 sm:pt-5">
        {/* Unified Ledger Lead & Summary Strip */}
        <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="flex flex-col gap-3.5 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-4">
            <div className="min-w-0 max-w-2xl">
              <h1 className="text-lg font-semibold tracking-tight text-slate-900 sm:text-2xl">
                Receipt &amp; bank reconciliation
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                Snap a photo of a receipt and we match it to your bank transactions —
                free.
              </p>
            </div>

            <div className="shrink-0">
              <button
                type="button"
                onClick={() => setCameraOpen(true)}
                className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-[#0f6e56] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#0b5643] sm:w-auto"
              >
                <Camera className="h-4 w-4" />
                <span>Scan or upload a receipt</span>
              </button>
            </div>
          </div>

          {/* Crisp Hairline-Divided Summary Strip */}
          <div className="grid grid-cols-2 divide-x divide-y divide-slate-200 border-t border-slate-200 bg-slate-50/40 sm:grid-cols-4 sm:divide-y-0">
            <div className="min-w-0 px-3.5 py-3 sm:px-5 sm:py-3.5">
              <div className="text-xs text-slate-500">Matched</div>
              <div className="mt-0.5 font-mono text-base font-semibold text-slate-900 tabular-nums sm:text-lg">
                {matchedTxs.length} / {workspace.transactions.length}
              </div>
              <div className="mt-0.5 font-mono text-xs text-[#0f6e56] tabular-nums">
                {fmtUsd(matchedCents)} verified
              </div>
            </div>

            <div className="min-w-0 px-3.5 py-3 sm:px-5 sm:py-3.5">
              <div className="text-xs text-slate-500">Needs a look</div>
              <div className="mt-0.5 font-mono text-base font-semibold text-slate-900 tabular-nums sm:text-lg">
                {needsLookTxs.length}
              </div>
              <div className="mt-0.5 text-xs text-slate-500">
                {needsLookTxs.length === 0
                  ? 'All pairs confirmed'
                  : 'Review suggested match'}
              </div>
            </div>

            <div className="min-w-0 px-3.5 py-3 sm:px-5 sm:py-3.5">
              <div className="text-xs text-slate-500">Missing receipt</div>
              <div className="mt-0.5 font-mono text-base font-semibold text-slate-900 tabular-nums sm:text-lg">
                {missingTxs.length}
              </div>
              <div className="mt-0.5 font-mono text-xs text-rose-700 tabular-nums">
                {missingTxs.length === 0
                  ? 'Everything backed'
                  : `${fmtUsd(missingCents)} unmatched`}
              </div>
            </div>

            <div className="min-w-0 px-3.5 py-3 sm:px-5 sm:py-3.5">
              <div className="text-xs text-slate-500">Plan</div>
              <div className="mt-0.5 flex flex-wrap items-baseline gap-1.5">
                <span className="font-mono text-base font-semibold text-[#0f6e56] tabular-nums sm:text-lg">
                  $0
                </span>
                <span className="text-xs font-medium text-[#0f6e56]">
                  Free forever
                </span>
              </div>
              <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
                {workspace.billing.documentsProcessedThisMonth} scanned, unlimited
              </div>
            </div>
          </div>
        </section>

        {/* Clean 2-Section Ledger Navigation */}
        <nav
          aria-label="Workspace sections"
          className="flex items-center gap-6 border-b border-slate-200"
        >
          {(
            [
              { id: 'reconcile' as const, label: 'Receipts & bank' },
              { id: 'inbox' as const, label: 'Import & export' },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`-mb-px border-b-2 pb-2.5 text-sm font-medium transition ${
                  active
                    ? 'border-[#0f6e56] text-slate-900'
                    : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Active Section */}
        {activeTab === 'reconcile' && (
          <ReconciliationBoard
            workspace={workspace}
            onUpdateWorkspace={handleUpdateWorkspace}
            onError={(msg) => showToast(msg, 'error')}
            onOpenCamera={() => setCameraOpen(true)}
          />
        )}

        {activeTab === 'inbox' && (
          <InboxAndAccountingPanel
            workspace={workspace}
            onUpdateWorkspace={handleUpdateWorkspace}
            onError={(msg) => showToast(msg, 'error')}
          />
        )}

        {/* Quiet Always-Free Comparison Ledger */}
        <PricingAndSwitcherBanner workspace={workspace} />
      </main>

      {/* Mobile Bottom Navigation */}
      <div className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-4 pt-2 backdrop-blur sm:hidden">
        <div className="flex items-center justify-around">
          <button
            type="button"
            onClick={() => setActiveTab('reconcile')}
            className={`flex flex-col items-center gap-1 px-3 py-1 text-xs font-medium ${
              activeTab === 'reconcile' ? 'text-[#0f6e56]' : 'text-slate-500'
            }`}
          >
            <ReceiptIcon className="h-5 w-5" />
            Receipts &amp; bank
          </button>

          <button
            type="button"
            onClick={() => setCameraOpen(true)}
            className="-mt-6 flex h-13 w-13 items-center justify-center rounded-full bg-[#0f6e56] text-white shadow-md"
            aria-label="Scan or upload a receipt"
          >
            <Camera className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('inbox')}
            className={`flex flex-col items-center gap-1 px-3 py-1 text-xs font-medium ${
              activeTab === 'inbox' ? 'text-[#0f6e56]' : 'text-slate-500'
            }`}
          >
            <Download className="h-5 w-5" />
            Import &amp; export
          </button>
        </div>
      </div>

      {/* Receipt Scan & Upload Modal */}
      <CameraCaptureModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCaptured={handleUpdateWorkspace}
      />
    </div>
  );
}
