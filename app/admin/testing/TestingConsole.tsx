"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { inputClass, pressableClass, primaryButtonClass } from "@/components/formStyles";
import { Spinner } from "@/components/Spinner";
import { TEST_BOOKING_METHODS, TEST_PAYMENT_METHODS, type TestBookingMethod, type TestPaymentMethod } from "@/lib/droneRental/testingScenarios";
import { endTestingAction, requestTestingAction, startScenarioAction, type ScenarioResult } from "./actions";

export type TestingShop = { id: string; name: string; open: boolean; state: "NONE" | "REQUESTED" | "ACTIVE"; since: string | null };

const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-sm font-medium ${on ? "border-black bg-black text-white dark:border-white dark:bg-white dark:text-black" : pressableClass}`;

/** The testing screen: who is in testing mode, the booking and payment choice, and the customer's phone for the practice booking just made. */
export function TestingConsole({ shops }: { shops: TestingShop[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [shopId, setShopId] = useState(shops.find((s) => s.state !== "NONE")?.id ?? shops[0]?.id ?? "");
  const [booking, setBooking] = useState<TestBookingMethod | null>(null);
  const [payment, setPayment] = useState<TestPaymentMethod | null>(null);
  const [scenario, setScenario] = useState<Extract<ScenarioResult, { ok: true }> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const shop = shops.find((s) => s.id === shopId) ?? null;
  const payments = booking ? TEST_PAYMENT_METHODS[booking] : [];

  // Which button was pressed, so only that one spins while the others just wait.
  const [working, setWorking] = useState<string | null>(null);
  const spinning = (key: string) => pending && working === key;

  function run<T extends { ok: boolean }>(key: string, fn: () => Promise<T>, then?: (r: T) => void) {
    setError(null);
    setWorking(key);
    start(async () => {
      const r = await fn();
      if (!r.ok) setError((r as unknown as { error: string }).error);
      else then?.(r);
      router.refresh();
    });
  }

  if (shops.length === 0) return <p className="rounded-xl border border-zinc-200 p-4 text-sm text-zinc-500 dark:border-zinc-800">No location has a merchant yet. Add a merchant first.</p>;

  return (
    <div className="grid gap-5 md:grid-cols-[1fr_390px]">
      <div className="space-y-4">
        <div className="space-y-2 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
          <label className="block text-xs font-semibold uppercase tracking-wide text-zinc-500">Location</label>
          <select
            value={shopId}
            onChange={(e) => {
              setShopId(e.target.value);
              setScenario(null);
              setBooking(null);
              setPayment(null);
              setError(null);
            }}
            className={`w-full ${inputClass}`}
          >
            {shops.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.state === "ACTIVE" ? " — testing mode on" : s.state === "REQUESTED" ? " — waiting for the merchant" : ""}
                {s.open ? "" : " (not open to customers)"}
              </option>
            ))}
          </select>

          {shop?.state === "NONE" && (
            <div className="space-y-2 pt-1">
              <p className="text-sm text-zinc-500">Not in testing mode. The merchant gets a notification and has to accept it.</p>
              <button type="button" disabled={pending} onClick={() => run("request", () => requestTestingAction(shop.id))} className={`flex w-full items-center justify-center gap-2 ${primaryButtonClass} h-11 rounded-full disabled:opacity-50`}>
                {spinning("request") && <Spinner />}
                Start testing mode
              </button>
            </div>
          )}
          {shop?.state === "REQUESTED" && (
            <div className="space-y-2 pt-1">
              <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
                Waiting for the merchant to accept. They see the notification at the top of their dashboard. This page updates by itself.
              </p>
              <button type="button" disabled={pending} onClick={() => run("cancel", () => endTestingAction(shop.id))} className={`flex w-full items-center justify-center gap-2 rounded-full border py-2.5 text-sm font-semibold disabled:opacity-50 ${pressableClass}`}>
                {spinning("cancel") && <Spinner />}
                Cancel the request
              </button>
            </div>
          )}
          {shop?.state === "ACTIVE" && (
            <div className="flex items-center justify-between gap-3 pt-1">
              <p className="rounded-lg border border-green-300 bg-green-50 px-3 py-2 text-sm font-semibold text-green-900 dark:border-green-800 dark:bg-green-950 dark:text-green-100">Testing mode is on</p>
              <button
                type="button"
                disabled={pending}
                onClick={() =>
                  run(
                    "end",
                    () => endTestingAction(shop.id),
                    () => {
                      setScenario(null);
                      setBooking(null);
                      setPayment(null);
                    },
                  )
                }
                className={`flex items-center justify-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold disabled:opacity-50 ${pressableClass}`}
              >
                {spinning("end") && <Spinner />}
                End testing mode
              </button>
            </div>
          )}
        </div>

        {shop?.state === "ACTIVE" && (
          <div className="space-y-4 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">1. Booking method</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {TEST_BOOKING_METHODS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setBooking(m.id);
                      setPayment(null);
                    }}
                    className={chip(booking === m.id)}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              {booking && <p className="mt-2 text-xs text-zinc-500">{TEST_BOOKING_METHODS.find((m) => m.id === booking)?.note}</p>}
            </div>
            {booking && (
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">2. How they pay</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {payments.map((p) => (
                    <button key={p.id} type="button" onClick={() => setPayment(p.id)} className={chip(payment === p.id)}>
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {booking && payment && (
              <button
                type="button"
                disabled={pending}
                onClick={() => run("scenario", () => startScenarioAction(shop.id, booking, payment), (r) => setScenario(r as Extract<ScenarioResult, { ok: true }>))}
                className={`flex w-full items-center justify-center gap-2 ${primaryButtonClass} h-11 rounded-full disabled:opacity-50`}
              >
                {spinning("scenario") && <Spinner />}
                {spinning("scenario") ? "Making the practice booking…" : "Start this test"}
              </button>
            )}
          </div>
        )}

        {error && (
          <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
            {error}
          </p>
        )}

        {scenario && (
          <div className="space-y-2 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
            <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">What the merchant does ({scenario.humanId})</p>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-zinc-700 dark:text-zinc-300">
              {scenario.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          </div>
        )}
      </div>

      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Customer&apos;s phone</p>
        {scenario ? (
          <>
            <p className="mb-2 text-xs text-zinc-500">{scenario.start}</p>
            <div className="overflow-hidden rounded-[28px] border-4 border-zinc-800 bg-white shadow-lg dark:border-zinc-600">
              <iframe key={scenario.path} title="The customer's phone" src={scenario.path} className="block h-[760px] w-full bg-white" />
            </div>
          </>
        ) : (
          <div className="flex h-[360px] items-center justify-center rounded-[28px] border-4 border-dashed border-zinc-300 p-6 text-center text-sm text-zinc-400 dark:border-zinc-700">
            Choose a booking method and a way of paying, then Start this test. The customer&apos;s screen appears here.
          </div>
        )}
      </div>
    </div>
  );
}
