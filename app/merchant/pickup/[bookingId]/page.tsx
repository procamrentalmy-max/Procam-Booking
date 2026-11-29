import { notFound } from "next/navigation";
import { PendingLink } from "@/components/PendingLink";
import { PARTNER_SHARE_REFERRED } from "@/lib/droneRental/earnings";
import { REFERRER_SHARE } from "@/lib/referral";
import { createServiceRoleClient } from "@/lib/supabase/service";
import { controllerDepositFor, controllerProfileFor, formatMyr, includesController, isDailyBooking, modelProfile, storedController, wasIdChecked } from "@/lib/droneRental/pricingRules";
import { listChargedBatteries } from "@/lib/droneRental/batteries";
import { batteryLabel } from "@/lib/droneRental/format";
import { checklistForRental } from "@/lib/droneRental/checklist";
import { checkWind } from "@/lib/droneRental/wind";
import { needsDepositConfirmation } from "@/lib/droneRental/payment";
import { pendingRentalFeeQr } from "@/lib/droneRental/qrPayments";
import { getRainRefundState } from "@/lib/droneRental/rainRefund";
import { RainRefundButton } from "@/components/droneRental/RainRefundButton";
import { formatWind } from "@/lib/droneRental/windRules";
import { formatMalaysiaTime } from "@/lib/i18n/locale";
import { PickupForm } from "./PickupForm";

