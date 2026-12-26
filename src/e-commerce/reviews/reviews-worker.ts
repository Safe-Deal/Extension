import type { StoreApi } from "zustand";
import {
  getReviewSummaryKey,
  initReviewSummaryStoreBackend,
  ReviewSummaryEntry,
  ReviewSummaryState
} from "@store/ReviewSummaryState";
import { definePegasusMessageBus } from "@utils/pegasus/transport";
import { debug, logError } from "../../utils/analytics/logger";
import { MemoryCache } from "../../utils/cashing/memoryCache";
import { VERSION } from "../../utils/extension/utils";
import { AlibabaReviewsService } from "../../supplier/reviews/alibaba-reviews-service";
import { ProductStore } from "../engine/logic/conclusion/conclusion-product-entity.interface";
import { AliExpressReviewsService } from "./aliexpress/aliexpress-reviews-service";
import { AmazonReviewsService } from "./amazon/amazon-reviews-service";
import { EbayReviewsService } from "./ebay/ebay-reviews-service";
import { ReviewSummaryData } from "./reviews-types";

const cache = new MemoryCache();

export enum ReviewSummaryMessageType {
  GENERATE_REVIEW_SUMMARY = "reviewSummary"
}
export interface IReviewSummaryMessageBus {
  [ReviewSummaryMessageType.GENERATE_REVIEW_SUMMARY]: (data: ReviewSummaryData) => Promise<void>;
}

export interface ReviewsResponse {
  reviewsSummary: any[];
  error: string | null;
  reviewsImages: string[];
  ver: string;
  totalReviews: string | number | null;
  rating: string | number | null;
  /** The store reports reviews for this product, but their text could not be retrieved (sign-in wall, block, failed download). */
  unavailable?: boolean;
  reviewCount?: string;
  reviewsValue?: string;
}

export const reviewsSummaryWorker = async (
  dataRequest: { data?: ReviewSummaryData },
  store: StoreApi<ReviewSummaryState>
): Promise<void> => {
  if (!dataRequest || !dataRequest.data) {
    // It is expected, no need to log error
    debug("Invalid dataRequest", "reviewsSummaryWorker:: Invalid dataRequest");
    return;
  }

  const { data } = dataRequest;
  const { store: productStore, productId, regenerate } = data;
  if (!productStore || !productId) {
    // It is expected, no need to log error
    debug("Missing productStore or productId", "reviewsSummaryWorker:: Missing required data");
    return;
  }

  const cachingKey = getReviewSummaryKey(productStore, productId);
  const setEntry = (entry: ReviewSummaryEntry) => store.setState({ [cachingKey]: entry });

  if (cache.has(cachingKey) && !regenerate) {
    const result = cache.get(cachingKey);
    if (result) {
      setEntry({ status: "ready", data: result });
      debug(`Product #${productId} is already processed returning from cache`, "Worker::reviewsSummaryWorker");
      return;
    }
  }

  setEntry({ status: "loading" });
  try {
    let reviewsResponse: ReviewsResponse = {
      reviewsSummary: [],
      error: null,
      reviewsImages: [],
      ver: VERSION,
      totalReviews: null,
      rating: null
    };

    switch (productStore) {
      case ProductStore.ALI_EXPRESS:
      case ProductStore.ALI_EXPRESS_RUSSIA:
        reviewsResponse = await AliExpressReviewsService.analyze(data);
        break;
      case ProductStore.AMAZON:
        reviewsResponse = await AmazonReviewsService.analyze(data);
        break;
      case ProductStore.EBAY:
        reviewsResponse = await EbayReviewsService.analyze(data);
        break;
      case ProductStore.ALIBABA:
        reviewsResponse = await AlibabaReviewsService.analyze(data);
        break;
      default:
        debug(`Unsupported product store: ${productStore}`);
    }

    if (reviewsResponse.error) {
      logError(
        new Error(
          JSON.stringify(
            {
              productStore,
              productId,
              error: reviewsResponse.error
            },
            null,
            2
          )
        ),
        `reviewsSummaryWorker:: ${reviewsResponse.error}`
      );
      setEntry({ status: "failed", error: reviewsResponse.error });
    } else {
      debug(
        `reviewsSummaryWorker:: reviewsSummary worker Response: reviewsSummary's -> ${reviewsResponse?.reviewsSummary?.length ?? 0}`
      );
      if (!reviewsResponse.unavailable) {
        cache.set(cachingKey, reviewsResponse);
      }
      setEntry({ status: "ready", data: reviewsResponse });
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    setEntry({ status: "failed", error: `Error in reviewsSummaryWorker: ${errorMessage}` });
    logError(error, `reviewsSummaryWorker:: Error in reviewsSummaryWorker: ${errorMessage}`);
  }
};

export const initReviewsSummarizeWorker = async (): Promise<void> => {
  const store = await initReviewSummaryStoreBackend();
  debug("ReviewSummaryStore:: Review Summary Store ready!", store);
  const { onMessage } = definePegasusMessageBus<IReviewSummaryMessageBus>();
  onMessage(ReviewSummaryMessageType.GENERATE_REVIEW_SUMMARY, (dataRequest) =>
    reviewsSummaryWorker(dataRequest, store)
  );
};
