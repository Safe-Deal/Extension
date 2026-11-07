import { API_URL } from "../../../constants/api-params";
import { createDealReportClient } from "../deal-report-client";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("createDealReportClient", () => {
  const calls: { url: string; method: string; authorization: string | null; body: string | null }[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    calls.push({
      url,
      method: init?.method ?? "GET",
      authorization: new Headers(init?.headers).get("authorization"),
      body: typeof init?.body === "string" ? init.body : null
    });
    if (url.endsWith("/companies/me") && calls.length === 1) {
      return jsonResponse(401, { code: "UNAUTHORIZED" });
    }
    if (url.endsWith("/companies/me")) {
      return jsonResponse(403, { code: "NOT_PRO" });
    }
    return jsonResponse(200, { ok: true });
  }) as typeof fetch;

  beforeEach(() => {
    calls.length = 0;
  });

  it("calls every deal report endpoint with the session token", async () => {
    const client = createDealReportClient("token-1", fetchImpl);
    await client.getCompany();
    await client.createCompany({ name: "Northwind", country: "US" });
    await client.getQuota();
    await client.startReport({ detailData: { ok: true }, quantity: 10, destinationCountry: "US", productUrl: "https://www.alibaba.com/product-detail/x.html" });
    await client.getReport("44444444-4444-4444-8444-444444444444");
    await client.latestReport({ productId: "p", supplierId: "s", quantity: 10, country: "US" });
    await client.listReports();
    await client.recheck("44444444-4444-4444-8444-444444444444");

    expect(calls.map((call) => `${call.method} ${call.url.replace(API_URL, "")}`)).toEqual([
      "GET /companies/me",
      "POST /companies",
      "GET /report-quota",
      "POST /deal-reports",
      "GET /deal-reports/44444444-4444-4444-8444-444444444444",
      "GET /deal-reports/latest?productId=p&supplierId=s&quantity=10&country=US",
      "GET /deal-reports",
      "POST /deal-reports/44444444-4444-4444-8444-444444444444/recheck"
    ]);
    expect(calls.every((call) => call.authorization === "Bearer token-1")).toBe(true);
  });

  it("returns 401 and 403 bodies", async () => {
    const client = createDealReportClient("token-1", fetchImpl);
    await expect(client.getCompany()).resolves.toMatchObject({ status: 401, body: { code: "UNAUTHORIZED" } });
    await expect(client.getCompany()).resolves.toMatchObject({ status: 403, body: { code: "NOT_PRO" } });
  });
});
