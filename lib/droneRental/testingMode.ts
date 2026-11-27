import "server-only";
import { randomBytes } from "node:crypto";
import { createServiceRoleClient } from "@/lib/supabase/service";
import { findOrCreateCustomer, createPendingDroneBooking } from "./createBooking";
import { acceptWalkInRequest } from "./walkInRequests";
import { claimBookingSlot } from "./claimSlot";
import { createQrPayment, reserveOnlineQrBookingAndOpenFee } from "./qrPayments";
import { TEST_EMAIL_DOMAIN, isValidTestScenario, type TestBookingMethod, type TestPaymentMethod } from "./testingScenarios";

/**
 * Testing mode: the admin asks a merchant to practise, the merchant accepts, and from then on the admin can make practice bookings (a walk-in customer paying cash,
 * a normal booking paying by QR, a flyer booking...) that the merchant handles on their own phone exactly like real ones. Nothing real is touched: no card, no
 * message to anyone, and ending testing mode deletes everything the practice made.
 *
 * Whether a shop is in testing mode is kept as a small file in the private storage bucket (no database change). Practice rows are told from real ones by the
 * customer's email (see TEST_EMAIL_DOMAIN).
 */

const BUCKET = "drone-checklist-photos";
const FOLDER = "testing";
/** A request the merchant never answers, and a testing mode left on, end by themselves. */
export const REQUEST_TTL_MINUTES = 30;
export const ACTIVE_TTL_HOURS = 3;

export type TestingState = {
  shopId: string;
  status: "REQUESTED" | "ACTIVE";
  requestedAt: string;
  acceptedAt: string | null;
  requestedByStaffId: string;
};

const stateFile = (shopId: string) => `${FOLDER}/${shopId}.json`;

export async function getTestingState(shopId: string): Promise<TestingState | null> {
  const { data, error } = await createServiceRoleClient().storage.from(BUCKET).download(stateFile(shopId));
  if (error || !data) return null;
  try {
    const state = JSON.parse(await data.text()) as TestingState;
    if (state.status === "REQUESTED" && Date.now() - new Date(state.requestedAt).getTime() > REQUEST_TTL_MINUTES * 60_000) return null;
    return state;
  } catch {
    return null;
  }
}

async function writeState(state: TestingState): Promise<void> {
  const { error } = await createServiceRoleClient().storage.from(BUCKET).upload(stateFile(state.shopId), Buffer.from(JSON.stringify(state)), { contentType: "application/json", upsert: true });
  if (error) throw new Error("Could not save testing mode. Try again.");
}

async function clearState(shopId: string): Promise<void> {
  await createServiceRoleClient().storage.from(BUCKET).remove([stateFile(shopId)]);
}

/** The shops that have a testing request or testing mode, with their state. */
export async function listTestingStates(): Promise<TestingState[]> {
  const bucket = createServiceRoleClient().storage.from(BUCKET);
  const { data } = await bucket.list(FOLDER, { limit: 200 });
  const states: TestingState[] = [];
  for (const file of data ?? []) {
    const shopId = file.name.replace(/\.json$/, "");
    if (!/^[0-9a-f-]{36}$/.test(shopId)) continue;
    const state = await getTestingState(shopId);
    if (state) states.push(state);
  }
  return states;
}

/** The admin asks the merchant of a shop to practise: the merchant sees a notification and accepts (or not). */
export async function requestTestingMode(shopId: string, staffId: string): Promise<void> {
  const existing = await getTestingState(shopId);
  if (existing?.status === "ACTIVE") return;
  await writeState({ shopId, status: "REQUESTED", requestedAt: new Date().toISOString(), acceptedAt: null, requestedByStaffId: staffId });
}

/** The merchant accepts: the shop is in testing mode until the admin (or the merchant) ends it. */
export async function acceptTestingMode(shopId: string): Promise<void> {
  const state = await getTestingState(shopId);
  if (!state) throw new Error("There is no testing request for your shop any more.");
  if (state.status === "ACTIVE") return;
  await writeState({ ...state, status: "ACTIVE", acceptedAt: new Date().toISOString() });
}

