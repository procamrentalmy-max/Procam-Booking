import { createServerSupabaseClient } from "@/lib/supabase/server";
import { ALL_ASSET_STATUSES } from "@/lib/state-machine/asset";
import { inputClass, primaryButtonClass, dangerButtonClass } from "@/components/formStyles";
import { ConfirmSubmitButton } from "@/components/ConfirmSubmitButton";
import { EditModeProvider, DeleteGate } from "@/components/EditMode";
import { createAssetAction, updateAssetAction, transitionAssetAction, deleteAssetAction } from "./actions";
import { SubmitButton } from "@/components/SubmitButton";

export default async function RentalAssetsPage() {
  const supabase = await createServerSupabaseClient();
  const [{ data: assets }, { data: partners }, { data: products }] = await Promise.all([
    // RETIRED = deleted from every admin/customer view (see deleteAssetAction) — leave them out of the list entirely.
    supabase.from("rental_assets").select("*").neq("status", "RETIRED").order("human_id", { ascending: true }),
    supabase.from("partners").select("id,name").order("name", { ascending: true }),
    supabase.from("rental_products").select("id,customer_facing_name").order("customer_facing_name"),
  ]);

  const partnerName = new Map((partners ?? []).map((p) => [p.id, p.name]));
  const productName = new Map((products ?? []).map((p) => [p.id, p.customer_facing_name]));

  return (
    <div className="space-y-6 pt-4">
      <section className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
        <h2 className="mb-3 text-sm font-semibold">New Rental Asset</h2>
        <form action={createAssetAction} className="grid gap-2 sm:grid-cols-5">
          <select name="productId" required className={inputClass}>
            <option value="">Product…</option>
            {(products ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.customer_facing_name}
              </option>
            ))}
          </select>
          <input name="model" placeholder="Model" required className={inputClass} />
          <input name="serialNumber" placeholder="Serial number" required className={inputClass} />
          <select name="partnerId" defaultValue="" className={inputClass}>
            <option value="">Backup fleet (no property)</option>
            {(partners ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <SubmitButton className={primaryButtonClass}>
            Add Asset
          </SubmitButton>
        </form>
      </section>

      <EditModeProvider>
        <section className="space-y-3">
          {(assets ?? []).map((asset) => (
            <div key={asset.id} className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
              <p className="font-medium">
                {asset.human_id} — {asset.model}{" "}
                <span className="text-sm text-zinc-500">({asset.serial_number})</span>
              </p>
              <p className="text-sm text-zinc-500">
                {productName.get(asset.product_id) ?? "Unknown product"} —{" "}
                {asset.partner_id ? partnerName.get(asset.partner_id) ?? "Unknown property" : "Backup fleet"} —{" "}
                <span className="font-medium">{asset.status}</span>
              </p>

              <div className="mt-3 flex flex-wrap gap-4">
                {/*
                  Keyed on the field(s) each form actually edits: the outer
                  row's key (asset.id) never changes across a save, so React
                  would otherwise reuse the same <select>/<input> DOM nodes
                  and never re-apply their defaultValue from fresh server
                  data — the field visibly "snaps back" to whatever it
                  showed before the save even though the save itself worked.
                  Forcing a remount whenever the underlying value changes is
                  the fix.
                */}
                <form key={asset.status} action={transitionAssetAction} className="flex items-center gap-2">
                  <input type="hidden" name="id" value={asset.id} />
                  <select name="toStatus" defaultValue={asset.status} className={inputClass}>
                    {ALL_ASSET_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <SubmitButton className={primaryButtonClass}>
                    Change Status
                  </SubmitButton>
                </form>

                <form
                  key={`${asset.partner_id ?? "none"}:${asset.notes ?? ""}`}
                  action={updateAssetAction}
                  className="flex items-center gap-2"
                >
                  <input type="hidden" name="id" value={asset.id} />
                  <select name="partnerId" defaultValue={asset.partner_id ?? ""} className={inputClass}>
                    <option value="">Backup fleet (no property)</option>
                    {(partners ?? []).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <input name="notes" placeholder="Notes" defaultValue={asset.notes ?? ""} className={inputClass} />
                  <SubmitButton className={primaryButtonClass}>
                    Save
                  </SubmitButton>
                </form>

                <DeleteGate>
                  <form action={deleteAssetAction}>
                    <input type="hidden" name="id" value={asset.id} />
                    <ConfirmSubmitButton
                      confirmMessage={`Delete ${asset.human_id} (${asset.model})? This retires it permanently — it can't be undone.`}
                      className={dangerButtonClass}
                    >
                      Delete
                    </ConfirmSubmitButton>
                  </form>
                </DeleteGate>
              </div>
            </div>
          ))}
        </section>
      </EditModeProvider>
    </div>
  );
}
