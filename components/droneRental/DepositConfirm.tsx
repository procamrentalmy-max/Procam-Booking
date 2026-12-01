"use client";

import { useState } from "react";
import { PaymentForm } from "@/components/PaymentForm";
import { startDepositConfirmationAction } from "@/app/rent/b/[token]/pay/actions";
import { droneText } from "@/lib/i18n/drone";
import type { Locale } from "@/lib/i18n/locale";
import { FaqLink } from "@/components/droneRental/FaqLink";

/**
 * Shown on a paid booking whose card check didn't go through by itself (the bank refused it or wants the customer to approve it).
 * The customer confirms the card here, with the same card or another one. The customer is told nothing about a deposit, a hold or an amount.
 */
export function DepositConfirm({ token, returnUrl, locale = "en" }: { token: string; returnUrl: string; locale?: Locale }) {
  const t = droneText(locale).deposit;
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setLoading(true);
    setError(null);
    try {
      const { clientSecret: secret } = await startDepositConfirmationAction(token);
      setClientSecret(secret);
    } catch {
      setError(t.error);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950">
      <p className="text-base font-semibold text-amber-900 dark:text-amber-200">{t.title}</p>
      <p className="text-sm text-amber-800 dark:text-amber-300">{t.text}</p>
      {clientSecret ? (
        <PaymentForm clientSecret={clientSecret} returnUrl={returnUrl} locale={locale} buttonLabel={t.confirm} />
      ) : (
        <>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <button
            type="button"
            onClick={start}
            disabled={loading}
            className="w-full rounded-full bg-black py-3 font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-black"
          >
            {loading ? t.wait : t.button}
          </button>
        </>
      )}
      <FaqLink locale={locale} />
    </div>
  );
}
