import React from "react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { getReviewSummaryKey, useReviewSummaryStore } from "@store/ReviewSummaryState";
import { Reviews } from "@e-commerce/client/components/product/components/Reviews/Reviews";
import { ProductStore } from "../../engine/logic/conclusion/conclusion-product-entity.interface";
import { ReviewsResponse, reviewsSummaryWorker } from "../reviews-worker";
import { ReviewSummaryData } from "../reviews-types";

const mockAnalyze = jest.fn<Promise<ReviewsResponse>, [ReviewSummaryData]>();
const mockSendMessage = jest.fn();

jest.mock("@utils/pegasus/transport", () => ({
  definePegasusMessageBus: () => ({
    sendMessage: (id: string, data: unknown) => mockSendMessage(id, data),
    onMessage: jest.fn()
  })
}));
jest.mock("@utils/pegasus/store-zustand", () => ({
  pegasusZustandStoreReady: (_name: string, store: unknown) => Promise.resolve(store),
  initPegasusZustandStoreBackend: (_name: string, store: unknown) => Promise.resolve(store)
}));
jest.mock("../aliexpress/aliexpress-reviews-service", () => ({
  AliExpressReviewsService: { analyze: (data: ReviewSummaryData) => mockAnalyze(data) }
}));
jest.mock("../amazon/amazon-reviews-service", () => ({ AmazonReviewsService: {} }));
jest.mock("../ebay/ebay-reviews-service", () => ({ EbayReviewsService: {} }));
jest.mock("../../../supplier/reviews/alibaba-reviews-service", () => ({ AlibabaReviewsService: {} }));
jest.mock("@e-commerce/client/components/product/components/Reviews/ReviewsImages", () => ({
  ReviewsImages: (): null => null
}));
jest.mock("@e-commerce/client/components/product/components/Reviews/ReviewsImagesBigGallery", () => ({
  ReviewsImagesBigGallery: (): null => null
}));

const summaryOf = (productId: string, error: string | null = null): ReviewsResponse => ({
  reviewsSummary: [{ section: "Pros", reviews: [`review of ${productId}`] }],
  error,
  reviewsImages: [],
  ver: "test",
  totalReviews: 10,
  rating: 4
});

const answers = new Map<string, (response: ReviewsResponse) => void>();
const answer = async (productId: string, error: string | null = null) => {
  await waitFor(() => expect(answers.has(productId)).toBe(true));
  await act(async () => answers.get(productId)(summaryOf(productId, error)));
};

// The page keeps the "loading" entry, and the transport rejects the request it was waiting for.
const stoppedWorker = async (_id: string, { store, productId }: ReviewSummaryData) => {
  useReviewSummaryStore.setState({ [getReviewSummaryKey(store, productId)]: { status: "loading" } });
  throw new Error("Transaction was ended before it could complete");
};

const openPanel = (productId: string) => {
  render(
    <section aria-label={productId}>
      <Reviews productId={productId} store={ProductStore.ALI_EXPRESS} />
    </section>
  );
};
const panel = (productId: string) => screen.getByRole("region", { name: productId });

describe("review summary of each product", () => {
  beforeEach(() => {
    answers.clear();
    mockSendMessage.mockImplementation((_id: string, data: ReviewSummaryData) =>
      reviewsSummaryWorker({ data }, useReviewSummaryStore)
    );
    mockAnalyze.mockImplementation(
      ({ productId }) =>
        new Promise((resolve) => {
          answers.set(productId, resolve);
        })
    );
  });

  it("keeps showing its own reviews after another product's panel opens", async () => {
    openPanel("tabs-1");
    await answer("tabs-1");
    openPanel("tabs-2");
    await answer("tabs-2");

    expect(within(panel("tabs-2")).getByText("review of tabs-2")).toBeTruthy();
    expect(within(panel("tabs-1")).getByText("review of tabs-1")).toBeTruthy();
    expect(within(panel("tabs-1")).queryByText("review of tabs-2")).toBeNull();
  });

  it("ignores another product's late answer", async () => {
    openPanel("late-slow");
    openPanel("late-current");
    await answer("late-current");
    await answer("late-slow");

    expect(within(panel("late-current")).getByText("review of late-current")).toBeTruthy();
    expect(within(panel("late-current")).queryByText("review of late-slow")).toBeNull();
  });

  it("shows a failure only on the product that failed", async () => {
    openPanel("error-failed");
    await answer("error-failed", "summary failed");
    openPanel("error-healthy");
    await answer("error-healthy");

    expect(within(panel("error-failed")).queryByText("review of error-failed")).toBeNull();
    expect(within(panel("error-healthy")).getByText("review of error-healthy")).toBeTruthy();
  });

  it("replaces a product's failure with its next successful summary", async () => {
    openPanel("retry");
    await answer("retry", "summary failed");
    expect(within(panel("retry")).queryByText("review of retry")).toBeNull();

    answers.clear();
    await act(async () => {
      mockSendMessage("reviewSummary", { productId: "retry", store: ProductStore.ALI_EXPRESS });
    });
    await answer("retry");

    expect(within(panel("retry")).getByText("review of retry")).toBeTruthy();
  });

  it("asks again when the service worker stops before answering", async () => {
    mockSendMessage.mockImplementationOnce(stoppedWorker);
    openPanel("restart");
    await answer("restart");

    expect(within(panel("restart")).getByText("review of restart")).toBeTruthy();
  });

  it("shows a failure instead of loading forever when the service worker stops again", async () => {
    mockSendMessage.mockImplementationOnce(stoppedWorker).mockImplementationOnce(stoppedWorker);
    openPanel("restart-twice");

    expect(await within(panel("restart-twice")).findByText("reviews_error")).toBeTruthy();
  });
});
