import { NextResponse } from 'next/server';
import { normalizeMerchant, reconcileWorkspace } from '@/lib/matching';
import { extractReceiptWithOptionalAI } from '@/lib/ocr';
import { loadWorkspace, saveReceiptImage, saveWorkspace } from '@/lib/store';
import type { ExpenseCategory, Receipt, ReceiptSource } from '@/lib/types';
import { attachWorkspaceCookie, getOrCreateWorkspaceId } from '@/lib/workspace-cookie';

const ALLOWED_SOURCES = new Set<ReceiptSource>([
  'camera_pwa',
  'gmail',
  'outlook',
  'upload',
  'forward_email',
]);

const ALLOWED_CATEGORIES = new Set<ExpenseCategory>([
  'Software & SaaS',
  'Meals & Coffee',
  'Travel & Rideshare',
  'Office & Hardware',
  'Cloud & Hosting',
  'Utilities & Internet',
  'Other',
]);

export async function POST(req: Request) {
  const { workspaceId, isNew } = await getOrCreateWorkspaceId();
  const state = await loadWorkspace(workspaceId);
  const body = (await req.json().catch(() => ({}))) as {
    rawText?: unknown;
    imageBase64?: unknown;
    source?: unknown;
    autoCropped?: unknown;
    captureTimeMs?: unknown;
    fallbackMerchant?: unknown;
    fallbackAmountCents?: unknown;
    fallbackDate?: unknown;
    fallbackCardLast4?: unknown;
    notes?: unknown;
  };

  const safeRawText =
    typeof body.rawText === 'string' ? body.rawText.slice(0, 20_000).trim() || undefined : undefined;
  const safeImageBase64 =
    typeof body.imageBase64 === 'string' && body.imageBase64.startsWith('data:image/')
      ? body.imageBase64
      : undefined;
  const safeFallbackMerchant =
    typeof body.fallbackMerchant === 'string'
      ? body.fallbackMerchant.trim().slice(0, 120) || undefined
      : undefined;
  const safeFallbackDate =
    typeof body.fallbackDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.fallbackDate.trim())
      ? body.fallbackDate.trim()
      : undefined;
  const safeNotes =
    typeof body.notes === 'string' ? body.notes.trim().slice(0, 1000) || undefined : undefined;

  if (!safeRawText && !safeImageBase64 && !safeFallbackMerchant) {
    return NextResponse.json(
      { error: 'Please add a receipt photo, receipt text, or merchant name.' },
      { status: 400 }
    );
  }

  const safeAmountCents =
    typeof body.fallbackAmountCents === 'number' &&
    Number.isFinite(body.fallbackAmountCents) &&
    body.fallbackAmountCents > 0 &&
    body.fallbackAmountCents <= 100_000_000
      ? Math.round(body.fallbackAmountCents)
      : undefined;

  const safeCardLast4 =
    typeof body.fallbackCardLast4 === 'string'
      ? body.fallbackCardLast4.replace(/\D/g, '').slice(-4) || undefined
      : undefined;

  const safeCaptureTimeMs =
    typeof body.captureTimeMs === 'number' &&
    Number.isFinite(body.captureTimeMs) &&
    body.captureTimeMs >= 0
      ? Math.round(body.captureTimeMs)
      : undefined;

  const parsed = await extractReceiptWithOptionalAI({
    rawText: safeRawText,
    imageBase64: safeImageBase64,
    fallbackMerchant: safeFallbackMerchant,
    fallbackAmountCents: safeAmountCents,
    fallbackDate: safeFallbackDate,
    fallbackCardLast4: safeCardLast4,
  });

  const receiptId = `rcpt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  let imagePath: string | undefined;
  if (safeImageBase64) {
    imagePath = await saveReceiptImage(workspaceId, receiptId, safeImageBase64);
  }

  const safeSource: ReceiptSource =
    typeof body.source === 'string' && ALLOWED_SOURCES.has(body.source as ReceiptSource)
      ? (body.source as ReceiptSource)
      : 'camera_pwa';

  const newReceipt: Receipt = {
    id: receiptId,
    merchant: parsed.merchant,
    normalizedMerchant: parsed.normalizedMerchant,
    date: parsed.date,
    subtotalCents: parsed.subtotalCents,
    taxCents: parsed.taxCents,
    tipCents: parsed.tipCents,
    totalCents: parsed.totalCents,
    currency: parsed.currency,
    cardLast4: parsed.cardLast4,
    category: parsed.category,
    source: safeSource,
    status: 'unmatched',
    ocrConfidence: parsed.ocrConfidence,
    imagePath,
    autoCropped: Boolean(body.autoCropped),
    captureTimeMs: safeCaptureTimeMs,
    rawText: parsed.rawText,
    notes: safeNotes,
    lineItems: parsed.lineItems,
    createdAt: new Date().toISOString(),
  };

  const reconciled = reconcileWorkspace([newReceipt, ...state.receipts], state.transactions);

  const updated = await saveWorkspace({
    ...state,
    receipts: reconciled.receipts,
    transactions: reconciled.transactions,
    billing: {
      ...state.billing,
      documentsProcessedThisMonth: state.billing.documentsProcessedThisMonth + 1,
    },
  });

  const createdReceipt = updated.receipts.find((r) => r.id === receiptId) ?? newReceipt;
  const res = NextResponse.json({
    receipt: createdReceipt,
    workspace: updated,
    newMatches: reconciled.newMatches,
  });
  return attachWorkspaceCookie(res, workspaceId, isNew);
}

export async function PATCH(req: Request) {
  const { workspaceId, isNew } = await getOrCreateWorkspaceId();
  const state = await loadWorkspace(workspaceId);
  const body = (await req.json().catch(() => ({}))) as {
    id?: unknown;
    category?: unknown;
    notes?: unknown;
    merchant?: unknown;
    totalCents?: unknown;
  };

  if (typeof body.id !== 'string' || !body.id.trim()) {
    return NextResponse.json({ error: 'Receipt id required' }, { status: 400 });
  }

  const targetId = body.id.trim();
  const exists = state.receipts.some((r) => r.id === targetId);
  if (!exists) {
    return NextResponse.json({ error: 'Receipt not found' }, { status: 404 });
  }

  const nextCategory =
    typeof body.category === 'string' && ALLOWED_CATEGORIES.has(body.category as ExpenseCategory)
      ? (body.category as ExpenseCategory)
      : undefined;

  const receipts = state.receipts.map((r) => {
    if (r.id !== targetId) return r;
    const nextMerchant =
      typeof body.merchant === 'string' && body.merchant.trim()
        ? body.merchant.trim().slice(0, 120)
        : r.merchant;
    const nextTotalCents =
      typeof body.totalCents === 'number' &&
      Number.isFinite(body.totalCents) &&
      body.totalCents >= 0 &&
      body.totalCents <= 100_000_000
        ? Math.round(body.totalCents)
        : r.totalCents;
    return {
      ...r,
      category: nextCategory ?? r.category,
      notes:
        typeof body.notes === 'string'
          ? body.notes.trim().slice(0, 1000)
          : r.notes,
      merchant: nextMerchant,
      normalizedMerchant: normalizeMerchant(nextMerchant),
      totalCents: nextTotalCents,
    };
  });

  const reconciled = reconcileWorkspace(receipts, state.transactions);
  const updated = await saveWorkspace({
    ...state,
    receipts: reconciled.receipts,
    transactions: reconciled.transactions,
  });
  const res = NextResponse.json({ workspace: updated });
  return attachWorkspaceCookie(res, workspaceId, isNew);
}

export async function DELETE(req: Request) {
  const { workspaceId, isNew } = await getOrCreateWorkspaceId();
  const state = await loadWorkspace(workspaceId);
  const url = new URL(req.url);
  const id = url.searchParams.get('id');
  if (!id) {
    return NextResponse.json({ error: 'Receipt id required' }, { status: 400 });
  }

  const remainingReceipts = state.receipts.filter((r) => r.id !== id);
  const transactions = state.transactions.map((t) =>
    t.matchedReceiptId === id
      ? {
          ...t,
          matchedReceiptId: undefined,
          status: 'missing_receipt' as const,
          matchConfidence: undefined,
          matchReasons: undefined,
        }
      : t
  );

  const reconciled = reconcileWorkspace(remainingReceipts, transactions);
  const updated = await saveWorkspace({
    ...state,
    receipts: reconciled.receipts,
    transactions: reconciled.transactions,
  });

  const res = NextResponse.json({ workspace: updated });
  return attachWorkspaceCookie(res, workspaceId, isNew);
}
