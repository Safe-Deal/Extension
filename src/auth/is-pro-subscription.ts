import { SubscriptionStatus } from "@constants/supabase";

export const isProSubscriptionStatus = (status: unknown): boolean =>
  status === SubscriptionStatus.Active || status === SubscriptionStatus.Trialing;
