import { notFound } from "next/navigation";
import { PARTNER_SHARE_REFERRED } from "@/lib/droneRental/earnings";
import { REFERRER_SHARE } from "@/lib/referral";
import { createServiceRoleClient } from "@/lib/supabase/service";
import { controllerProfileFor, includesController, isDailyBooking, modelProfile, storedController, wasIdChecked } from "@/lib/droneRental/pricingRules";
import { checklistForRental } from "@/lib/droneRental/checklist";
import { batteryLabel } from "@/lib/droneRental/format";
import { getRainRefundState } from "@/lib/droneRental/rainRefund";
import { RainRefundButton } from "@/components/droneRental/RainRefundButton";
import { ReturnForm } from "./ReturnForm";

export default async function MerchantReturnPage({ params }: { params: Promise<{ bookingId: string }> }) {
  const { bookingId } = await params;
  const supabase = createServiceRoleClient();

  const { data: booking } = await supabase.from("dr_bookings").select("id,referrer_id,deposit_myr,status,customer_id,drone_id,batteries_count,drone_model,controller_kind,controller_id").eq("id", bookingId).maybeSingle();
  if (!booking) notFound();
  const profile = modelProfile(booking.drone_model);
  const controller = storedController(booking.drone_model, booking.controller_kind);
  const withController = includesController(booking.drone_model, controller);
  const controllerProfile = controllerProfileFor(booking.drone_model, controller);
  const daily = isDailyBooking(booking);
  // It rained during the rental: the customer gets 50% of the fee back (offered while the drone is out, and after it is back).
  const rain = await getRainRefundState(bookingId);

  const [{ data: customer }, { data: drone }, { data: items }, { data: hold }, { data: heldBatteries }, { data: controllerUnit }] = await Promise.all([
    supabase.from("customers").select("name,phone").eq("id", booking.customer_id).single(),
    supabase.from("dr_drones").select("human_id").eq("id", booking.drone_id).single(),
    supabase.from("dr_checklist_items").select("item_key,label").eq("active", true).contains("applies_to", [profile.key]).order("sort_order"),
    supabase.from("dr_deposit_authorizations").select("status").eq("booking_id", bookingId).maybeSingle(),
    supabase.from("dr_batteries").select("id,human_id,name").eq("current_booking_id", bookingId).eq("status", "WITH_CUSTOMER").order("human_id"),
    booking.controller_id ? supabase.from("dr_controllers").select("human_id").eq("id", booking.controller_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);

  return (
    <div className="space-y-4 pt-4">
      <div className="rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <p className="text-lg font-semibold text-black dark:text-zinc-50">{customer?.name ?? "—"}</p>
        <p className="text-sm text-zinc-500">{customer?.phone ?? "—"}</p>
        {booking.referrer_id && (
          <p className="mt-2 inline-block rounded-md bg-emerald-100 px-2 py-1 text-xs font-semibold text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200">
            Came from a flyer: you earn {Math.round(PARTNER_SHARE_REFERRED * 100)}% of the profit on it (flyer place {Math.round(REFERRER_SHARE * 100)}%)
          </p>
        )}
        <p className="mt-2 inline-block rounded-md bg-zinc-100 px-2 py-1 text-sm font-semibold dark:bg-zinc-800">
          {drone?.human_id ?? "—"} · {profile.shortName}
        </p>
        {booking.status === "ACTIVE" && withController && controllerUnit && (
          <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-400">
            {controllerProfile?.shortName}: <span className="font-semibold text-black dark:text-zinc-50">{controllerUnit.human_id}</span>
          </p>
        )}
        {booking.status === "ACTIVE" && (heldBatteries ?? []).length > 0 && (
          <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-400">
            Take back: <span className="font-semibold text-black dark:text-zinc-50">{[...(heldBatteries ?? []).map(batteryLabel), ...(daily ? ["the charger"] : [])].join(", ").replace(/, ([^,]*)$/, " and $1")}</span>
          </p>
        )}
      </div>
      {(rain.info?.effect === "REFUND" || rain.refundedMyr > 0) && <RainRefundButton bookingId={booking.id} info={rain.info} refundedMyr={rain.refundedMyr} paidMethod={rain.method} />}
      <ReturnForm
        bookingId={booking.id}
        checklistItems={checklistForRental(items ?? [], controller, daily)}
        disabled={booking.status !== "ACTIVE"}
        holdOnFile={hold?.status === "AUTHORIZED"}
        idChecked={wasIdChecked(profile.key, controller, booking.deposit_myr)}
        model={profile.key}
        controller={controller}
        controllerCode={controllerUnit?.human_id ?? null}
      />
    </div>
  );
}
