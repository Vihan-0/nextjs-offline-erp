"use client";

import React from "react";
import Link from "next/link";
import { ArrowLeft, Printer, ShieldCheck } from "lucide-react";

interface FeeReceiptActionsProps {
  receiptNumber: string;
  traceCode: string;
}

export function FeeReceiptActions({ receiptNumber, traceCode }: FeeReceiptActionsProps) {
  return (
    <div className="no-print border-b border-zinc-800 bg-zinc-900/90 sticky top-0 z-30 px-4 sm:px-6 py-3">
      <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/fees"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-400 hover:text-zinc-200 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Fees Dashboard
        </Link>
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="text-xs font-mono text-zinc-400 bg-zinc-950 px-2.5 py-1 rounded border border-zinc-800">
            Receipt: {receiptNumber}
          </span>
          <Link
            href={`/verify/${encodeURIComponent(traceCode)}`}
            target="_blank"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-emerald-300 bg-emerald-950/60 hover:bg-emerald-900/60 rounded-xl border border-emerald-800/60 transition-colors"
            title="Open Public Cryptographic Verification Page"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Verify ({traceCode})
          </Link>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-zinc-950 bg-emerald-400 hover:bg-emerald-300 rounded-xl transition-all shadow-lg cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            Print Receipt (A5/A4)
          </button>
        </div>
      </div>
    </div>
  );
}
