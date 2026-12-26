// Chrome can stop the service worker at any time. If that happens while a review summary is being
// written, the open Reviews panel must still end up with the summary, not an endless spinner.
import { AMAZON, AMAZON_ITEM_URL, serveAmazonItem } from "../lib/fixtures.mjs";

const SUMMARY_API = new RegExp(`/products/[^/]+/${AMAZON.asin}/reviews/summaries`, "i");
const SUMMARY = "Survived a worker restart";

export default async (h) => {
  const { page, context, expect } = h;
  h.serve(new RegExp(`^${AMAZON.origin}/product-reviews/${AMAZON.asin}/`), {
    html: `<!doctype html><html><body><div class="review-text-content">Works well</div></body></html>`
  });
  serveAmazonItem(h);

  let requests = 0;
  await context.route(SUMMARY_API, async (route) => {
    requests += 1;
    // The first answer never comes, because the worker that asked for it is stopped.
    if (requests === 1) return;
    await route.fulfill({ json: { reviewsSummary: [{ section: "Pros", reviews: [SUMMARY] }], error: null } });
  });
  const panel = page.locator(".sd-product-full__body__content");

  await h.step("open the Reviews panel", async () => {
    await page.goto(AMAZON_ITEM_URL);
    await expect(page.locator(`[data-sd-item="${AMAZON.asin}"]`)).toBeVisible({ timeout: 30_000 });
    await page.locator(".safe-deal-container").click();
    await page.getByRole("tab", { name: "Reviews Summary" }).click();
  });
  await h.step("the worker is waiting for the summary", () => expect.poll(() => requests, { timeout: 15_000 }).toBe(1));
  await h.shot("01-loading");
  await h.step("Chrome stops the service worker", () => h.stopServiceWorker());
  await h.step("the panel still gets the summary", () => expect(panel).toContainText(SUMMARY, { timeout: 15_000 }));
  await h.step("the summary was requested exactly once more", () => expect(requests).toBe(2));
  await h.shot("02-summary");
};
