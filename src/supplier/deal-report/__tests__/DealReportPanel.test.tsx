import { cleanup, render, screen } from "@testing-library/react";
import React from "react";
import { WEB_APP_URL } from "../../../constants/api-params";
import { DealReport } from "../deal-report-client";
import { DealView } from "../deal-report-state";
import { DealReportPanel } from "../DealReportPanel";

const quota = { used: 6, limit: 20, resetsOn: "2026-12-01" };
const doneReport: DealReport = {
  id: "44444444-4444-4444-8444-444444444444",
  companyId: "22222222-2222-4222-8222-222222222222",
  status: "done",
  currentStep: "Deciding",
  verdict: "Proceed",
  verdictConfidence: 80,
  trustLevel: "High",
  qualityLevel: "Medium",
  signals: [],
  summary: "Looks usable.",
  error: null,
  createdAt: "2026-11-07T12:00:00.000Z",
  completedAt: "2026-11-07T12:01:00.000Z",
  deal: {
    alibabaProductId: "1601044225299",
    supplierId: "245427093",
    productUrl: "https://www.alibaba.com/product-detail/example.html",
    quantity: 100,
    destinationCountry: "US"
  }
};

const views: DealView[] = [
  { kind: "not-pro" },
  { kind: "no-company" },
  { kind: "ready", quota },
  { kind: "running", reportId: doneReport.id, step: "Reading reviews" },
  { kind: "done", report: doneReport, quota },
  { kind: "failed", reportId: doneReport.id, error: "TypeSafe down" },
  { kind: "quota-used-up", quota: { used: 20, limit: 20, resetsOn: "2026-12-01" } }
];

describe("DealReportPanel", () => {
  it("renders every deal report state", () => {
    for (const view of views) {
      render(<DealReportPanel view={view} onCreateCompany={() => undefined} onStart={() => undefined} onRecheck={() => undefined} />);
      if (view.kind === "not-pro") {
        expect(screen.getByRole("link", { name: "Upgrade" }).getAttribute("href")).toBe(`${WEB_APP_URL}/pro/pricing`);
      }
      if (view.kind === "no-company") {
        expect(screen.getByLabelText("Company name")).toBeTruthy();
      }
      if (view.kind === "ready") {
        expect(screen.getByRole("button", { name: "Analyze this deal" })).toBeTruthy();
      }
      if (view.kind === "running") {
        expect(screen.getByText("Reading reviews (current)")).toBeTruthy();
      }
      if (view.kind === "done") {
        expect(screen.getByText("Proceed")).toBeTruthy();
        expect(screen.getByRole("link", { name: "Open full report" }).getAttribute("href")).toBe(
          `${WEB_APP_URL}/reports/${doneReport.id}`
        );
      }
      if (view.kind === "failed") {
        expect(screen.getByText("TypeSafe down")).toBeTruthy();
        expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
      }
      if (view.kind === "quota-used-up") {
        expect(screen.getByText("20 / 20 used, resets on 2026-12-01")).toBeTruthy();
      }
      cleanup();
    }
  });
});
