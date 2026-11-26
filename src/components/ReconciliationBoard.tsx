'use client';

import React, { useEffect, useState } from 'react';
import {
  Camera,
  Eye,
  Link2,
  Plus,
  RefreshCw,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import type { BankTransaction, Receipt, WorkspaceState } from '@/lib/types';

interface ReconciliationBoardProps {
  workspace: WorkspaceState;
  onUpdateWorkspace: (ws: WorkspaceState, toast?: string) => void;
  onError: (msg: string) => void;
  onOpenCamera: () => void;
}

function fmtUsd(cents: number): string {
  return `$${(cents / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function sourceLabel(source: Receipt['source']): string {
  switch (source) {
    case 'camera_pwa':
      return 'Photo scan';
    case 'gmail':
      return 'Gmail';
    case 'outlook':
      return 'Outlook';
    case 'upload':
      return 'Uploaded';
    default:
      return 'Email';
  }
}

function StatusIndicator({
  tone,
  label,
}: {
  tone: 'matched' | 'look' | 'missing';
  label: string;
}) {
  const styles =
    tone === 'matched'
      ? 'text-[#0f6e56]'
      : tone === 'look'
        ? 'text-amber-700'
        : 'text-rose-700';
  const dot =
    tone === 'matched'
      ? 'bg-[#0f6e56]'
      : tone === 'look'
        ? 'bg-amber-600'
        : 'bg-rose-600';

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${styles}`}>
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />
      <span>{label}</span>
    </span>
  );
}

