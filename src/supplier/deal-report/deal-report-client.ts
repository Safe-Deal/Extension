import { ApiDownloader } from "../../utils/downloaders/apiDownloader";

export type DealSignal = {
  section: "Trust" | "Quality";
  title: string;
  answer: string;
  confidence: number;
  evidence: string;
  reviewQuotes: string[];
};

export type DealReport = {
  id: string;
  companyId: string;
  status: "queued" | "running" | "done" | "failed";
  currentStep: string | null;
  verdict: string | null;
  verdictConfidence: number | null;
  trustLevel: string | null;
  qualityLevel: string | null;
  signals: DealSignal[];
  summary: string | null;
  error: string | null;
  createdAt: string;
  completedAt: string | null;
  deal: {
    alibabaProductId: string;
    supplierId: string;
    productUrl: string;
    quantity: number;
    destinationCountry: string;
  };
};

export type ReportQuota = { used: number; limit: number; resetsOn: string };

export type CompanyProfile = { id: string; name: string; country: string; createdAt: string };

export type ApiCall = { status: number; body: unknown };

export type DealReportApi = {
  getCompany: () => Promise<ApiCall>;
  createCompany: (input: { name: string; country: string }) => Promise<ApiCall>;
  getQuota: () => Promise<ApiCall>;
  startReport: (input: {
    detailData: unknown;
    quantity: number;
    destinationCountry: string;
    productUrl: string;
    companyProfileHtml?: string;
    feedbackHtml?: string;
  }) => Promise<ApiCall>;
  getReport: (id: string) => Promise<ApiCall>;
  latestReport: (query: { productId: string; supplierId: string; quantity: number; country: string }) => Promise<ApiCall>;
  listReports: () => Promise<ApiCall>;
  recheck: (id: string) => Promise<ApiCall>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function apiCode(body: unknown): string | null {
  return isRecord(body) && typeof body["code"] === "string" ? body["code"] : null;
}

export function createDealReportClient(token: string, fetchImpl: typeof fetch = fetch): DealReportApi {
  const headers = { Authorization: `Bearer ${token}` };
  const call = (path: string, method: "GET" | "POST", body?: unknown) =>
    new ApiDownloader(path, true).exchange(method, body, headers, fetchImpl);

  return {
    getCompany: () => call("/companies/me", "GET"),
    createCompany: (input) => call("/companies", "POST", input),
    getQuota: () => call("/report-quota", "GET"),
    startReport: (input) => call("/deal-reports", "POST", input),
    getReport: (id) => call(`/deal-reports/${id}`, "GET"),
    latestReport: (query) => {
      const params = new URLSearchParams({
        productId: query.productId,
        supplierId: query.supplierId,
        quantity: String(query.quantity),
        country: query.country
      });
      return call(`/deal-reports/latest?${params.toString()}`, "GET");
    },
    listReports: () => call("/deal-reports", "GET"),
    recheck: (id) => call(`/deal-reports/${id}/recheck`, "POST", {})
  };
}
