import { NextResponse } from 'next/server';
import {
  pairReceiptAndTransaction,
  reconcileWorkspace,
  unpairReceiptAndTransaction,
} from '@/lib/matching';
import { loadWorkspace, saveWorkspace } from '@/lib/store';
import { attachWorkspaceCookie, getOrCreateWorkspaceId } from '@/lib/workspace-cookie';

export async function POST(req: Request) {
  const { workspaceId, isNew } = await getOrCreateWorkspaceId();
  const state = await loadWorkspace(workspaceId);
  const body = (await req.json().catch(() => ({}))) as {
    action?: unknown;
    receiptId?: unknown;
    transactionId?: unknown;
  };

  let nextReceipts = state.receipts;
  let nextTransactions = state.transactions;

  if (body.action === 'pair') {
    if (
      typeof body.receiptId !== 'string' ||
      !body.receiptId.trim() ||
      typeof body.transactionId !== 'string' ||
      !body.transactionId.trim()
    ) {
      return NextResponse.json(
        { error: 'Both receiptId and transactionId are required to match.' },
        { status: 400 }
      );
    }
    const paired = pairReceiptAndTransaction(
      state.receipts,
      state.transactions,
      body.receiptId.trim(),
      body.transactionId.trim()
    );
    nextReceipts = paired.receipts;
    nextTransactions = paired.transactions;
  } else if (body.action === 'unpair') {
    if (typeof body.receiptId !== 'string' || !body.receiptId.trim()) {
      return NextResponse.json(
        { error: 'receiptId is required to unmatch.' },
        { status: 400 }
      );
    }
    const unpaired = unpairReceiptAndTransaction(
      state.receipts,
      state.transactions,
      body.receiptId.trim()
    );
    nextReceipts = unpaired.receipts;
    nextTransactions = unpaired.transactions;
  } else {
    const auto = reconcileWorkspace(state.receipts, state.transactions);
    nextReceipts = auto.receipts;
    nextTransactions = auto.transactions;
  }

  const updated = await saveWorkspace({
    ...state,
    receipts: nextReceipts,
    transactions: nextTransactions,
  });

  const res = NextResponse.json({ workspace: updated });
  return attachWorkspaceCookie(res, workspaceId, isNew);
}
