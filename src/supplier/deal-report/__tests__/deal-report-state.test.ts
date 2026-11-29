import { DealReport, DealReportApi, ReportQuota } from "../deal-report-client";
import { loadDealPage, pollDeal, readPageDeal, recheckDeal, startDeal, submitCompany, viewFromReport } from "../deal-report-state";

const quota: ReportQuota = { used: 1, limit: 20, resetsOn: "2026-12-01" };
const page = {
  productId: "1601044225299",
  supplierId: "245427093",
  productUrl: "https://www.alibaba.com/product-detail/example.html",
  detailData: { globalData: {} }
};

function report(status: DealReport["status"], extra: Partial<DealReport> = {}): DealReport {
  return {
    id: "44444444-4444-4444-8444-444444444444",
    companyId: "22222222-2222-4222-8222-222222222222",
    status,
    currentStep: status === "done" || status === "running" ? "Deciding" : null,
    verdict: status === "done" ? "Proceed" : null,
    verdictConfidence: status === "done" ? 80 : null,
    trustLevel: status === "done" ? "High" : null,
    qualityLevel: status === "done" ? "Medium" : null,
    signals: [],
    summary: status === "done" ? "Looks usable." : null,
    error: status === "failed" ? "TypeSafe down" : null,
    createdAt: "2026-11-07T12:00:00.000Z",
    completedAt: null,
    deal: {
      alibabaProductId: page.productId,
      supplierId: page.supplierId,
      productUrl: page.productUrl,
      quantity: 100,
      destinationCountry: "US"
    },
    ...extra
  };
}

function client(overrides: Partial<DealReportApi> = {}): DealReportApi {
  return {
    getCompany: async () => ({ status: 200, body: { id: "c", name: "Northwind", country: "US", createdAt: "2026-11-07" } }),
    createCompany: async () => ({ status: 201, body: { id: "c" } }),
    getQuota: async () => ({ status: 200, body: quota }),
    startReport: async () => ({ status: 202, body: { id: "new-report" } }),
    getReport: async () => ({ status: 200, body: report("running") }),
    latestReport: async () => ({ status: 404, body: { code: "NOT_FOUND" } }),
    listReports: async () => ({ status: 200, body: { reports: [] } }),
    recheck: async () => ({ status: 202, body: { id: "recheck-report" } }),
    ...overrides
  };
}

describe("deal report states", () => {
  it("reads the product and supplier ids from detailData", () => {
    const detail = readPageDeal(
      { globalData: { buyer: { fastFeedBackView: { feedBackObjectId: "1601044225299" } }, seller: { companyId: "245427093" } } },
      page.productUrl
    );
    expect(detail?.productId).toBe("1601044225299");
    expect(detail?.supplierId).toBe("245427093");
  });

  it("reads the product id from the url when the page has no reviews", () => {
    const detail = readPageDeal(
      { globalData: { seller: { companyId: 245427093 } } },
      "https://www.alibaba.com/product-detail/Custom-8215-Automatic-Mechanical-Watch-for_1601952870102.html?spm=a2700.prosearch"
    );
    expect(detail?.productId).toBe("1601952870102");
    expect(detail?.supplierId).toBe("245427093");
  });

  it("covers every view", async () => {
    await expect(loadDealPage(client(), false, page)).resolves.toEqual({ kind: "not-pro" });
    await expect(loadDealPage(client({ getCompany: async () => ({ status: 403, body: { code: "NOT_PRO" } }) }), true, page)).resolves.toEqual({ kind: "not-pro" });
    await expect(loadDealPage(client({ getCompany: async () => ({ status: 404, body: { code: "NO_COMPANY" } }) }), true, page)).resolves.toEqual({ kind: "no-company" });
    await expect(loadDealPage(client(), true, page)).resolves.toEqual({ kind: "ready", quota });
    await expect(loadDealPage(client({ getQuota: async () => ({ status: 200, body: { used: 20, limit: 20, resetsOn: "2026-12-01" } }) }), true, page)).resolves.toEqual({
      kind: "quota-used-up",
      quota: { used: 20, limit: 20, resetsOn: "2026-12-01" }
    });
    await expect(loadDealPage(client({ listReports: async () => ({ status: 200, body: { reports: [report("running")] } }) }), true, page)).resolves.toMatchObject({ kind: "running" });
    await expect(loadDealPage(client({ listReports: async () => ({ status: 200, body: { reports: [report("done")] } }) }), true, page)).resolves.toMatchObject({ kind: "done" });
    await expect(loadDealPage(client({ listReports: async () => ({ status: 200, body: { reports: [report("failed")] } }) }), true, page)).resolves.toMatchObject({ kind: "failed", error: "TypeSafe down" });
  });

  it("moves from no company to ready, then running, then done or failed", async () => {
    await expect(submitCompany(client(), { name: "Northwind", country: "US" })).resolves.toEqual({ kind: "ready", quota });
    await expect(startDeal(client(), page, { quantity: 100, destinationCountry: "US" })).resolves.toEqual({ kind: "running", reportId: "new-report", step: null });
    let sent: unknown;
    const withPages = {
      ...page,
      detailData: {
        globalData: {
          seller: {
            companyProfileUrl: "https://yzmyt.en.alibaba.com/company_profile.html",
            feedbackUrl: "https://yzmyt.en.alibaba.com/company_profile/feedback.html"
          }
        }
      }
    };
    await startDeal(
      client({
        startReport: async (input) => {
          sent = input;
          return { status: 202, body: { id: "new-report" } };
        }
      }),
      withPages,
      { quantity: 100, destinationCountry: "US" },
      (async (url: string) => new Response(String(url).includes("feedback") ? "feedback-page" : "profile-page", { status: 200 })) as typeof fetch
    );
    expect(sent).toMatchObject({ companyProfileHtml: "profile-page", feedbackHtml: "feedback-page" });
    await expect(startDeal(client({ startReport: async () => ({ status: 409, body: { code: "QUOTA_USED_UP" } }) }), page, { quantity: 100, destinationCountry: "US" })).resolves.toMatchObject({ kind: "quota-used-up" });
    await expect(pollDeal(client({ getReport: async () => ({ status: 200, body: report("done") }) }), report("done").id, quota)).resolves.toMatchObject({ kind: "done" });
    await expect(pollDeal(client({ getReport: async () => ({ status: 200, body: report("failed") }) }), report("failed").id, quota)).resolves.toMatchObject({ kind: "failed" });
    await expect(recheckDeal(client(), report("done").id)).resolves.toEqual({ kind: "running", reportId: "recheck-report", step: null });
    expect(viewFromReport(report("queued"), quota).kind).toBe("running");
  });
});
