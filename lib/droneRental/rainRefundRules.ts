// The rain refund: when it rains and the customer cannot fly, the shop (or the admin) gives 50% of the rental fee back.
// Pure rules only (no database), so the amounts and who can get one are easy to test.

/** The share of the rental fee given back when it rains. */
export const RAIN_REFUND_SHARE = 0.5;

/** A rain refund is kept as a row in dr_payments with this provider (kind RENTAL_FEE, status REFUNDED, provider_ref "rain-<booking id>"), so a booking can only have one. */
export const RAIN_REFUND_PROVIDER = "rain-refund";

/** The bookings a rain refund can be given on: paid, and not yet cancelled or expired. */
export const RAIN_REFUND_STATUSES = ["CONFIRMED", "ACTIVE", "COMPLETED"] as const;

/** 50% of the rental fee in ringgit, to the sen (RM23 gives RM11.50). */
export function rainRefundAmountMyr(rentalFeeMyr: number): number {
  return Math.floor(rentalFeeMyr * RAIN_REFUND_SHARE * 100 + 1e-6) / 100;
}

/** The rental fee the customer really paid once a rain refund is taken off (never below zero). */
export function netRentalFeeMyr(rentalFeeMyr: number, refundedMyr: number): number {
  return Math.max(0, Math.round((rentalFeeMyr - refundedMyr) * 100) / 100);
}

type PaymentLike = { amount_myr: number | string; provider: string | null; status?: string | null };

/** What a booking's payment rows say has already been given back as a rain refund. */
export function rainRefundedMyr(payments: PaymentLike[] | null | undefined): number {
  return (payments ?? []).filter((p) => p.provider === RAIN_REFUND_PROVIDER && p.status !== "FAILED" && p.status !== "PENDING").reduce((sum, p) => sum + Number(p.amount_myr), 0);
}

/**
 * What pressing the rain-refund button does on a booking in this state: before pickup the rental does not happen (the booking is closed as not collected and the
 * deposit hold released); once the drone is out, or back, only the 50% is returned. null when no rain refund is possible any more.
 */
export function rainRefundEffect(status: string, alreadyRefundedMyr: number): "CANCEL_AND_REFUND" | "REFUND" | null {
  if (alreadyRefundedMyr > 0) return null;
  if (status === "CONFIRMED") return "CANCEL_AND_REFUND";
  if (status === "ACTIVE" || status === "COMPLETED") return "REFUND";
  return null;
}
