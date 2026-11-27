"use server";

import { revalidatePath } from "next/cache";
import { uuidSchema } from "@/lib/zod-helpers";
import { getAuthContext, isAdmin } from "@/lib/auth/session";
import { endTestingMode, createTestScenario, requestTestingMode } from "@/lib/droneRental/testingMode";
import { isValidTestScenario, testScenarioSteps, testScenarioStart, type TestBookingMethod, type TestPaymentMethod } from "@/lib/droneRental/testingScenarios";

/** Admin > Testing mode. Actions return { ok, error } (never throw), so a refusal reaches the screen on the live site. */
export type TestingResult = { ok: true } | { ok: false; error: string };
export type ScenarioResult = { ok: true; path: string; humanId: string; steps: string[]; start: string } | { ok: false; error: string };

async function admin() {
  const ctx = await getAuthContext();
  return isAdmin(ctx) && ctx ? ctx : null;
}

function refresh() {
  revalidatePath("/admin/testing");
  revalidatePath("/merchant", "layout");
}

/** Sends the merchant of this location a notification asking to start testing mode. */
export async function requestTestingAction(shopId: string): Promise<TestingResult> {
  const ctx = await admin();
  if (!ctx) return { ok: false, error: "Not authorized." };
  try {
    await requestTestingMode(uuidSchema.parse(shopId), ctx.staffId);
    refresh();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Something went wrong." };
  }
}

/** Ends testing mode for the location and deletes every practice booking. */
export async function endTestingAction(shopId: string): Promise<TestingResult> {
  if (!(await admin())) return { ok: false, error: "Not authorized." };
  try {
    const r = await endTestingMode(uuidSchema.parse(shopId));
    refresh();
    return r.errors.length ? { ok: false, error: `Testing mode ended, but some practice data could not be removed: ${r.errors.join("; ")}` } : { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Something went wrong." };
  }
}

/** Makes one practice booking and says where the customer's phone starts. */
export async function startScenarioAction(shopId: string, booking: string, payment: string): Promise<ScenarioResult> {
  const ctx = await admin();
  if (!ctx) return { ok: false, error: "Not authorized." };
  if (!isValidTestScenario(booking, payment)) return { ok: false, error: "Pick a booking method and a way of paying." };
  try {
    const r = await createTestScenario({ shopId: uuidSchema.parse(shopId), staffId: ctx.staffId, booking: booking as TestBookingMethod, payment: payment as TestPaymentMethod });
    refresh();
    return { ok: true, path: r.customerPath, humanId: r.humanId, steps: testScenarioSteps(booking as TestBookingMethod, payment as TestPaymentMethod), start: testScenarioStart(booking as TestBookingMethod, payment as TestPaymentMethod) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Something went wrong." };
  }
}
