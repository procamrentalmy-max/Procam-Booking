"use server";

import { revalidatePath } from "next/cache";
import { uuidSchema } from "@/lib/zod-helpers";
import { getAuthContext, hasMerchantAccess } from "@/lib/auth/session";
import { canAccessShop } from "@/lib/droneRental/access";
import { createServiceRoleClient } from "@/lib/supabase/service";
import { giveRainRefund, type RainRefundMethod } from "@/lib/droneRental/rainRefund";

export type RainRefundResult = { ok: true; amountMyr: number; method: RainRefundMethod; cancelled: boolean } | { ok: false; error: string };

/** It is raining: gives the customer 50% of the rental fee back. The shop's own merchant or the admin can do it, once per booking. */
export async function rainRefundAction(bookingId: string): Promise<RainRefundResult> {
  try {
    const ctx = await getAuthContext();
    if (!hasMerchantAccess(ctx)) return { ok: false, error: "Not authorized" };
    const id = uuidSchema.parse(bookingId);
    const supabase = createServiceRoleClient();
    const { data: booking } = await supabase.from("dr_bookings").select("shop_id,secure_token").eq("id", id).maybeSingle();
    if (!booking) return { ok: false, error: "Booking not found." };
    if (!(await canAccessShop(ctx, booking.shop_id))) return { ok: false, error: "Not authorized" };

    const info = await giveRainRefund(id);
    revalidatePath("/merchant", "layout");
    revalidatePath("/admin/drone-rental", "layout");
    revalidatePath(`/rent/b/${booking.secure_token}`);
    return { ok: true, amountMyr: info.amountMyr, method: info.method, cancelled: info.effect === "CANCEL_AND_REFUND" };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Could not give the refund. Try again." };
  }
}
