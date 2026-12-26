import React, { useCallback, useEffect, useMemo, useState } from "react";
import { t } from "@constants/messages";
import { browserWindow } from "@utils/dom/html";
import { SiteMetadata } from "@utils/site/site-information";
import { getReviewSummaryKey, useReviewSummaryStore, reviewSummaryStoreReady } from "@store/ReviewSummaryState";
import { definePegasusMessageBus } from "@utils/pegasus/transport";
import { IReviewSummaryMessageBus, ReviewSummaryMessageType } from "@e-commerce/reviews/reviews-worker";
import { ProductStore } from "../../../../../engine/logic/conclusion/conclusion-product-entity.interface";
import { createReviewsSummary, createUnavailableReviewsSummary } from "../../../../../reviews/reviews-utils";
import { LoaderSpinner } from "../../../shared/Loader";
import { ReviewsDetails } from "./ReviewsDetails";
import { ReviewsImages } from "./ReviewsImages";
import { ReviewsImagesBigGallery } from "./ReviewsImagesBigGallery";

interface IReviewsProps {
  productId: string;
  store: ProductStore;
  isGalleryOnly?: boolean;
  isSupplier?: boolean;
  storeFeedbackUrl?: string;
}

export const Reviews = ({ productId, store, isGalleryOnly = false, isSupplier, storeFeedbackUrl }: IReviewsProps) => {
  const summaryKey = getReviewSummaryKey(store, productId);
  const summary = useReviewSummaryStore((state) => state[summaryKey]);
  const [lostSummaryKey, setLostSummaryKey] = useState<string | null>(null);
  const reviewData = summary?.status === "ready" ? summary.data : null;
  const { sendMessage } = definePegasusMessageBus<IReviewSummaryMessageBus>();

  const requestReviewSummary = useCallback(
    (regenerate = false) => {
      if (!store || !productId) return;
      const data = {
        productId,
        document: SiteMetadata.getDomOuterHTML(browserWindow().document),
        siteUrl: SiteMetadata.getURL(),
        store,
        ...(regenerate && { regenerate }),
        ...(isSupplier !== undefined && { isSupplier }),
        ...(storeFeedbackUrl !== undefined && { storeFeedbackUrl })
      };
      const send = () => sendMessage(ReviewSummaryMessageType.GENERATE_REVIEW_SUMMARY, data);
      setLostSummaryKey(null);
      // The browser can stop the service worker before it answers, which rejects the request and leaves
      // this page's entry on "loading". Ask the restarted worker once, because each request is an AI call.
      reviewSummaryStoreReady()
        .then(() => send().catch(send))
        .catch(() => setLostSummaryKey(summaryKey));
    },
    [productId, store, isSupplier, storeFeedbackUrl]
  );

  useEffect(() => {
    requestReviewSummary();
  }, [productId, store]);

  const reviews = useMemo(() => {
    if (!reviewData) return [];
    return reviewData.unavailable
      ? createUnavailableReviewsSummary()
      : createReviewsSummary(reviewData.reviewsSummary || []);
  }, [reviewData]);
  const gallery = reviewData?.reviewsImages || [];

  const memoizedReviews = useMemo(
    () =>
      reviews?.map((review, reviewIndex) => (
        <li className="sd-review-summary__list__section" key={reviewIndex}>
          <h3 className="sd-review-summary__list__section__title">{review.header}</h3>
          <ul className="sd-review-summary__list__section__reasons">
            {review?.items?.map((item, itemIndex) => (
              <li key={itemIndex} className="sd-review-summary__list__section__reasons__item">
                <span
                  className={`sd-review-summary__list__section__reasons__item__bullet sd-review-summary__list__section__reasons__item__bullet--${item.className}`}
                />
                <span className="sd-review-summary__list__section__reasons__item__text">{item.text}</span>
              </li>
            ))}
          </ul>
        </li>
      )) || [],
    [reviews]
  );

  const isLost = lostSummaryKey === summaryKey && summary?.status !== "ready";
  if (summary?.status === "loading" && !isLost) {
    return <LoaderSpinner />;
  }

  if (summary?.status === "failed" || isLost) {
    return (
      <li className="sd-review-summary__list__section" style={{ height: "100%" }}>
        <h3 className="sd-review-summary__list__section__title">&nbsp;</h3>
        <ul className="sd-review-summary__list__section__reasons">
          <li className="sd-review-summary__error">{t("reviews_error")}</li>
        </ul>
      </li>
    );
  }
  if (isGalleryOnly) {
    return <ReviewsImagesBigGallery gallery={gallery} />;
  }

  return (
    <div className="sd-review-summary">
      <ReviewsDetails
        totalReviews={reviewData?.totalReviews?.toString() || null}
        rating={reviewData?.rating?.toString() || null}
        isSupplier={isSupplier}
      />
      <ReviewsImages gallery={gallery} />
      <ul className="sd-review-summary__list">{memoizedReviews}</ul>
      {reviewData?.unavailable && (
        <button type="button" className="sd-review-summary__retry" onClick={() => requestReviewSummary(true)}>
          {t("reviews_retry")}
        </button>
      )}
    </div>
  );
};
