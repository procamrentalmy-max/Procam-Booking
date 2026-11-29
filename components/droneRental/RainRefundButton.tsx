"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { rainRefundAction, type RainRefundResult } from "@/app/merchant/rainRefundActions";
import { pressableClass } from "@/components/formStyles";
import { Spinner } from "@/components/Spinner";
import { formatMyr } from "@/lib/droneRental/pricingRules";

type Props = {
  bookingId: string;
  /** What a rain refund would do now, or null when none can be given (then refundedMyr says what already was). */
  info: { amountMyr: number; effect: "CANCEL_AND_REFUND" | "REFUND"; method: "CARD" | "CASH" | "QR" | "TEST" } | null;
  /** What has already been given back on this booking as a rain refund, and how the rental fee was paid. */
  refundedMyr?: number;
  paidMethod?: "CARD" | "CASH" | "QR" | "TEST" | null;
  /** A smaller button for a list row. */
  compact?: boolean;
};

const WHAT_HAPPENS: Record<"CARD" | "CASH" | "QR" | "TEST", string> = {
  CARD: "It goes back to the customer's card straight away.",
  TEST: "This is a practice booking: nothing is refunded.",
  CASH: "You give the customer that money back now, in cash or by bank transfer or QR.",
  QR: "You give the customer that money back now, by bank transfer or QR.",
};

/** The rain refund: when it rains and the customer can't fly, they get 50% of the rental fee back. Asks to confirm first because it can't be undone. */
export function RainRefundButton({ bookingId, info, refundedMyr = 0, paidMethod = null, compact }: Props) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [pending, start] = useTransition();
  const [result, setResult] = useState<RainRefundResult | null>(null);

  if (result?.ok) {
    return (
      <div role="status" className="space-y-1 rounded-xl border border-green-300 bg-green-50 p-3 text-sm text-green-900 dark:border-green-800 dark:bg-green-950 dark:text-green-100">
        <p className="font-semibold">Rain refund done: {formatMyr(result.amountMyr)}</p>
        <p>{WHAT_HAPPENS[result.method]}</p>
        {result.cancelled && <p>The booking is closed and the deposit hold is released.</p>}
      </div>
    );
  }

  function confirm() {
    start(async () => {
      const r = await rainRefundAction(bookingId);
      setResult(r);
      if (r.ok) router.refresh();
    });
  }

  // Already given (earlier, or a moment ago and the page has reloaded since): nothing more to press.
  if (!info) {
    return refundedMyr > 0 && !compact ? (
      <div role="status" className="space-y-1 rounded-xl border border-sky-300 bg-sky-50 p-3 text-sm text-sky-900 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-100">
        <p className="font-semibold">Rain refund given: {formatMyr(refundedMyr)} (50% of the rental fee)</p>
        {paidMethod && <p>{paidMethod === "CARD" ? "It went back to the customer's card." : paidMethod === "TEST" ? "This is a practice booking: nothing was refunded." : "Make sure the customer has that money back, in cash or by bank transfer or QR."}</p>}
      </div>
    ) : null;
  }
  const { amountMyr, method } = info;
  const cancels = info.effect === "CANCEL_AND_REFUND";

  if (!asking) {
    return (
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setAsking(true)}
          className={compact ? `rounded-full border px-3 py-1 text-xs font-semibold ${pressableClass}` : `flex h-11 w-full items-center justify-center rounded-xl border text-sm font-semibold ${pressableClass}`}
        >
          Raining: refund 50% ({formatMyr(amountMyr)})
        </button>
        {result && !result.ok && (
          <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-2 text-xs text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
            {result.error}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-xl border-2 border-sky-400 bg-sky-50 p-3 text-sm text-sky-950 dark:border-sky-700 dark:bg-sky-950 dark:text-sky-100">
      <p className="font-semibold">Give {formatMyr(amountMyr)} back because it is raining?</p>
      <p>
        That is 50% of the rental fee. {WHAT_HAPPENS[method]} {cancels ? "The booking is closed and the deposit hold is released." : "The rental carries on as it is."} It can only be done once and can&apos;t be undone.
      </p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={pending} onClick={confirm} className="flex h-11 items-center justify-center gap-2 rounded-xl bg-black text-sm font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-black">
          {pending && <Spinner />}
          {pending ? "Refunding…" : `Yes, refund ${formatMyr(amountMyr)}`}
        </button>
        <button type="button" disabled={pending} onClick={() => setAsking(false)} className={`h-11 rounded-xl border text-sm font-semibold ${pressableClass}`}>
          Not now
        </button>
      </div>
      {result && !result.ok && (
        <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-2 text-xs text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
          {result.error}
        </p>
      )}
    </div>
  );
}
