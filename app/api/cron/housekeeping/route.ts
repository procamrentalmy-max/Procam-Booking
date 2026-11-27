import { NextResponse } from "next/server";
import { createServiceRoleClient } from "@/lib/supabase/service";
import { promoteBookingToReadyForPickup } from "@/lib/booking/confirm";
import { pruneOldConditionPhotos } from "@/lib/booking/photoRetention";
import { expireUncollectedPickups } from "@/lib/photoPrint/expirePickups";
import { PENDING_PAYMENT_TIMEOUT_MINUTES } from "@/lib/state-machine/booking";
import { logAudit } from "@/lib/audit";
import { expireStalePendingDroneBookings } from "@/lib/droneRental/expire";
import { closeUncollectedDroneBookings } from "@/lib/droneRental/noShow";
import { endExpiredTestingModes } from "@/lib/droneRental/testingMode";
import { sendDueWhatsAppMessages } from "@/lib/whatsapp/notify";

/**
 * Four time-driven jobs that don't belong on any request path:
 *
 * 1. Expire PENDING_PAYMENT bookings older than PENDING_PAYMENT_TIMEOUT_MINUTES
 *    and free the asset they were holding — otherwise an abandoned
 *    checkout griefs a property's whole fleet indefinitely.
 * 2. Promote CONFIRMED bookings whose scheduled start_time has arrived to
 *    READY_FOR_PICKUP (see lib/booking/confirm.ts) — bookings made well
 *    ahead of time stop at CONFIRMED and don't touch their asset's status
 *    until this catches up with them.
 * 3. Prune condition photos beyond each camera's 5 most recent bookings
 *    (see lib/booking/photoRetention.ts) — the only thing in this schema
 *    that grows storage usage without bound.
 * 4. Move DELIVERED photo print orders past their destroy_by deadline into
 *    the wooden box (see lib/photoPrint/expirePickups.ts) — a backstop for
 *    the primary per-visit sweep in app/staff/route/actions.ts, freeing
 *    the numbered pickup slot they were occupying either way.
 * 5. Expire stale PENDING_PAYMENT drone-rental bookings (see
 *    lib/droneRental/expire.ts) — same reasoning as #1, for the dr_bookings
 *    table: an abandoned online booking, or a walk-in whose customer never
 *    finished paying on the merchant's device, would otherwise squat that
 *    drone's slot (and, for a walk-in, the whole drone right now) forever.
 *
 * Schedule this with Vercel Cron (vercel.json) or any external scheduler
 * hitting this URL every few minutes with the CRON_SECRET bearer token.
 * Not run anywhere automatically in this environment — there's no
 * deployment yet for a scheduler to call.
 */
export async function GET(req: Request) {
  const auth = req.headers.get("authorization");
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = createServiceRoleClient();
  const result = { expired: 0, promoted: 0, prunedPhotos: 0, boxedPickups: 0, errors: [] as string[] };

  const staleCutoff = new Date(Date.now() - PENDING_PAYMENT_TIMEOUT_MINUTES * 60_000).toISOString();
  const { data: staleBookings } = await supabase
    .from("bookings")
    .select("id,asset_id")
    .eq("status", "PENDING_PAYMENT")
    .lt("created_at", staleCutoff);

  for (const booking of staleBookings ?? []) {
    try {
      const { error } = await supabase.from("bookings").update({ status: "EXPIRED" }).eq("id", booking.id);
      if (error) throw new Error(error.message);

      await logAudit({
        actorType: "SYSTEM",
        action: "BOOKING_EXPIRED",
        entityType: "booking",
        entityId: booking.id,
        before: { status: "PENDING_PAYMENT" },
        after: { status: "EXPIRED" },
      });

      const { data: asset } = await supabase.from("rental_assets").select("status").eq("id", booking.asset_id).single();
      if (asset?.status === "RESERVED") {
        await supabase.rpc("system_transition_asset_status", {
          p_asset_id: booking.asset_id,
          p_to_status: "AVAILABLE",
          p_actor_type: "SYSTEM",
          p_booking_id: booking.id,
          p_event_type: "BOOKING_EXPIRED",
        });
      }

      result.expired += 1;
    } catch (err) {
      result.errors.push(`expire ${booking.id}: ${(err as Error).message}`);
    }
  }

  const { data: dueBookings } = await supabase
    .from("bookings")
    .select("id")
    .eq("status", "CONFIRMED")
    .lte("start_time", new Date().toISOString());

  for (const booking of dueBookings ?? []) {
    try {
      await promoteBookingToReadyForPickup(booking.id);
      result.promoted += 1;
    } catch (err) {
      result.errors.push(`promote ${booking.id}: ${(err as Error).message}`);
    }
  }

  try {
    const pruneResult = await pruneOldConditionPhotos();
    result.prunedPhotos = pruneResult.deletedPhotos;
    result.errors.push(...pruneResult.errors);
  } catch (err) {
    result.errors.push(`prune photos: ${(err as Error).message}`);
  }

  try {
    const pickupResult = await expireUncollectedPickups();
    result.boxedPickups = pickupResult.boxed;
    result.errors.push(...pickupResult.errors);
  } catch (err) {
    result.errors.push(`box pickups: ${(err as Error).message}`);
  }

  let expiredDroneBookings = 0;
  try {
    const droneResult = await expireStalePendingDroneBookings();
    expiredDroneBookings = droneResult.expired;
    result.errors.push(...droneResult.errors);
  } catch (err) {
    result.errors.push(`expire drone bookings: ${(err as Error).message}`);
  }

  // A drone booking nobody collected by the end of its rental period: closed, and its deposit hold released.
  let uncollected = { closed: 0, released: 0 };
  try {
    const r = await closeUncollectedDroneBookings();
    uncollected = { closed: r.closed, released: r.released };
    result.errors.push(...r.errors);
  } catch (err) {
    result.errors.push(`close uncollected drone bookings: ${(err as Error).message}`);
  }

  // Testing mode left on, or a request nobody answered: ended, and the practice bookings deleted.
  let testingEnded = 0;
  try {
    const r = await endExpiredTestingModes();
    testingEnded = r.ended;
    result.errors.push(...r.errors);
  } catch (err) {
    result.errors.push(`testing mode: ${(err as Error).message}`);
  }

  // WhatsApp reminders (pickup, return, late, deposit nudge): only for customers who asked for them, and only when WhatsApp is connected.
  let whatsappChecked = 0;
  try {
    whatsappChecked = (await sendDueWhatsAppMessages()).checked;
  } catch (err) {
    result.errors.push(`whatsapp: ${(err as Error).message}`);
  }

  return NextResponse.json({ ...result, expiredDroneBookings, uncollectedDroneBookings: uncollected, testingModesEnded: testingEnded, whatsappChecked });
}
