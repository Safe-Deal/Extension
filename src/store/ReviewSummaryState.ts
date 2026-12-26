import { create } from "zustand";
import { pegasusZustandStoreReady, initPegasusZustandStoreBackend } from "@utils/pegasus/store-zustand";
import { subscribeWithSelector } from "zustand/middleware";
import type { ReviewsResponse } from "@e-commerce/reviews/reviews-worker";
import type { ProductStore } from "@e-commerce/engine/logic/conclusion/conclusion-product-entity.interface";

const STORE_NAME = "globalReviewSummaryState";

export type ReviewSummaryEntry =
  | { status: "loading" }
  | { status: "ready"; data: ReviewsResponse }
  | { status: "failed"; error: string };

/** One entry per product. All tabs share this store, so a panel must read only its own product's key. */
export type ReviewSummaryState = Record<string, ReviewSummaryEntry | undefined>;

export const getReviewSummaryKey = (store: ProductStore, productId: string): string => `${store}_${productId}`;

export const useReviewSummaryStore = create<ReviewSummaryState>()(subscribeWithSelector(() => ({})));

export const initReviewSummaryStoreBackend = () => initPegasusZustandStoreBackend(STORE_NAME, useReviewSummaryStore);

export const reviewSummaryStoreReady = () => pegasusZustandStoreReady(STORE_NAME, useReviewSummaryStore);
