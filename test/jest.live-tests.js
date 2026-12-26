// Test files that call third-party or backend services and fail without network access.
module.exports = [
  "src/anti-scam/__tests__/anti-scam-integration.test.ts",
  "src/anti-scam/scam-rater/__tests__/integration/api-scam-norton.test.ts",
  "src/anti-scam/scam-rater/__tests__/integration/api-scam-void-url.test.ts",
  "src/e-commerce/engine/stores/ebay/product/__tests__/ebay-product-downloader.integration.test.ts",
  "src/utils/downloaders/__tests__/fetch.test.ts",
  "src/utils/downloaders/apis.integration.test.ts",
  "src/utils/downloaders/remote/__tests__/remoteFetcher.integration.test.ts"
];
