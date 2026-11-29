import { ApiCall, CompanyProfile, DealReport, DealReportApi, ReportQuota, apiCode } from "./deal-report-client";

export type DealView =
  | { kind: "not-pro" }
  | { kind: "no-company" }
  | { kind: "ready"; quota: ReportQuota }
  | { kind: "running"; reportId: string; step: string | null }
  | { kind: "done"; report: DealReport; quota: ReportQuota }
  | { kind: "failed"; reportId: string; error: string }
  | { kind: "quota-used-up"; quota: ReportQuota };

export type PageDeal = {
  productId: string;
  supplierId: string;
  productUrl: string;
  detailData: unknown;
};

const STEPS = ["Reading product", "Checking supplier", "Reading reviews", "Deciding"];

export function reportSteps(): string[] {
  return [...STEPS];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function text(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return typeof value === "string" ? value.trim() : "";
}

function productIdFromUrl(productUrl: string): string {
  return productUrl.match(/_(\d+)\.html/)?.[1] ?? "";
}

export function readPageDeal(detailData: unknown, productUrl: string): PageDeal | null {
  if (!isRecord(detailData)) {
    return null;
  }
  const globalData = isRecord(detailData["globalData"]) ? detailData["globalData"] : null;
  const buyer = globalData && isRecord(globalData["buyer"]) ? globalData["buyer"] : null;
  const feedback = buyer && isRecord(buyer["fastFeedBackView"]) ? buyer["fastFeedBackView"] : null;
  const seller = globalData && isRecord(globalData["seller"]) ? globalData["seller"] : null;
  const product = globalData && isRecord(globalData["product"]) ? globalData["product"] : null;
  const productId = text(product?.["productId"]) || text(feedback?.["feedBackObjectId"]) || productIdFromUrl(productUrl);
  const supplierId = text(seller?.["companyId"]);
  if (!productId || !supplierId || !productUrl) {
    return null;
  }
  return { productId, supplierId, productUrl, detailData };
}

function asQuota(body: unknown): ReportQuota | null {
  if (!isRecord(body) || typeof body["used"] !== "number" || typeof body["limit"] !== "number" || typeof body["resetsOn"] !== "string") {
    return null;
  }
  return { used: body["used"], limit: body["limit"], resetsOn: body["resetsOn"] };
}

function asReport(body: unknown): DealReport | null {
  if (!isRecord(body) || typeof body["id"] !== "string" || !isRecord(body["deal"])) {
    return null;
  }
  return body as DealReport;
}

function asReports(body: unknown): DealReport[] {
  if (!isRecord(body) || !Array.isArray(body["reports"])) {
    return [];
  }
  return body["reports"].filter((item): item is DealReport => isRecord(item) && typeof item["id"] === "string");
}

export function viewFromReport(report: DealReport, quota: ReportQuota): DealView {
  if (report.status === "queued" || report.status === "running") {
    return { kind: "running", reportId: report.id, step: report.currentStep };
  }
  if (report.status === "failed") {
    return { kind: "failed", reportId: report.id, error: report.error ?? "The report failed" };
  }
  return { kind: "done", report, quota };
}

function readyOrQuota(quota: ReportQuota): DealView {
  return quota.used >= quota.limit ? { kind: "quota-used-up", quota } : { kind: "ready", quota };
}

function denied(call: ApiCall): DealView | null {
  if (call.status === 401 || call.status === 403 || apiCode(call.body) === "NOT_PRO" || apiCode(call.body) === "UNAUTHORIZED") {
    return { kind: "not-pro" };
  }
  return null;
}

export async function loadDealPage(client: DealReportApi, isPro: boolean, page: PageDeal | null): Promise<DealView> {
  if (!isPro || !page) {
    return isPro ? { kind: "failed", reportId: "", error: "This page has no product id" } : { kind: "not-pro" };
  }
  const company = await client.getCompany();
  const blocked = denied(company);
  if (blocked) {
    return blocked;
  }
  if (company.status === 404 || apiCode(company.body) === "NO_COMPANY") {
    return { kind: "no-company" };
  }
  const quotaCall = await client.getQuota();
  const quota = asQuota(quotaCall.body);
  if (!quota) {
    return { kind: "failed", reportId: "", error: "Could not load the report quota" };
  }
  const list = await client.listReports();
  const match = asReports(list.body).find(
    (report) => report.deal.alibabaProductId === page.productId && report.deal.supplierId === page.supplierId
  );
  return match ? viewFromReport(match, quota) : readyOrQuota(quota);
}

export async function submitCompany(client: DealReportApi, input: { name: string; country: string }): Promise<DealView> {
  const created = await client.createCompany(input);
  const blocked = denied(created);
  if (blocked) {
    return blocked;
  }
  if (created.status !== 201) {
    return { kind: "no-company" };
  }
  const quotaCall = await client.getQuota();
  const quota = asQuota(quotaCall.body);
  return quota ? readyOrQuota(quota) : { kind: "ready", quota: { used: 0, limit: 20, resetsOn: "" } };
}

function sellerUrl(detailData: unknown, key: "companyProfileUrl" | "feedbackUrl"): string {
  if (!isRecord(detailData)) {
    return "";
  }
  const globalData = isRecord(detailData["globalData"]) ? detailData["globalData"] : null;
  const seller = globalData && isRecord(globalData["seller"]) ? globalData["seller"] : null;
  return text(seller?.[key]);
}

async function pageHtml(url: string, fetchImpl: typeof fetch): Promise<string | undefined> {
  if (!url) {
    return undefined;
  }
  try {
    const response = await fetchImpl(url, { credentials: "include" });
    if (!response.ok) {
      return undefined;
    }
    return (await response.text()).slice(0, 1_500_000);
  } catch {
    return undefined;
  }
}

export async function startDeal(
  client: DealReportApi,
  page: PageDeal,
  input: { quantity: number; destinationCountry: string },
  fetchImpl: typeof fetch = fetch
): Promise<DealView> {
  const [companyProfileHtml, feedbackHtml] = await Promise.all([
    pageHtml(sellerUrl(page.detailData, "companyProfileUrl"), fetchImpl),
    pageHtml(sellerUrl(page.detailData, "feedbackUrl"), fetchImpl)
  ]);
  const started = await client.startReport({
    detailData: page.detailData,
    quantity: input.quantity,
    destinationCountry: input.destinationCountry,
    productUrl: page.productUrl,
    companyProfileHtml,
    feedbackHtml
  });
  const blocked = denied(started);
  if (blocked) {
    return blocked;
  }
  if (apiCode(started.body) === "NO_COMPANY") {
    return { kind: "no-company" };
  }
  if (apiCode(started.body) === "QUOTA_USED_UP") {
    const quotaCall = await client.getQuota();
    const quota = asQuota(quotaCall.body) ?? { used: 20, limit: 20, resetsOn: "" };
    return { kind: "quota-used-up", quota };
  }
  const id = isRecord(started.body) ? started.body["id"] : null;
  if (started.status === 202 && typeof id === "string") {
    return { kind: "running", reportId: id, step: null };
  }
  return { kind: "failed", reportId: "", error: "The report did not start" };
}

export async function pollDeal(client: DealReportApi, reportId: string, quota: ReportQuota): Promise<DealView> {
  const found = await client.getReport(reportId);
  const blocked = denied(found);
  if (blocked) {
    return blocked;
  }
  const report = asReport(found.body);
  if (!report) {
    return { kind: "failed", reportId, error: "The report was not found" };
  }
  return viewFromReport(report, quota);
}

export async function recheckDeal(client: DealReportApi, reportId: string): Promise<DealView> {
  const started = await client.recheck(reportId);
  const blocked = denied(started);
  if (blocked) {
    return blocked;
  }
  if (apiCode(started.body) === "QUOTA_USED_UP") {
    const quotaCall = await client.getQuota();
    const quota = asQuota(quotaCall.body) ?? { used: 20, limit: 20, resetsOn: "" };
    return { kind: "quota-used-up", quota };
  }
  const id = isRecord(started.body) ? started.body["id"] : null;
  if (started.status === 202 && typeof id === "string") {
    return { kind: "running", reportId: id, step: null };
  }
  return { kind: "failed", reportId, error: "The re-check did not start" };
}

export function isCompany(body: unknown): body is CompanyProfile {
  return isRecord(body) && typeof body["id"] === "string" && typeof body["name"] === "string";
}
