'use client';

import React from 'react';
import type { WorkspaceState } from '@/lib/types';

interface PricingAndSwitcherBannerProps {
  workspace: WorkspaceState;
}

const COMPARISON_ROWS = [
  {
    feature: 'Price',
    snapledger: '$0 forever',
    wellybox: '$19/mo ($228/yr upfront)',
    sparkreceipt: 'Paid subscription',
  },
  {
    feature: 'Monthly receipt limit',
    snapledger: 'Unlimited',
    wellybox: '50 docs / month on Basic',
    sparkreceipt: 'Tiered monthly caps',
  },
  {
    feature: 'Paper receipt capture',
    snapledger: 'Browser camera + auto-crop',
    wellybox: 'WhatsApp bot',
    sparkreceipt: 'Mobile app install',
  },
  {
    feature: 'Bank transaction matching',
    snapledger: 'Two-way pending & posted',
    wellybox: 'Receipt folder only',
    sparkreceipt: 'Manual statement upload',
  },
];

export function PricingAndSwitcherBanner({
  workspace,
}: PricingAndSwitcherBannerProps) {
  return (
    <section
      aria-label="Free forever comparison"
      className="overflow-hidden rounded-lg border border-slate-200 bg-white"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 bg-slate-50/60 px-5 py-3.5">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            100% free — no receipt limits or annual contracts
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Every feature is unlocked for solo freelancers and teams at $0.
          </p>
        </div>
        <div className="font-mono text-xs text-slate-600 tabular-nums">
          {workspace.billing.documentsProcessedThisMonth} receipts processed this month
          (no cap)
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50/30 text-slate-500">
            <tr>
              <th className="px-5 py-2.5 font-medium">Feature</th>
              <th className="px-5 py-2.5 font-semibold text-[#0f6e56]">
                SnapLedger ($0)
              </th>
              <th className="px-5 py-2.5 font-medium">WellyBox</th>
              <th className="px-5 py-2.5 font-medium">SparkReceipt</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/80 text-slate-600">
            {COMPARISON_ROWS.map((row) => (
              <tr key={row.feature}>
                <td className="px-5 py-3 font-medium text-slate-900">{row.feature}</td>
                <td className="px-5 py-3 font-medium text-[#0f6e56] tabular-nums">
                  {row.snapledger}
                </td>
                <td className="px-5 py-3 text-slate-600 tabular-nums">
                  {row.wellybox}
                </td>
                <td className="px-5 py-3 text-slate-500">{row.sparkreceipt}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
