import React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import prisma from "@/lib/prisma";
import { getSchoolSettingsAction } from "@/actions/feeActions";
import { FeeReceiptActions } from "@/components/fees/FeeReceiptActions";
import { formatStudentFullName } from "@/lib/studentName";
import {
  computeFeeProfileLedger,
  computeNetMonthlyFee,
  formatINR,
  getReceiptTraceCode,
  parseMonthLabel,
} from "@/lib/feeLedger";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{
    receiptNumber: string;
  }>;
}

function formatDate(d: Date | string | null | undefined): string {
  if (!d) return "—";
  const date = new Date(d);
  if (isNaN(date.getTime())) return String(d);
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
}

export default async function FeeReceiptPage({ params }: PageProps) {
  const { receiptNumber } = await params;
  const decodedReceiptNo = decodeURIComponent(receiptNumber).trim();

  const [payment, settings] = await Promise.all([
    prisma.feePayment.findUnique({
      where: { receiptNumber: decodedReceiptNo },
      include: {
        feeProfile: {
          include: {
            payments: true,
            student: {
              include: {
                parents: true,
              },
            },
          },
        },
      },
    }),
    getSchoolSettingsAction(),
  ]);

  if (!payment) {
    notFound();
  }

  const student = payment.feeProfile.student;
  const father = student.parents.find((p) => p.relationType?.toLowerCase() === "father");
  const mother = student.parents.find((p) => p.relationType?.toLowerCase() === "mother");
  const parentName = father
    ? `${father.firstName} ${father.lastName}`.trim()
    : mother
    ? `${mother.firstName} ${mother.lastName}`.trim()
    : "—";
  const studentName = formatStudentFullName(
    student.firstName,
    student.middleName,
    student.lastName
  );

  // Immutable concession snapshot (with clean fallback for pre-Phase-2 legacy rows)
  const concessionDisplay =
    payment.concessionSnapshot ||
    (payment.feeProfile.hasConcession
      ? computeNetMonthlyFee({
          baseMonthlyFee: payment.feeProfile.baseMonthlyFee,
          hasConcession: payment.feeProfile.hasConcession,
          concessionType: payment.feeProfile.concessionType,
          concessionPercentage: payment.feeProfile.concessionPercentage,
          concessionAmount: payment.feeProfile.concessionAmount,
        }).concessionSnapshot
      : null);

  // Compute live ledger balances for post-payment transparency
  const ledger = computeFeeProfileLedger(
    payment.feeProfile,
    payment.feeProfile.payments,
    settings
  );
  const normalizedMonth = parseMonthLabel(payment.monthCovered)?.normalizedLabel ?? payment.monthCovered;
  const monthRow = ledger.months.find((m) => m.monthLabel === normalizedMonth);
  const monthRemainingBalance = monthRow ? monthRow.remainingBalance : 0;

  // Resolve exact verifiable Trace ID matching AuditLog
  const traceCode = getReceiptTraceCode(payment.receiptNumber);

  const upperStatus = (payment.status || "PAID").toUpperCase();
  const isVoidedOrBounced = upperStatus === "VOIDED" || upperStatus === "BOUNCED";
  const isPendingClearance = upperStatus === "PENDING_CLEARANCE";

  const stampConfig =
    upperStatus === "VOIDED"
      ? {
          label: "VOIDED / CANCELLED",
          cls: "text-red-700 border-red-600 bg-red-50 print:text-black print:border-black print:bg-transparent",
        }
      : upperStatus === "BOUNCED"
      ? {
          label: "PAYMENT BOUNCED",
          cls: "text-rose-700 border-rose-600 bg-rose-50 print:text-black print:border-black print:bg-transparent",
        }
      : isPendingClearance
      ? {
          label: "PENDING CLEARANCE",
          cls: "text-amber-700 border-amber-600 bg-amber-50 print:text-black print:border-black print:bg-transparent",
        }
      : {
          label: "PAID & VERIFIED",
          cls: "text-emerald-700 border-emerald-600 bg-emerald-50 print:text-black print:border-black print:bg-transparent",
        };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 print:bg-white print:text-black">
      {/* Client-Side Print & Verification Action Bar (no Server Component onClick crash) */}
      <FeeReceiptActions receiptNumber={payment.receiptNumber} traceCode={traceCode} />

      {/* Printable Receipt Paper Container */}
      <main className="max-w-3xl mx-auto p-4 sm:p-8">
        <div className="relative bg-white text-zinc-900 rounded-2xl shadow-2xl border border-zinc-200 p-8 sm:p-10 space-y-6 print:shadow-none print:border print:border-black print:rounded-none print:p-6 print:text-black overflow-hidden">
          {/* Void / Bounce Watermark Banner */}
          {isVoidedOrBounced && (
            <div className="bg-red-50 border-2 border-red-600 text-red-800 rounded-xl px-4 py-3 text-xs space-y-1 print:border-black print:text-black">
              <div className="font-black uppercase tracking-wider">
                {upperStatus === "VOIDED"
                  ? "NOTICE: THIS RECEIPT HAS BEEN VOIDED / CANCELLED"
                  : "NOTICE: CHEQUE / INSTRUMENT BOUNCED — PAYMENT REVERSED"}
              </div>
              {payment.voidReason && (
                <div>
                  <strong>Reason:</strong> {payment.voidReason}
                </div>
              )}
              <div className="text-[11px] opacity-80">
                {payment.voidedBy ? `Authorized by ${payment.voidedBy}` : ""}
                {payment.voidedAt ? ` on ${formatDate(payment.voidedAt)}` : ""}
              </div>
            </div>
          )}

          {/* Institutional Header */}
          <div className="text-center border-b-2 border-zinc-900 pb-4 space-y-1">
            <div className="flex items-center justify-center gap-3">
              <img
                src="/thphslogo.jpeg"
                alt="Town Hall Public High School Logo"
                className="w-12 h-12 object-contain"
              />
              <div className="text-left">
                <h1 className="text-xl sm:text-2xl font-black font-serif uppercase tracking-tight text-zinc-950">
                  Town Hall Public High School
                </h1>
                <p className="text-[11px] font-medium text-zinc-600">
                  (A Tradition in Quality Education) • Est. 1996
                </p>
                <p className="text-[10px] text-zinc-500">
                  Kundari Rakabganj, Ramapuram, Lucknow • Mob: 9235445596 • thps1996@gmail.com
                </p>
              </div>
            </div>
            <div className="pt-2">
              <span className="inline-block bg-zinc-900 text-white font-bold text-xs uppercase px-4 py-1 rounded-full print:bg-black print:text-white">
                Official Fee Payment Receipt
              </span>
            </div>
          </div>

          {/* Receipt Meta Details */}
          <div className="grid grid-cols-2 gap-4 text-xs">
            <div className="space-y-1.5">
              <div className="flex gap-2">
                <span className="text-zinc-500 font-semibold w-28 shrink-0">Receipt No:</span>
                <span className="font-mono font-bold text-zinc-900">{payment.receiptNumber}</span>
              </div>
              <div className="flex gap-2">
                <span className="text-zinc-500 font-semibold w-28 shrink-0">Scholar No:</span>
                <span className="font-mono font-bold text-zinc-900">{payment.studentSrNumber}</span>
              </div>
              <div className="flex gap-2">
                <span className="text-zinc-500 font-semibold w-28 shrink-0">Student Name:</span>
                <span className="font-bold text-zinc-900 uppercase">{studentName}</span>
              </div>
              <div className="flex gap-2">
                <span className="text-zinc-500 font-semibold w-28 shrink-0">Father&apos;s Name:</span>
                <span className="font-medium text-zinc-900 uppercase">{parentName}</span>
              </div>
            </div>

            <div className="space-y-1.5 text-right sm:text-left">
              <div className="flex justify-between sm:justify-start gap-2">
                <span className="text-zinc-500 font-semibold w-28 shrink-0">Payment Date:</span>
                <span className="font-bold text-zinc-900">{formatDate(payment.paymentDate)}</span>
              </div>
              <div className="flex justify-between sm:justify-start gap-2">
                <span className="text-zinc-500 font-semibold w-28 shrink-0">Academic Session:</span>
                <span className="font-bold text-zinc-900">{payment.sessionYear}</span>
              </div>
              <div className="flex justify-between sm:justify-start gap-2">
                <span className="text-zinc-500 font-semibold w-28 shrink-0">Class / Grade:</span>
                <span className="font-bold text-zinc-900">{payment.className}</span>
              </div>
              <div className="flex justify-between sm:justify-start gap-2">
                <span className="text-zinc-500 font-semibold w-28 shrink-0">Month Covered:</span>
                <span className="font-bold text-emerald-800 print:text-black">
                  {payment.monthCovered}
                </span>
              </div>
            </div>
          </div>

          {/* Fee Itemization Table */}
          <div className="border border-zinc-300 rounded-xl overflow-hidden print:border-black">
            <table className="w-full text-xs">
              <thead className="bg-zinc-100 border-b border-zinc-300 print:bg-zinc-200 print:border-black">
                <tr>
                  <th className="py-2.5 px-4 text-left font-bold text-zinc-700 uppercase">
                    Description
                  </th>
                  <th className="py-2.5 px-4 text-center font-bold text-zinc-700 uppercase">
                    Installment
                  </th>
                  <th className="py-2.5 px-4 text-right font-bold text-zinc-700 uppercase">
                    Amount
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 print:divide-black">
                <tr>
                  <td className="py-3 px-4">
                    <div className="font-bold text-zinc-900">
                      Tuition &amp; Educational Composite Fee
                    </div>
                    <div className="text-[10px] text-zinc-500">Month: {payment.monthCovered}</div>
                    {concessionDisplay && (
                      <div className="text-[10px] text-emerald-700 font-medium print:text-black">
                        Concession Applied: {concessionDisplay}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4 text-center font-medium">
                    Installment #{payment.installmentNumber}
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-bold text-zinc-900">
                    {formatINR(payment.installmentPaid)}
                  </td>
                </tr>

                {payment.lateFeeFine > 0 && (
                  <tr className="bg-red-50/50 print:bg-transparent">
                    <td className="py-2.5 px-4 text-red-900 font-medium print:text-black">
                      Late Payment Fine (Overdue Charge)
                    </td>
                    <td className="py-2.5 px-4 text-center text-zinc-500">—</td>
                    <td className="py-2.5 px-4 text-right font-mono font-bold text-red-700 print:text-black">
                      {formatINR(payment.lateFeeFine)}
                    </td>
                  </tr>
                )}

                <tr className="bg-zinc-50 font-bold border-t-2 border-zinc-900 print:bg-zinc-100 print:border-black">
                  <td className="py-3 px-4 text-zinc-900 uppercase text-xs" colSpan={2}>
                    Total Amount Received
                  </td>
                  <td
                    className={`py-3 px-4 text-right font-mono text-sm font-black print:text-black ${
                      isVoidedOrBounced ? "line-through text-red-700" : "text-emerald-800"
                    }`}
                  >
                    {formatINR(payment.totalPaid)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Post-Payment Balance Transparency Strip */}
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-3 flex items-center justify-between print:bg-transparent print:border-black">
              <span className="text-zinc-600 font-medium">
                Remaining Due ({payment.monthCovered}):
              </span>
              <span
                className={`font-mono font-bold ${
                  monthRemainingBalance > 0 ? "text-amber-700" : "text-emerald-700"
                } print:text-black`}
              >
                {monthRemainingBalance > 0 ? formatINR(monthRemainingBalance) : "NIL (Paid)"}
              </span>
            </div>
            <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-3 flex items-center justify-between print:bg-transparent print:border-black">
              <span className="text-zinc-600 font-medium">
                Session YTD Pending ({payment.sessionYear}):
              </span>
              <span
                className={`font-mono font-bold ${
                  ledger.totalPendingBalance > 0 ? "text-rose-700" : "text-emerald-700"
                } print:text-black`}
              >
                {ledger.totalPendingBalance > 0 ? formatINR(ledger.totalPendingBalance) : "NIL"}
              </span>
            </div>
          </div>

          {/* Payment Mode & Settlement Info */}
          <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-4 text-xs space-y-1.5 print:bg-transparent print:border-black">
            <div className="flex justify-between">
              <span className="text-zinc-600">Payment Mode:</span>
              <span className="font-bold uppercase text-zinc-900">{payment.modeOfPayment}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-600">Settlement Status:</span>
              <span className="font-bold uppercase text-zinc-900">
                {upperStatus.replace(/_/g, " ")}
              </span>
            </div>
            {payment.transactionReference && (
              <div className="flex justify-between">
                <span className="text-zinc-600">Ref / Cheque / UTR:</span>
                <span className="font-mono font-bold text-zinc-900">
                  {payment.transactionReference}
                </span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-zinc-600">Payment Received By:</span>
              <span className="font-bold text-zinc-900">{payment.paymentReceivedBy}</span>
            </div>
            {payment.remarks && (
              <div className="flex justify-between gap-4">
                <span className="text-zinc-600 shrink-0">Notes / Remarks:</span>
                <span className="text-zinc-700 italic text-right">{payment.remarks}</span>
              </div>
            )}
          </div>

          {/* Signatures & Stamp Footer */}
          <div className="pt-8 grid grid-cols-2 gap-8 text-center text-xs">
            <div className="space-y-8">
              <div className="h-8"></div>
              <div className="border-t border-zinc-400 pt-1 font-semibold text-zinc-700">
                Depositor / Parent Signature
              </div>
            </div>
            <div className="space-y-8">
              <div className="h-8 flex items-center justify-center">
                <span
                  className={`text-[10px] font-mono font-bold border px-2.5 py-0.5 rounded uppercase ${stampConfig.cls}`}
                >
                  {stampConfig.label}
                </span>
              </div>
              <div className="border-t border-zinc-400 pt-1 font-semibold text-zinc-700">
                Cashier / Authorized Signatory
              </div>
            </div>
          </div>

          {/* Verification Trace & Disclaimer */}
          <div className="border-t border-zinc-200 pt-3 flex flex-col sm:flex-row items-center justify-between text-[10px] text-zinc-500 gap-2">
            <span>This is a computer-generated official receipt from Town Hall Public High School ERP.</span>
            <Link
              href={`/verify/${encodeURIComponent(traceCode)}`}
              className="font-mono font-bold text-zinc-700 hover:underline print:no-underline"
            >
              Trace ID: {traceCode}
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
