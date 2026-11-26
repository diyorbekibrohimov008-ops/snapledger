import { NextResponse } from 'next/server';
import { loadWorkspace, saveWorkspace } from '@/lib/store';
import { attachWorkspaceCookie, getOrCreateWorkspaceId } from '@/lib/workspace-cookie';

export async function POST(req: Request) {
  const { workspaceId, isNew } = await getOrCreateWorkspaceId();
  const state = await loadWorkspace(workspaceId);
  const body = (await req.json().catch(() => ({}))) as {
    toggleAccounting?: unknown;
    autoSyncMatched?: unknown;
  };

  // SnapLedger is 100% free forever with unlimited receipts and team access
  const billing = {
    ...state.billing,
    plan: 'free' as const,
    billingCycle: 'free_forever' as const,
    monthlyPriceUsd: 0 as const,
    documentCap: null,
    cancelAnytime: true as const,
  };

  const hasAutoSync = typeof body.autoSyncMatched === 'boolean';
  let accounting = state.accounting;
  if (body.toggleAccounting === 'quickbooks' || body.toggleAccounting === 'xero') {
    accounting = state.accounting.map((a) => {
      if (a.provider !== body.toggleAccounting) return a;
      const connected = hasAutoSync ? a.connected : !a.connected;
      return {
        ...a,
        connected,
        autoSyncMatched: hasAutoSync ? (body.autoSyncMatched as boolean) : connected,
        companyName:
          a.provider === 'xero' && connected && a.companyName.startsWith('Connect')
            ? 'Acme Design Studio (Xero)'
            : a.companyName,
      };
    });
  }

  const updated = await saveWorkspace({
    ...state,
    billing,
    accounting,
  });

  const res = NextResponse.json({ workspace: updated });
  return attachWorkspaceCookie(res, workspaceId, isNew);
}
