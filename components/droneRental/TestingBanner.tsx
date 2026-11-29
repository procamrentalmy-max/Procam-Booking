import { createServiceRoleClient } from "@/lib/supabase/service";
import { getAuthContext } from "@/lib/auth/session";
import { getTestingState } from "@/lib/droneRental/testingMode";
import { acceptTestingAction, declineTestingAction, exitTestingAction } from "@/app/merchant/testingActions";
import { SubmitButton } from "@/components/SubmitButton";
import { TestingWatcher } from "./TestingWatcher";

/**
 * At the top of every merchant screen: the admin's request to start testing mode (with Start and Not now), and, once it is on, a bar that says everything is practice.
 */
export async function TestingBanner() {
  const ctx = await getAuthContext();
  if (!ctx || ctx.kind !== "merchant") return null;
  const supabase = createServiceRoleClient();
  const { data: links } = await supabase.from("dr_merchant_shops").select("shop_id").eq("staff_user_id", ctx.staffId);
  const shopIds = (links ?? []).map((l) => l.shop_id);
  if (shopIds.length === 0) return null;
  const [{ data: shops }, states] = await Promise.all([supabase.from("dr_shops").select("id,name").in("id", shopIds), Promise.all(shopIds.map((id) => getTestingState(id)))]);
  const nameOf = new Map((shops ?? []).map((s) => [s.id, s.name]));
  const mine = states.filter((s): s is NonNullable<typeof s> => !!s);
  const requested = mine.filter((s) => s.status === "REQUESTED");
  const active = mine.filter((s) => s.status === "ACTIVE");

  return (
    <>
      <TestingWatcher requested={requested.length > 0} />
      {requested.map((s) => (
        <div key={s.shopId} role="alert" className="mb-3 space-y-3 rounded-2xl border-2 border-amber-400 bg-amber-50 p-4 text-amber-950 shadow-sm dark:border-amber-600 dark:bg-amber-950 dark:text-amber-100">
          <p className="text-base font-bold">ProCam would like to run a test with you</p>
          <p className="text-sm">
            For {nameOf.get(s.shopId) ?? "your location"}. Practice bookings will arrive on this phone and you handle them like real ones. Nothing is real: no customer, no money, no messages. Everything is deleted when it ends.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <form action={acceptTestingAction}>
              <input type="hidden" name="shopId" value={s.shopId} />
              <SubmitButton className="h-12 w-full rounded-xl bg-black text-base font-semibold text-white dark:bg-white dark:text-black">
                Start testing mode
              </SubmitButton>
            </form>
            <form action={declineTestingAction}>
              <input type="hidden" name="shopId" value={s.shopId} />
              <SubmitButton className="h-12 w-full rounded-xl border border-amber-500 bg-white text-base font-semibold text-amber-900 dark:bg-zinc-900 dark:text-amber-200">
                Not now
              </SubmitButton>
            </form>
          </div>
        </div>
      ))}
      {active.map((s) => (
        <div key={s.shopId} className="mb-3 flex items-center justify-between gap-3 rounded-2xl border-2 border-dashed border-amber-500 bg-amber-100 px-4 py-3 text-amber-950 dark:border-amber-600 dark:bg-amber-950 dark:text-amber-100">
          <div className="min-w-0">
            <p className="text-sm font-bold uppercase tracking-wide">Testing mode</p>
            <p className="text-xs">Practice only: nothing here is real. ProCam makes the practice bookings.</p>
          </div>
          <form action={exitTestingAction}>
            <input type="hidden" name="shopId" value={s.shopId} />
            <SubmitButton className="shrink-0 rounded-lg border border-amber-600 bg-white px-3 py-2 text-xs font-semibold dark:bg-zinc-900">
              Stop
            </SubmitButton>
          </form>
        </div>
      ))}
    </>
  );
}