/** The merchant says not now. */
export async function declineTestingMode(shopId: string): Promise<void> {
  const state = await getTestingState(shopId);
  if (state && state.status === "REQUESTED") await clearState(shopId);
}

/** Ends testing mode for a shop and deletes everything the practice made. */
export async function endTestingMode(shopId: string): Promise<{ bookings: number; errors: string[] }> {
  const result = await cleanupTestData(shopId);
  await clearState(shopId);
  return result;
}

/** Called by the nightly/5-minute cron: ends testing modes that were left on, and drops requests nobody answered. */
export async function endExpiredTestingModes(): Promise<{ ended: number; errors: string[] }> {
  const supabase = createServiceRoleClient();
  const { data } = await supabase.storage.from(BUCKET).list(FOLDER, { limit: 200 });
  let ended = 0;
  const errors: string[] = [];
  for (const file of data ?? []) {
    const shopId = file.name.replace(/\.json$/, "");
    if (!/^[0-9a-f-]{36}$/.test(shopId)) continue;
    const { data: blob } = await supabase.storage.from(BUCKET).download(stateFile(shopId));
    if (!blob) continue;
    let state: TestingState | null = null;
    try {
      state = JSON.parse(await blob.text()) as TestingState;
    } catch {
      await clearState(shopId);
      continue;
    }
    const startedAt = new Date(state.acceptedAt ?? state.requestedAt).getTime();
    const tooOld = state.status === "ACTIVE" ? Date.now() - startedAt > ACTIVE_TTL_HOURS * 3600_000 : Date.now() - startedAt > REQUEST_TTL_MINUTES * 60_000;
    if (!tooOld) continue;
    const r = await endTestingMode(shopId);
    errors.push(...r.errors);
    ended += 1;
  }
  return { ended, errors };
}

/** A fresh test customer: a name that says so, a phone number no real customer has, and an email in TEST_EMAIL_DOMAIN. */
async function createTestCustomer(label: string): Promise<{ id: string; email: string; phone: string }> {
  const phone = `+60100${String(Math.floor(100000 + Math.random() * 900000))}`;
  const email = `test-${randomBytes(4).toString("hex")}@${TEST_EMAIL_DOMAIN}`;
  const id = await findOrCreateCustomer({ name: `TEST ${label}`, phone, email });
  return { id, email, phone };
}

export type TestScenarioResult = { bookingId: string; humanId: string; customerPath: string };

/**
 * One practice booking for a shop that is in testing mode. The customer is made up, no card is touched (the "card" and the deposit hold are recorded as test
 * payments), and the booking is put in the state the chosen booking and payment method have reached at the counter:
 *  - walk-in, cash or e-wallet QR: the shop confirmed the order and the customer is paying: the merchant sees it waiting for payment;
 *  - walk-in, card: paid, ready for the handover;
 *  - normal or flyer booking, card: paid, the customer shows the booking QR;
 *  - normal or flyer booking, e-wallet QR: the drone is reserved and the rental fee is paid by QR, which the merchant confirms at pickup.
 * Returns where the customer's phone starts.
 */
