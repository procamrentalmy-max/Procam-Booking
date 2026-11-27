import { createServiceRoleClient } from "@/lib/supabase/service";
import { listTestingStates } from "@/lib/droneRental/testingMode";
import { AutoRefresh } from "@/components/droneRental/AutoRefresh";
import { TestingConsole, type TestingShop } from "./TestingConsole";

export const dynamic = "force-dynamic";

/**
 * Testing mode: practise a handover with a merchant. Ask a merchant to start testing mode (they get a notification and accept), then pick a booking method and a
 * way of paying: the practice booking appears on their phone like a real one, and this page shows what the customer sees. Ending testing mode deletes it all.
 */
export default async function TestingPage() {
  const supabase = createServiceRoleClient();
  const [{ data: links }, states] = await Promise.all([supabase.from("dr_merchant_shops").select("shop_id"), listTestingStates()]);
  const shopIds = [...new Set((links ?? []).map((l) => l.shop_id))];
  const { data: shops } = shopIds.length ? await supabase.from("dr_shops").select("id,name,active").in("id", shopIds).order("name") : { data: [] };
  const byShop = new Map(states.map((s) => [s.shopId, s]));
  const rows: TestingShop[] = (shops ?? []).map((s) => ({ id: s.id, name: s.name, open: s.active, state: byShop.get(s.id)?.status ?? "NONE", since: byShop.get(s.id)?.acceptedAt ?? byShop.get(s.id)?.requestedAt ?? null }));
  // Active ones first, then waiting ones, then the rest by name.
  rows.sort((a, b) => ({ ACTIVE: 0, REQUESTED: 1, NONE: 2 })[a.state] - ({ ACTIVE: 0, REQUESTED: 1, NONE: 2 })[b.state] || a.name.localeCompare(b.name));
  const waiting = rows.some((r) => r.state === "REQUESTED");

  return (
    <div className="max-w-4xl space-y-4 pt-4 pb-10">
      {waiting && <AutoRefresh seconds={4} />}
      <div>
        <h1 className="text-lg font-semibold">Testing mode</h1>
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-zinc-500">
          <li>Ask a merchant to start testing mode: they get a notification on their dashboard and accept it</li>
          <li>Then pick a booking method and a way of paying: the practice booking reaches their phone like a real one, and the customer&apos;s phone is shown here</li>
          <li>Nothing real happens: no card, no message to anyone, and ending testing mode deletes every practice booking</li>
          <li>A practice booking uses a real drone and battery of that location until you end testing mode, and it ends by itself after 3 hours</li>
        </ul>
      </div>
      <TestingConsole shops={rows} />
    </div>
  );
}
