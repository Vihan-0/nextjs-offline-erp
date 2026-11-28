import React from "react";
import { Metadata } from "next";
import { getActiveSessionYear } from "@/lib/schoolSettings";
import { getPromotionBatchDataAction } from "@/actions/promotionActions";
import { PromotionsConsoleClient } from "@/components/promotions/PromotionsConsoleClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Year-End Promotions & Detention Console | Town Hall Public High School",
  description: "Deterministic year-end class promotion, detention/repeat, graduation pass-out, and fee arrears rollover console.",
};

export default async function PromotionsPage() {
  const activeSessionYear = await getActiveSessionYear();
  const defaultClass = "Class 1";
  const initialBatch = await getPromotionBatchDataAction(activeSessionYear, defaultClass);

  return (
    <PromotionsConsoleClient
      activeSessionYear={activeSessionYear}
      initialBatch={initialBatch}
    />
  );
}