export async function createTestScenario(params: { shopId: string; staffId: string; booking: TestBookingMethod; payment: TestPaymentMethod }): Promise<TestScenarioResult> {
  const { shopId, staffId, booking: method, payment } = params;
  if (!isValidTestScenario(method, payment)) throw new Error("That booking method can't be paid that way.");
  const state = await getTestingState(shopId);
  if (!state || state.status !== "ACTIVE") throw new Error("This shop is not in testing mode: the merchant has not accepted yet.");
  const supabase = createServiceRoleClient();
  // A new practice replaces the one the merchant has not handed over yet, so the practice never runs out of drones.
  await supersedeUnfinishedPractice(shopId);
  const label = method === "WALK_IN" ? "Walk-in" : method === "FLYER" ? "Flyer" : "Online";
  const customer = await createTestCustomer(label);

  let bookingId: string;
  if (method === "WALK_IN") {
    const now = new Date();
    const { data: request, error } = await supabase
      .from("dr_walkin_requests")
      .insert({
        public_token: randomBytes(18).toString("base64url"),
        shop_id: shopId,
        drone_id: null,
        duration_minutes: 60,
        batteries_count: 1,
        drone_model: "NEO2",
        controller_kind: "NONE",
        status: "SUBMITTED",
        customer_name: `TEST ${label}`,
        customer_phone: customer.phone,
        customer_email: customer.email,
        submitted_at: now.toISOString(),
        expires_at: new Date(now.getTime() + 30 * 60_000).toISOString(),
      })
      .select("id")
      .single();
    if (error || !request) throw new Error("Could not make the practice order.");
    const accepted = await acceptWalkInRequest(request.id, staffId);
    bookingId = accepted.bookingId;
  } else {
    const created = await createPendingDroneBooking({
      customerId: customer.id,
      shopId,
      durationMinutes: 60,
      startTime: new Date(),
      batteries: 1,
      model: "NEO2",
      controller: "NONE",
      allowInactiveShop: true,
    });
    bookingId = created.id;
    if (method === "FLYER") {
      const { data: flyer } = await supabase.from("dr_referrers").select("id").eq("active", true).order("created_at", { ascending: true }).limit(1).maybeSingle();
      if (!flyer) throw new Error("There is no flyer place yet. Add one under Flyers first.");
      await supabase.from("dr_bookings").update({ referrer_id: flyer.id }).eq("id", bookingId);
    }
  }

  const { data: b } = await supabase.from("dr_bookings").select("id,human_id,secure_token,shop_id,rental_fee_myr,deposit_myr,source").eq("id", bookingId).single();
  if (!b) throw new Error("Could not make the practice booking.");

  // The customer's "card": a recorded test hold, so the merchant's screens show a deposit held. No card, no Stripe.
  await supabase.from("dr_deposit_authorizations").insert({ booking_id: b.id, provider: "test", provider_ref: `test-hold-${b.id}`, amount_myr: b.deposit_myr, status: "AUTHORIZED" });

  if (payment === "CARD") {
    await supabase.from("dr_payments").insert({ booking_id: b.id, kind: "RENTAL_FEE", provider: "test", provider_ref: `test-fee-${b.id}`, amount_myr: b.rental_fee_myr, status: "SUCCEEDED" });
    const claim = await claimBookingSlot(b.id);
    if (!claim.claimed) throw new Error("No drone is free for the practice booking right now.");
    return { bookingId: b.id, humanId: b.human_id, customerPath: `/rent/b/${b.secure_token}` };
  }

  await supabase.from("dr_bookings").update({ paid_by: payment }).eq("id", b.id).eq("status", "PENDING_PAYMENT");
  if (method === "WALK_IN") {
    if (payment === "QR") await createQrPayment({ shopId, bookingId: b.id, kind: "RENTAL_FEE", amountMyr: Number(b.rental_fee_myr) });
    return { bookingId: b.id, humanId: b.human_id, customerPath: `/rent/b/${b.secure_token}/pay?tips=1` };
  }
  // A normal or flyer booking paid by QR: the drone is reserved now and the shop confirms the fee at pickup.
  if (!(await reserveOnlineQrBookingAndOpenFee({ id: b.id, shop_id: b.shop_id, rental_fee_myr: b.rental_fee_myr }))) throw new Error("No drone is free for the practice booking right now.");
  return { bookingId: b.id, humanId: b.human_id, customerPath: `/rent/b/${b.secure_token}` };
}

/**
 * Closes the practice bookings of a shop that were never handed over (still waiting for payment, or confirmed), with their open QR payments, so the drones they
 * held are free again. A rental already out is left alone: the merchant is in the middle of it.
 */
