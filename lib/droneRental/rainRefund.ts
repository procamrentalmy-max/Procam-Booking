import "server-only";
import { getStripe, toCents } from "@/lib/stripe/client";
import { createServiceRoleClient } from "@/lib/supabase/service";
import { releaseDepositHold } from "./payment";
import { RAIN_REFUND_PROVIDER, rainRefundAmountMyr, rainRefundEffect, rainRefundedMyr } from "./rainRefundRules";

/** How the rental fee was paid, which decides how the 50% goes back: a card refund through Stripe, or the shop hands the cash / bank transfer back. */
export type RainRefundMethod = "CARD" | "CASH" | "QR" | "TEST";

export type RainRefundInfo = {
  effect: "CANCEL_AND_REFUND" | "REFUND";
  amountMyr: number;
  method: RainRefundMethod;
};

/** What a rain refund would do on this booking, or null when none can be given (not paid, already refunded, cancelled or expired). */
export async function getRainRefundInfo(bookingId: string): Promise<RainRefundInfo | null> {
  return (await getRainRefundState(bookingId)).info;
}

/** Both what a rain refund would do (info, or null when none can be given) and how much has already been given back on this booking. */
export async function getRainRefundState(bookingId: string): Promise<{ info: RainRefundInfo | null; refundedMyr: number; method: RainRefundMethod | null }> {
  const supabase = createServiceRoleClient();
  const [{ data: booking }, { data: payments }] = await Promise.all([
    supabase.from("dr_bookings").select("status,rental_fee_myr").eq("id", bookingId).maybeSingle(),
    supabase.from("dr_payments").select("provider,provider_ref,amount_myr,status").eq("booking_id", bookingId).eq("kind", "RENTAL_FEE"),
  ]);
  const refundedMyr = rainRefundedMyr(payments);
  // The rental fee has to have really been paid: by card, in cash or by QR (a practice booking records a test payment).
  const paid = (payments ?? []).find((p) => p.provider !== RAIN_REFUND_PROVIDER && p.status === "SUCCEEDED");
  const method: RainRefundMethod | null = !paid ? null : paid.provider === "stripe" ? "CARD" : paid.provider === "qr" ? "QR" : paid.provider === "test" ? "TEST" : "CASH";
  const none = { info: null, refundedMyr, method };
  if (!booking || !paid || !method) return none;
  const effect = rainRefundEffect(booking.status, refundedMyr);
  if (!effect) return none;
  const amountMyr = rainRefundAmountMyr(Number(booking.rental_fee_myr));
  if (amountMyr <= 0) return none;
  return { info: { effect, amountMyr, method }, refundedMyr, method };
}

/**
 * Gives the customer 50% of the rental fee back because it is raining. A card payment is refunded through Stripe (the same instant, back to the card);
 * for cash or QR the shop hands the money back and this records it. A booking that was not picked up yet is closed too (the rental does not happen and
 * the deposit hold is released); once the drone is out or back, only the money moves. A booking can only ever have one rain refund.
 */
export async function giveRainRefund(bookingId: string): Promise<RainRefundInfo> {
  const info = await getRainRefundInfo(bookingId);
  if (!info) throw new Error("A rain refund can't be given on this booking: the rental fee isn't paid, it was already refunded, or the booking is cancelled.");
  const supabase = createServiceRoleClient();

  // Claim it first (one row per booking: the provider and reference are unique), so a double tap or two people tapping gives one refund.
  const { data: claim, error: claimError } = await supabase
    .from("dr_payments")
    .insert({ booking_id: bookingId, kind: "RENTAL_FEE", provider: RAIN_REFUND_PROVIDER, provider_ref: `rain-${bookingId}`, amount_myr: info.amountMyr, status: "PENDING" })
    .select("id")
    .single();
  if (claimError || !claim) {
    if (claimError?.code === "23505") throw new Error("This booking already has a rain refund.");
    throw new Error("Could not start the refund. Try again.");
  }

  if (info.method === "CARD") {
    try {
      const { data: fee } = await supabase.from("dr_payments").select("provider_ref").eq("booking_id", bookingId).eq("kind", "RENTAL_FEE").eq("provider", "stripe").eq("status", "SUCCEEDED").maybeSingle();
      if (!fee) throw new Error("The card payment was not found.");
      await getStripe().refunds.create({ payment_intent: fee.provider_ref, amount: toCents(info.amountMyr), metadata: { reason: "rain", booking_id: bookingId } }, { idempotencyKey: `drone-rain-refund-${bookingId}` });
    } catch (err) {
      // Nothing was refunded: let the refund be tried again.
      await supabase.from("dr_payments").delete().eq("id", claim.id);
      console.error("[rain refund] Stripe refused it", bookingId, err);
      throw new Error("The card refund did not go through, so nothing was refunded. Try again in a minute, or refund it in the Stripe dashboard.");
    }
  }

  await supabase.from("dr_payments").update({ status: "REFUNDED" }).eq("id", claim.id);

  if (info.effect === "CANCEL_AND_REFUND") {
    // Closed the way a booking nobody collected is (COMPLETED, no pickup), so the half of the fee that was kept still counts as income and the drone is free again.
    await supabase.from("dr_bookings").update({ status: "COMPLETED" }).eq("id", bookingId).eq("status", "CONFIRMED").is("actual_pickup_time", null);
    await releaseDepositHold(bookingId).catch((err) => console.error("[rain refund] could not release the deposit hold", bookingId, err));
  }
  return info;
}
