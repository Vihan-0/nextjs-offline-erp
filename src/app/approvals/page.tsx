import prisma from "@/lib/prisma";
import { getEditRequests } from "@/actions/editRequestActions";
import { ApprovalsClient } from "./approvals-client";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Director — Edit Request Approvals | TownHall ERP",
  description: "Review, approve, or reject staff-submitted student profile edit requests with side-by-side diff comparison.",
};

export default async function ApprovalsPage() {
  const [pendingRequests, pendingAdmissionsCount, approvedScholarsCount, tcArchiveCount] =
    await Promise.all([
      getEditRequests("PENDING"),
      prisma.student.count({
        where: { recordStatus: { in: ["PENDING", "PENDING_UPDATE"] } },
      }),
      prisma.student.count({
        where: { recordStatus: "APPROVED" },
      }),
      prisma.student.count({
        where: { recordStatus: "TC_ISSUED" },
      }),
    ]);

  return (
    <ApprovalsClient
      requests={pendingRequests}
      pendingAdmissionsCount={pendingAdmissionsCount}
      approvedScholarsCount={approvedScholarsCount}
      tcArchiveCount={tcArchiveCount}
    />
  );
}
