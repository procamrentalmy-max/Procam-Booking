"use client";

import type { ButtonHTMLAttributes } from "react";
import { useFormStatus } from "react-dom";
import { Spinner } from "./Spinner";

/**
 * A plain submit button that native-confirms before letting the form
 * actually submit — for destructive actions inside a server-action form,
 * where wiring up a full client-side confirm modal would be overkill.
 * Once confirmed it spins until the action has finished.
 */
export function ConfirmSubmitButton({
  confirmMessage,
  children,
  className = "",
  disabled,
  ...props
}: { confirmMessage: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const { pending } = useFormStatus();
  return (
    <button
      {...props}
      type="submit"
      disabled={pending || disabled}
      aria-busy={pending}
      className={`inline-flex items-center justify-center gap-2 disabled:opacity-50 ${className}`}
      onClick={(e) => {
        if (!window.confirm(confirmMessage)) {
          e.preventDefault();
        }
      }}
    >
      {pending && <Spinner />}
      {children}
    </button>
  );
}