async function supersedeUnfinishedPractice(shopId: string): Promise<void> {
  const supabase = createServiceRoleClient();
  const { data: customers } = await supabase.from("customers").select("id").like("email", `%@${TEST_EMAIL_DOMAIN}`);
  const customerIds = (customers ?? []).map((c) => c.id);
  if (customerIds.length === 0) return;
  const { data: open } = await supabase.from("dr_bookings").select("id").in("customer_id", customerIds).eq("shop_id", shopId).in("status", ["PENDING_PAYMENT", "CONFIRMED"]);
  const ids = (open ?? []).map((b) => b.id);
  if (ids.length === 0) return;
  await supabase.from("dr_qr_payments").update({ status: "CANCELLED", resolved_at: new Date().toISOString() }).in("booking_id", ids).eq("status", "PENDING");
  await supabase.from("dr_walkin_requests").update({ status: "CANCELLED" }).in("booking_id", ids);
  await supabase.from("dr_bookings").update({ status: "CANCELLED" }).in("id", ids).in("status", ["PENDING_PAYMENT", "CONFIRMED"]);
}

/**
 * Deletes every practice booking of a shop and everything hanging off it, and puts the drones and batteries they used back on the shelf. Safe to run twice.
 */
export async function cleanupTestData(shopId: string): Promise<{ bookings: number; errors: string[] }> {
  const supabase = createServiceRoleClient();
  const errors: string[] = [];
  const note = (what: string, error: { message: string } | null) => {
    if (error) errors.push(`${what}: ${error.message}`);
  };

  const { data: customers } = await supabase.from("customers").select("id").like("email", `%@${TEST_EMAIL_DOMAIN}`);
  const customerIds = (customers ?? []).map((c) => c.id);
  if (customerIds.length === 0) return { bookings: 0, errors };
  const { data: bookings } = await supabase.from("dr_bookings").select("id,status,drone_id").in("customer_id", customerIds).eq("shop_id", shopId);
  const ids = (bookings ?? []).map((b) => b.id);

  if (ids.length) {
    // A rental still out: the drone and its batteries are back on the shelf.
    const out = (bookings ?? []).filter((b) => b.status === "ACTIVE").map((b) => b.drone_id);
    if (out.length) note("drones", (await supabase.from("dr_drones").update({ status: "AVAILABLE" }).in("id", out).eq("status", "RENTED")).error);
    note("batteries", (await supabase.from("dr_batteries").update({ status: "AT_SHOP", current_booking_id: null }).in("current_booking_id", ids)).error);

    const { data: photos } = await supabase.from("dr_checklist_photos").select("storage_path").in("booking_id", ids);
    if ((photos ?? []).length) await supabase.storage.from(BUCKET).remove((photos ?? []).map((p) => p.storage_path));
    for (const table of ["dr_checklist_photos", "dr_checklist_records", "dr_battery_swaps", "dr_qr_payments", "dr_payments", "dr_deposit_authorizations", "wa_messages"] as const) {
      note(table, (await supabase.from(table).delete().in("booking_id", ids)).error);
    }
  }
  note("walk-in orders", (await supabase.from("dr_walkin_requests").delete().eq("shop_id", shopId).like("customer_email", `%@${TEST_EMAIL_DOMAIN}`)).error);
  if (ids.length) note("bookings", (await supabase.from("dr_bookings").delete().in("id", ids)).error);

  // The test customers that no booking uses any more.
  const { data: stillUsed } = await supabase.from("dr_bookings").select("customer_id").in("customer_id", customerIds);
  const used = new Set((stillUsed ?? []).map((r) => r.customer_id));
  const unused = customerIds.filter((id) => !used.has(id));
  if (unused.length) note("customers", (await supabase.from("customers").delete().in("id", unused)).error);
  return { bookings: ids.length, errors };
}
