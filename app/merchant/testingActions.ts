"use server";

import { revalidatePath } from "next/cache";
import { uuidSchema } from "@/lib/zod-helpers";
import { getAuthContext, hasMerchantAccess } from "@/lib/auth/session";
import { canAccessShop } from "@/lib/droneRental/access";
import { acceptTestingMode, declineTestingMode, endTestingMode } from "@/lib/droneRental/testingMode";

async function authorize(formData: FormData): Promise<string> {
  const ctx = await getAuthContext();
  if (!hasMerchantAccess(ctx)) throw new Error("Not authorized");
  const shopId = uuidSchema.parse(formData.get("shopId"));
  if (!(await canAccessShop(ctx, shopId))) throw new Error("Not authorized");
  return shopId;
}

/** The merchant accepts the admin's request: the shop is in testing mode. */
export async function acceptTestingAction(formData: FormData): Promise<void> {
  await acceptTestingMode(await authorize(formData));
  revalidatePath("/merchant", "layout");
}

/** Not now. */
export async function declineTestingAction(formData: FormData): Promise<void> {
  await declineTestingMode(await authorize(formData));
  revalidatePath("/merchant", "layout");
}

/** The merchant leaves testing mode: the practice bookings are deleted. */
export async function exitTestingAction(formData: FormData): Promise<void> {
  await endTestingMode(await authorize(formData));
  revalidatePath("/merchant", "layout");
}
