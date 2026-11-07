import { isProSubscriptionStatus } from "../is-pro-subscription";

describe("isProSubscriptionStatus", () => {
  it("treats an active subscription as Pro", () => {
    expect(isProSubscriptionStatus("active")).toBe(true);
  });

  it("treats a trial as Pro", () => {
    expect(isProSubscriptionStatus("trialing")).toBe(true);
  });

  it("rejects every other status", () => {
    expect(isProSubscriptionStatus("canceled")).toBe(false);
    expect(isProSubscriptionStatus("past_due")).toBe(false);
    expect(isProSubscriptionStatus(undefined)).toBe(false);
  });
});