export function ReconciliationBoard({
  workspace,
  onUpdateWorkspace,
  onError,
  onOpenCamera,
}: ReconciliationBoardProps) {
  const [pairingTxId, setPairingTxId] = useState<string | null>(null);
  const [pairingReceiptId, setPairingReceiptId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [inspectedReceipt, setInspectedReceipt] = useState<Receipt | null>(null);
  const [filterMode, setFilterMode] = useState<'all' | 'attention'>('all');

  useEffect(() => {
    if (!inspectedReceipt) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInspectedReceipt(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inspectedReceipt]);

  const receiptMap = new Map(workspace.receipts.map((r) => [r.id, r]));
  const txMap = new Map(workspace.transactions.map((t) => [t.id, t]));

  const attentionCount = workspace.transactions.filter(
    (t) => t.status !== 'reconciled'
  ).length;

  const visibleReceipts =
    filterMode === 'attention'
      ? workspace.receipts.filter((r) => r.status !== 'matched')
      : workspace.receipts;

  const visibleTxs =
    filterMode === 'attention'
      ? workspace.transactions.filter((t) => t.status !== 'reconciled')
      : workspace.transactions;

  const receiptsTotalCents = visibleReceipts.reduce((sum, r) => sum + r.totalCents, 0);
  const txsTotalCents = visibleTxs.reduce((sum, t) => sum + t.amountCents, 0);

  function clearPairing() {
    setPairingTxId(null);
    setPairingReceiptId(null);
  }

  async function runReconcileAction(
    action: 'pair' | 'unpair' | 'auto',
    receiptId?: string,
    transactionId?: string
  ) {
    setBusyAction(`${action}:${receiptId || ''}:${transactionId || ''}`);
    try {
      const res = await fetch('/api/reconcile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, receiptId, transactionId }),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || 'Could not update match.');
      }
      const data = (await res.json()) as { workspace: WorkspaceState };
      clearPairing();
      onUpdateWorkspace(
        data.workspace,
        action === 'pair'
          ? 'Receipt matched to bank transaction'
          : action === 'unpair'
            ? 'Receipt unmatched from bank transaction'
            : 'Checked all receipts against bank transactions'
      );
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : 'Could not update match. Please try again.'
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function simulateCardSwipe() {
    setBusyAction('simulate');
    try {
      const res = await fetch('/api/plaid/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'simulate_swipe' }),
      });
      if (!res.ok) {
        throw new Error('Could not add sample charge.');
      }
      const data = (await res.json()) as {
        workspace: WorkspaceState;
        addedTransaction?: BankTransaction;
      };
      const msg = data.addedTransaction
        ? `Added bank charge: ${data.addedTransaction.merchantName} (${fmtUsd(
            data.addedTransaction.amountCents
          )})`
        : 'Bank transactions refreshed';
      onUpdateWorkspace(data.workspace, msg);
    } catch {
      onError('Could not add a sample charge. Please try again.');
    } finally {
      setBusyAction(null);
    }
  }

  async function deleteReceipt(id: string) {
    setBusyAction(`del:${id}`);
    try {
      const res = await fetch(`/api/receipts?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        throw new Error('Could not remove receipt.');
      }
      const data = (await res.json()) as { workspace: WorkspaceState };
      if (inspectedReceipt?.id === id) setInspectedReceipt(null);
      if (pairingReceiptId === id) setPairingReceiptId(null);
      onUpdateWorkspace(data.workspace, 'Receipt removed');
    } catch {
      onError('Could not remove receipt. Please try again.');
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      {/* Ledger Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 bg-slate-50/70 px-4 py-2.5">
        <div
          className="inline-flex rounded-md border border-slate-200 bg-white p-0.5"
          role="group"
          aria-label="Filter ledger rows"
        >
          <button
            type="button"
            onClick={() => setFilterMode('all')}
            className={`rounded px-3 py-1 text-xs font-medium transition ${
              filterMode === 'all'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            All ({workspace.transactions.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('attention')}
            className={`rounded px-3 py-1 text-xs font-medium transition ${
              filterMode === 'attention'
                ? 'bg-amber-700 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            To match ({attentionCount})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={simulateCardSwipe}
            disabled={busyAction !== null}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5 text-[#0f6e56]" />
            Add sample charge
          </button>
          <button
            type="button"
            onClick={() => runReconcileAction('auto')}
            disabled={busyAction !== null}
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-slate-800 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${busyAction === 'auto::' ? 'animate-spin' : ''}`}
            />
            Auto-match
          </button>
        </div>
      </div>

      {/* Active Manual Pairing Rail */}
      {(pairingTxId || pairingReceiptId) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blue-200 bg-blue-50 px-4 py-2.5 text-xs text-blue-950">
          <span className="font-medium">
            {pairingTxId
              ? 'Select a receipt on the left column to match with the chosen bank transaction.'
              : 'Select a bank transaction on the right column to match with the chosen receipt.'}
          </span>
          <button
            type="button"
            onClick={clearPairing}
            className="inline-flex shrink-0 items-center gap-1 rounded border border-blue-300 bg-white px-2.5 py-1 text-xs font-medium text-blue-900 hover:bg-blue-100"
          >
            <X className="h-3.5 w-3.5" />
            Cancel
          </button>
        </div>
      )}

      {/* Two-Column Hairline Reconciliation Ledger */}
      <div className="grid grid-cols-1 divide-y divide-slate-200 lg:grid-cols-2 lg:divide-x lg:divide-y-0">
        {/* Left Column: Receipts */}
        <section aria-label="Receipts ledger">
          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/40 px-4 py-2.5">
            <div className="flex items-baseline gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Receipts</h2>
              <span className="text-xs text-slate-500 tabular-nums">
                {visibleReceipts.length}
              </span>
            </div>
            <div className="font-mono text-xs font-medium text-slate-700 tabular-nums">
              {fmtUsd(receiptsTotalCents)}
            </div>
          </div>

          {visibleReceipts.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-medium text-slate-800">
                {filterMode === 'attention'
                  ? 'All receipts are matched'
                  : 'No receipts yet'}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {filterMode === 'attention'
                  ? 'Switch back to All to view your matched receipts.'
                  : 'Use Scan or upload a receipt above to add your first one.'}
              </p>
              {filterMode === 'all' && (
                <button
                  type="button"
                  onClick={onOpenCamera}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-[#0f6e56] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#0b5643]"
                >
                  <Camera className="h-3.5 w-3.5" />
                  Scan or upload a receipt
                </button>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-slate-200/80">
              {visibleReceipts.map((rcpt) => {
                const matchedTx = rcpt.matchedTransactionId
                  ? txMap.get(rcpt.matchedTransactionId)
                  : undefined;
                const isPickingThisReceipt = pairingReceiptId === rcpt.id;

                return (
                  <li
                    key={rcpt.id}
                    className={`px-4 py-3 transition-colors ${
                      isPickingThisReceipt
                        ? 'bg-blue-50/70'
                        : pairingTxId
                          ? 'bg-white hover:bg-blue-50/40'
                          : 'bg-white hover:bg-slate-50/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                          <h3 className="truncate text-sm font-semibold text-slate-900">
                            {rcpt.merchant}
                          </h3>
                          {rcpt.status === 'matched' ? (
                            <StatusIndicator tone="matched" label="Matched" />
                          ) : (
                            <StatusIndicator tone="look" label="Needs a look" />
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
                          <span className="font-mono tabular-nums">{rcpt.date}</span>
                          <span>{rcpt.category}</span>
                          <span>{sourceLabel(rcpt.source)}</span>
                          {rcpt.lineItems.length > 0 && (
                            <span className="tabular-nums">
                              {rcpt.lineItems.length}{' '}
                              {rcpt.lineItems.length === 1 ? 'item' : 'items'}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                          {fmtUsd(rcpt.totalCents)}
                        </div>
                        {rcpt.cardLast4 && (
                          <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                            Card {rcpt.cardLast4}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-xs text-slate-600">
                        {matchedTx
                          ? `Matched to ${matchedTx.accountName} (${matchedTx.accountMask})`
                          : 'Not linked to a bank transaction yet'}
                      </span>

                      <div className="flex items-center gap-1.5">
                        {pairingTxId && (
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => runReconcileAction('pair', rcpt.id, pairingTxId)}
                            className="rounded bg-blue-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
                          >
                            Match here
                          </button>
                        )}
                        {!matchedTx && !pairingTxId && (
                          <button
                            type="button"
                            onClick={() => {
                              setPairingTxId(null);
                              setPairingReceiptId(isPickingThisReceipt ? null : rcpt.id);
                            }}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:border-blue-400 hover:text-blue-700"
                          >
                            <Link2 className="h-3 w-3" />
                            {isPickingThisReceipt ? 'Cancel' : 'Match'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setInspectedReceipt(rcpt)}
                          className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Eye className="h-3 w-3" />
                          Details
                        </button>
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => deleteReceipt(rcpt.id)}
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"
                          title="Delete receipt"
                          aria-label={`Delete ${rcpt.merchant} receipt`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Right Column: Bank Transactions */}
        <section aria-label="Bank transactions ledger">
          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/40 px-4 py-2.5">
            <div className="flex items-baseline gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                Bank transactions
              </h2>
              <span className="text-xs text-slate-500 tabular-nums">
                {visibleTxs.length}
              </span>
            </div>
            <div className="font-mono text-xs font-medium text-slate-700 tabular-nums">
              {fmtUsd(txsTotalCents)}
            </div>
          </div>

          {visibleTxs.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-medium text-slate-800">
                Every bank transaction has a receipt
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Your ledger is completely reconciled. Switch to All to review everything.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-200/80">
              {visibleTxs.map((tx) => {
                const matched = tx.matchedReceiptId
                  ? receiptMap.get(tx.matchedReceiptId)
                  : undefined;
                const isPickingThisTx = pairingTxId === tx.id;

                return (
                  <li
                    key={tx.id}
                    className={`px-4 py-3 transition-colors ${
                      isPickingThisTx
                        ? 'bg-blue-50/70'
                        : pairingReceiptId
                          ? 'bg-white hover:bg-blue-50/40'
                          : tx.status === 'missing_receipt'
                            ? 'bg-rose-50/25 hover:bg-rose-50/45'
                            : tx.status === 'needs_review'
                              ? 'bg-amber-50/25 hover:bg-amber-50/45'
                              : 'bg-white hover:bg-slate-50/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                          <h3 className="truncate text-sm font-semibold text-slate-900">
                            {tx.merchantName}
                          </h3>
                          {tx.status === 'reconciled' && (
                            <StatusIndicator tone="matched" label="Matched" />
                          )}
                          {tx.status === 'needs_review' && (
                            <StatusIndicator tone="look" label="Needs a look" />
                          )}
                          {tx.status === 'missing_receipt' && (
                            <StatusIndicator tone="missing" label="Missing receipt" />
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
                          <span className="font-mono tabular-nums">{tx.date}</span>
                          <span>{tx.accountName}</span>
                          {tx.pending && (
                            <span className="text-slate-600">Pending</span>
                          )}
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                          {fmtUsd(tx.amountCents)}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                          Card {tx.accountMask}
                        </div>
                      </div>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="text-xs text-slate-600">
                        {matched ? (
                          <span>
                            Paired with{' '}
                            <strong className="font-medium text-slate-900">
                              {matched.merchant}
                            </strong>{' '}
                            <span className="font-mono tabular-nums">
                              ({fmtUsd(matched.totalCents)})
                            </span>
                            {matched.totalCents !== tx.amountCents && tx.pending
                              ? ' — includes tip'
                              : ''}
                          </span>
                        ) : (
                          <span className="text-slate-500">No receipt attached</span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {pairingReceiptId && (
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() =>
                              runReconcileAction('pair', pairingReceiptId, tx.id)
                            }
                            className="rounded bg-blue-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
                          >
                            Match here
                          </button>
                        )}
                        {tx.status === 'needs_review' && matched && (
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => runReconcileAction('pair', matched.id, tx.id)}
                            className="rounded bg-[#0f6e56] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#0b5643] disabled:opacity-50"
                          >
                            Confirm match
                          </button>
                        )}
                        {matched ? (
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => runReconcileAction('unpair', matched.id)}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                          >
                            <Unlink className="h-3 w-3" />
                            Unmatch
                          </button>
                        ) : (
                          !pairingReceiptId && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setPairingReceiptId(null);
                                  setPairingTxId(isPickingThisTx ? null : tx.id);
                                }}
                                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:border-blue-400 hover:text-blue-700"
                              >
                                <Link2 className="h-3 w-3" />
                                {isPickingThisTx ? 'Cancel' : 'Match existing'}
                              </button>
                              <button
                                type="button"
                                onClick={onOpenCamera}
                                className="inline-flex items-center gap-1 rounded border border-[#0f6e56]/25 bg-emerald-50/70 px-2 py-1 text-xs font-medium text-[#0f6e56] hover:bg-emerald-100/80"
                              >
                                <Camera className="h-3 w-3" />
                                Add receipt
                              </button>
                            </>
                          )
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Quiet Connected Accounts Ledger Footer */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-slate-200 bg-slate-50/60 px-4 py-2.5 text-xs text-slate-600">
        <span className="font-medium text-slate-800">Connected accounts</span>
        {workspace.accounts.map((acc) => (
          <span key={acc.id} className="inline-flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-[#0f6e56]" />
            <span>{acc.name}</span>
            <span className="font-mono text-slate-500 tabular-nums">{acc.mask}</span>
          </span>
        ))}
      </div>

      {/* Receipt Details Sheet */}
      {inspectedReceipt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="receipt-details-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs overscroll-contain"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInspectedReceipt(null);
          }}
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h3
                  id="receipt-details-title"
                  className="text-base font-semibold text-slate-900"
                >
                  {inspectedReceipt.merchant}
                </h3>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
                  <span className="font-mono tabular-nums">{inspectedReceipt.date}</span>
                  <span>{inspectedReceipt.category}</span>
                  {inspectedReceipt.cardLast4 && (
                    <span className="font-mono tabular-nums">
                      Card {inspectedReceipt.cardLast4}
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectedReceipt(null)}
                aria-label="Close receipt details"
                className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              {inspectedReceipt.imagePath && (
                <div className="overflow-hidden rounded-md border border-slate-200 bg-[#f6f8fa] p-2">
                  <img
                    src={inspectedReceipt.imagePath}
                    alt={inspectedReceipt.merchant}
                    className="mx-auto max-h-60 rounded object-contain"
                  />
                </div>
              )}

              <div className="overflow-hidden rounded-md border border-slate-200">
                <div className="divide-y divide-slate-200/80 bg-white text-xs">
                  {inspectedReceipt.lineItems.length > 0 ? (
                    inspectedReceipt.lineItems.map((li) => (
                      <div
                        key={li.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2 text-slate-700"
                      >
                        <span>
                          {li.quantity}× {li.description}
                        </span>
                        <span className="font-mono tabular-nums text-slate-900">
                          {fmtUsd(li.totalCents)}
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="px-3.5 py-2 text-slate-500">
                      Single-total receipt
                    </div>
                  )}
                </div>
                <div className="space-y-1.5 border-t border-slate-200 bg-slate-50/70 px-3.5 py-3 text-xs text-slate-600">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span className="font-mono tabular-nums">
                      {fmtUsd(inspectedReceipt.subtotalCents)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Tax</span>
                    <span className="font-mono tabular-nums">
                      {fmtUsd(inspectedReceipt.taxCents)}
                    </span>
                  </div>
                  {inspectedReceipt.tipCents > 0 && (
                    <div className="flex justify-between">
                      <span>Tip</span>
                      <span className="font-mono tabular-nums">
                        {fmtUsd(inspectedReceipt.tipCents)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-semibold text-slate-900">
                    <span>Total</span>
                    <span className="font-mono tabular-nums">
                      {fmtUsd(inspectedReceipt.totalCents)}
                    </span>
                  </div>
                </div>
              </div>

              {inspectedReceipt.rawText && (
                <details className="rounded-md border border-slate-200 bg-slate-50/50">
                  <summary className="cursor-pointer px-3.5 py-2 text-xs font-medium text-slate-700">
                    Extracted receipt text
                  </summary>
                  <div className="border-t border-slate-200 px-3.5 py-3 font-mono text-xs whitespace-pre-wrap text-slate-700">
                    {inspectedReceipt.rawText}
                  </div>
                </details>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
