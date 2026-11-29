import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service";
import { primaryButtonClass } from "@/components/formStyles";
import { emailToUsername } from "@/lib/auth/username";
import { setStaffActiveAction, updateWorkerLockersAction } from "./actions";
import { CreateStaffForm } from "./CreateStaffForm";
import { EditLoginForm } from "./EditLoginForm";
import { HOTEL_LOCKERS_ENABLED } from "@/lib/features";
import { SubmitButton } from "@/components/SubmitButton";

export default async function StaffAdminPage() {
  const supabase = await createServerSupabaseClient();
  const [{ data: staff }, { data: workers }, { data: lockers }, { data: assignments }] = await Promise.all([
    supabase.from("staff_users").select("id,auth_user_id,name,role,active,created_at").neq("role", "DRONE_MERCHANT").order("created_at", { ascending: true }),
    supabase.from("workers").select("id,staff_user_id"),
    supabase.from("partners").select("id,name").eq("pickup_method", "LOCKER").eq("status", "ACTIVE").order("name"),
    supabase.from("worker_locker_assignments").select("worker_id,partner_id"),
  ]);

  const workerByStaffId = new Map((workers ?? []).map((w) => [w.staff_user_id, w]));
  const assignedPartnerIdsByWorkerId = new Map<string, Set<string>>();
  for (const a of assignments ?? []) {
    if (!assignedPartnerIdsByWorkerId.has(a.worker_id)) assignedPartnerIdsByWorkerId.set(a.worker_id, new Set());
    assignedPartnerIdsByWorkerId.get(a.worker_id)!.add(a.partner_id);
  }

  const [{ data: allDrones }, { data: allBatteries }] = await Promise.all([supabase.from("dr_drones").select("shop_id,status"), supabase.from("dr_batteries").select("shop_id")]);
  const workingDronesByShop = new Map<string, number>();
  for (const d of allDrones ?? []) if (d.status !== "RETIRED" && d.status !== "LOST") workingDronesByShop.set(d.shop_id, (workingDronesByShop.get(d.shop_id) ?? 0) + 1);
  const batteriesByShop = new Map<string, number>();
  for (const b of allBatteries ?? []) batteriesByShop.set(b.shop_id, (batteriesByShop.get(b.shop_id) ?? 0) + 1);

  const { data: usersPage } = await createServiceRoleClient().auth.admin.listUsers();
  const emailByAuthId = new Map(usersPage?.users.map((u) => [u.id, u.email]));

  return (
    <div className="space-y-6 pt-4">
      <section className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
        <h2 className="mb-3 text-sm font-semibold">Add staff or an admin</h2>
        <CreateStaffForm mode="staff" />
        <p className="mt-2 text-xs text-zinc-500">
          Merchants (locations) are added and managed on the Merchants page. Share the username and password with them directly. Workers don&apos;t manage their own login — use
          &quot;Edit Login&quot; below to change a worker&apos;s username or password later.
        </p>
      </section>

      <section className="space-y-3">
        {(staff ?? []).map((s) => {
          const email = emailByAuthId.get(s.auth_user_id) ?? "";
          const username = emailToUsername(email);
          const mode: "username" | "email" = username ? "username" : "email";
          const identifier = username ?? email;

          return (
            <div key={s.id} className="space-y-3 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-medium text-black dark:text-zinc-50">
                    {s.name}{" "}
                    <span className="text-zinc-400">
                      — {s.role === "ADMIN" ? "Admin" : "Staff"}
                    </span>
                  </p>
                  <p className="text-sm text-zinc-500">
                    {mode === "username" ? `Username: ${identifier}` : identifier || "—"}
                  </p>
                </div>
                <form action={setStaffActiveAction} className="flex items-center gap-2">
                  <input type="hidden" name="id" value={s.id} />
                  <input type="hidden" name="active" value={(!s.active).toString()} />
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      s.active
                        ? "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200"
                        : "bg-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400"
                    }`}
                  >
                    {s.active ? "Active" : "Deactivated"}
                  </span>
                  <SubmitButton className={primaryButtonClass}>
                    {s.active ? "Deactivate" : "Reactivate"}
                  </SubmitButton>
                </form>
              </div>

              <EditLoginForm id={s.id} authUserId={s.auth_user_id} mode={mode} initialIdentifier={identifier} />

              {(() => {
                const worker = workerByStaffId.get(s.id);
                // Locker routes belong to the hotel-locker side, which is paused.
                if (!worker || !HOTEL_LOCKERS_ENABLED) return null;
                const assignedIds = assignedPartnerIdsByWorkerId.get(worker.id) ?? new Set<string>();
                return (
                  <details>
                    <summary className="cursor-pointer text-sm text-zinc-500 underline underline-offset-2">
                      Assigned Lockers
                    </summary>
                    {/*
                      Keyed on the assignment set itself: the outer row's key
                      (s.id) never changes across a save, so without this
                      React reuses the same checkbox DOM nodes and never
                      re-applies defaultChecked from fresh server data.
                    */}
                    <form
                      key={[...assignedIds].sort().join(",")}
                      action={updateWorkerLockersAction}
                      className="mt-2 space-y-2"
                    >
                      <input type="hidden" name="workerId" value={worker.id} />
                      <div className="flex flex-wrap gap-3">
                        {(lockers ?? []).map((locker) => (
                          <label key={locker.id} className="flex items-center gap-1 text-sm">
                            <input
                              type="checkbox"
                              name="partnerIds"
                              value={locker.id}
                              defaultChecked={assignedIds.has(locker.id)}
                            />
                            {locker.name}
                          </label>
                        ))}
                      </div>
                      <p className="text-xs text-zinc-400">
                        None checked = covers every locker (default). Check specific lockers to limit their route to
                        just those.
                      </p>
                      <SubmitButton className={primaryButtonClass}>
                        Save Lockers
                      </SubmitButton>
                    </form>
                  </details>
                );
              })()}
            </div>
          );
        })}
      </section>
    </div>
  );
}
