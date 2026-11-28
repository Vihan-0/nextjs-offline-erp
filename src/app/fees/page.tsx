import React from "react";
import Link from "next/link";
import { getFeesDashboardData } from "@/actions/feeActions";
import { FeesDashboardClient } from "@/components/fees/FeesDashboardClient";
import { formatINR } from "@/lib/feeLedger";
import {
  ArrowLeft,
  IndianRupee,
  Users,
  AlertTriangle,
  CheckCircle2,
  TrendingUp,
  Wallet,
} from "lucide-react";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Fees & Dues Management | Town Hall Public High School",
  description:
    "Monthly fee management — collect installments, track concessions, manage overdue arrears, void/clear payments, and generate verifiable receipts.",
};

export default async function FeesPage() {
  const data = await getFeesDashboardData();
  const {
    profiles,
    recentPayments,
    allStudents,
    settings,
    stats,
    currentMonthLabel,
    isDirector,
  } = data;

  return (
    <div className="min-h-screen bg-zinc-950 font-sans text-zinc-100 pb-20">
      {/* Header bar */}
      <div className="border-b border-zinc-800/80 bg-zinc-900/50 backdrop-blur-xs sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-12 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2">
            <Link href="/" className="text-zinc-400 hover:text-zinc-200 flex items-center gap-1">
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Portal</span>
            </Link>
            <span className="text-zinc-600">/</span>
            <span className="font-bold text-zinc-200">Fees &amp; Dues</span>
          </div>
          <div className="flex items-center gap-3 text-zinc-400 font-mono">
            <span className="hidden sm:inline bg-zinc-950 border border-zinc-800 px-2 py-0.5 rounded text-[11px]">
              Session: {settings.activeSessionYear}
            </span>
            <span className="text-zinc-500 hidden sm:block">{currentMonthLabel}</span>
          </div>
        </div>
      </div>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
        {/* Page title */}
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-950/60 border border-emerald-800/60 flex items-center justify-center">
              <IndianRupee className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-zinc-100 font-serif">Fees &amp; Dues</h1>
              <p className="text-xs text-zinc-500">
                Session-aware fee ledgers, partial-payment tracking, concessions, late fines &amp; verifiable receipts
              </p>
            </div>
          </div>
        </div>

        {/* Stats row */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {[
            {
              label: "Active Fee Profiles",
              value: stats.totalStudentsWithFees,
              icon: Users,
              color: "text-blue-400",
              bg: "bg-blue-950/40 border-blue-800/60",
            },
            {
              label: "Overdue Accounts",
              value: stats.totalOverdue,
              icon: AlertTriangle,
              color: stats.totalOverdue > 0 ? "text-red-400" : "text-zinc-500",
              bg:
                stats.totalOverdue > 0
                  ? "bg-red-950/40 border-red-800/60"
                  : "bg-zinc-900/40 border-zinc-800/60",
            },
            {
              label: `Fully Paid (${currentMonthLabel.split(" ")[0]})`,
              value: stats.totalPaidThisMonth,
              icon: CheckCircle2,
              color: "text-emerald-400",
              bg: "bg-emerald-950/40 border-emerald-800/60",
            },
            {
              label: "Pending Dues (YTD)",
              value: formatINR(stats.totalPendingYtd),
              icon: Wallet,
              color: stats.totalPendingYtd > 0 ? "text-rose-400" : "text-emerald-400",
              bg:
                stats.totalPendingYtd > 0
                  ? "bg-rose-950/40 border-rose-800/60"
                  : "bg-emerald-950/40 border-emerald-800/60",
            },
            {
              label: "Total Collected",
              value: formatINR(stats.totalCollectionAllTime),
              icon: TrendingUp,
              color: "text-amber-400",
              bg: "bg-amber-950/40 border-amber-800/60",
            },
          ].map((stat) => (
            <div key={stat.label} className={`rounded-2xl border ${stat.bg} p-4 flex items-center gap-3`}>
              <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${stat.bg}`}>
                <stat.icon className={`w-4.5 h-4.5 ${stat.color}`} />
              </div>
              <div className="min-w-0">
                <p className={`text-lg sm:text-xl font-bold font-mono truncate ${stat.color}`}>
                  {stat.value}
                </p>
                <p className="text-[10px] text-zinc-400 truncate">{stat.label}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Client interactive dashboard */}
        <FeesDashboardClient
          profiles={profiles}
          recentPayments={recentPayments}
          allStudents={allStudents}
          settings={settings}
          currentMonthLabel={currentMonthLabel}
          isDirector={isDirector}
        />
      </main>
    </div>
  );
}