export default async function MerchantPickupPage({ params }: { params: Promise<{ bookingId: string }> }) {
  const { bookingId } = await params;
  const supabase = createServiceRoleClient();

  const { data: booking } = await supabase
    .from("dr_bookings")
    .select("id,referrer_id,status,shop_id,customer_id,drone_id,start_time,end_time,deposit_myr,batteries_count,drone_model,controller_kind,controller_id")
    .eq("id", bookingId)
    .maybeSingle();
  if (!booking) notFound();
  const profile = modelProfile(booking.drone_model);
  // A drone rented without a controller goes out as the drone and batteries only.
  const controller = storedController(booking.drone_model, booking.controller_kind);
  const withController = includesController(booking.drone_model, controller);
  const controllerProfile = controllerProfileFor(booking.drone_model, controller);
  const daily = isDailyBooking(booking);

  const [{ data: customer }, { data: drone }, { data: items }, { data: hold }, { data: controllerUnit }] = await Promise.all([
    supabase.from("customers").select("name,phone").eq("id", booking.customer_id).single(),
    supabase.from("dr_drones").select("human_id").eq("id", booking.drone_id).single(),
    supabase.from("dr_checklist_items").select("item_key,label").eq("active", true).contains("applies_to", [profile.key]).order("sort_order"),
    supabase.from("dr_deposit_authorizations").select("status").eq("booking_id", bookingId).maybeSingle(),
    // The shop's controller set aside for this booking when it was made (older bookings have none recorded).
    booking.controller_id ? supabase.from("dr_controllers").select("human_id").eq("id", booking.controller_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);

  const holdOnFile = hold?.status === "AUTHORIZED";
  // A card booking whose deposit hold didn't go on: the customer has to confirm it on their phone before the drone goes out.
  const holdMissing = await needsDepositConfirmation(bookingId);
  // An online booking whose customer pays the rental fee by QR: the shop checks their paid screen before the drone goes out.
  const feeQr = booking.status === "CONFIRMED" ? await pendingRentalFeeQr(bookingId) : null;
  // It is raining and the customer can't fly: they get 50% of the fee back and the booking is closed.
  const rain = await getRainRefundState(bookingId);

  // The wind at the shop for the next hour: a drone shouldn't go out when it is stronger than the drone can fly in.
  const wind = booking.status === "CONFIRMED" ? await checkWind(booking.shop_id, booking.drone_model, new Date(), new Date(Date.now() + 60 * 60_000)) : null;

  // Every charged battery at the shop that fits this drone: the merchant picks which ones to hand out.
  const options = booking.status === "CONFIRMED" ? await listChargedBatteries(booking.drone_id) : [];

  const summary = (
    <>
      <div className="rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <p className="text-lg font-semibold text-black dark:text-zinc-50">{customer?.name ?? "—"}</p>
        <p className="text-sm text-zinc-500">{customer?.phone ?? "—"}</p>
        {booking.referrer_id && (
          <p className="mt-2 inline-block rounded-md bg-emerald-100 px-2 py-1 text-xs font-semibold text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200">
            Came from a flyer: you earn {Math.round(PARTNER_SHARE_REFERRED * 100)}% of the profit on it (flyer place {Math.round(REFERRER_SHARE * 100)}%)
          </p>
        )}
      </div>

      <div className="rounded-2xl border-2 border-black bg-white p-4 dark:border-white dark:bg-zinc-900">
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Hand over</p>
        <ul className="mt-2 space-y-1 text-base font-semibold text-black dark:text-zinc-50">
          <li>
            Drone {drone?.human_id ?? "—"} <span className="font-normal text-zinc-500">({profile.shortName})</span>
          </li>
          {withController ? (
            <li>
              {controllerUnit ? `${controllerProfile?.name} ${controllerUnit.human_id}` : controllerProfile?.name}
            </li>
          ) : (
            <li>
              No controller <span className="font-normal text-zinc-500">(the customer flies it from their own phone)</span>
            </li>
          )}
          <li>
            {booking.batteries_count} {booking.batteries_count === 1 ? "battery" : "batteries"} <span className="font-normal text-zinc-500">(you pick them below)</span>
          </li>
          {daily && (
            <li>
              A charger <span className="font-normal text-zinc-500">(a daily rental: the customer is out for the whole day or more, back by {formatMalaysiaTime(new Date(booking.end_time), "en")})</span>
            </li>
          )}
        </ul>
        <p className="mt-2 text-xs text-zinc-500">{daily ? "Nothing else goes out — no case." : "Nothing else goes out — no case, no charging cable."}</p>
      </div>

      {wind?.tooWindy && wind.windMps !== null && wind.limitMps !== null && (
        <p className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm font-semibold text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
          Too windy to fly right now: {formatWind(wind.windMps)}, and the {profile.shortName} can fly in {formatWind(wind.limitMps)} at most. Don&apos;t hand it over.
        </p>
      )}

      {feeQr && (
        <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          <p className="font-semibold">The customer pays the rental fee ({formatMyr(feeQr.amountMyr)}) by QR</p>
          <p>Ask to see the paid screen from their banking app, then confirm it. Hand over the drone only after that.</p>
          <PendingLink href={`/merchant/qr-payment/${feeQr.id}`} className="flex h-11 items-center justify-center rounded-xl bg-black text-sm font-semibold text-white dark:bg-white dark:text-black">
            Check their QR payment
          </PendingLink>
        </div>
      )}

      {(booking.status === "CONFIRMED" || rain.refundedMyr > 0) && <RainRefundButton bookingId={booking.id} info={rain.info} refundedMyr={rain.refundedMyr} paidMethod={rain.method} />}

      {holdOnFile ? (
        <p className="rounded-xl border border-green-300 bg-green-50 p-3 text-sm text-green-900 dark:border-green-800 dark:bg-green-950 dark:text-green-200">
          <span className="font-semibold">Deposit held: {formatMyr(booking.deposit_myr)}</span> ({withController ? <>drone {formatMyr(profile.depositDroneMyr)} + {controllerProfile?.shortName} {formatMyr(controllerDepositFor(booking.drone_model, controller))}</> : <>drone only</>}){wasIdChecked(booking.drone_model, controller, booking.deposit_myr) && " ID checked: 40% of the full deposit."}
        </p>
      ) : (
        <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          <span className="font-semibold">No card hold on file</span> for this booking — expected deposit is {formatMyr(booking.deposit_myr)}.{" "}
          {holdMissing
            ? "The customer's bank didn't accept the hold. Ask them to open their booking link on their phone and tap Confirm deposit. Hand over once this turns green."
            : "Sort that out before handing anything over."}
        </p>
      )}
    </>
  );

  return (
    <div className="space-y-4 pt-4">
      <PickupForm
        bookingId={booking.id}
        checklistItems={checklistForRental(items ?? [], controller, daily)}
        disabled={booking.status !== "CONFIRMED" || holdMissing || !!feeQr}
        batteriesCount={booking.batteries_count}
        photosRequired={profile.photosRequired}
        model={profile.key}
        controller={controller}
        batteryOptions={options.map((b) => ({ id: b.id, label: batteryLabel(b) }))}
        summary={summary}
      />
    </div>
  );
}
