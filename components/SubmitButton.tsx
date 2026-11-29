"use client";

import type { ButtonHTMLAttributes } from "react";
import { useFormStatus } from "react-dom";
import { Spinner } from "./Spinner";

/**
 * A submit button for a form that runs a server action (`<form action={...}>`): once pressed it dims and spins until the action has finished, so
 * nobody wonders whether the tap worked or presses it twice. Must sit inside the form it submits.
 */
export function SubmitButton({ children, className = "", disabled, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  const { pending } = useFormStatus();
  return (
    <button {...props} type="submit" disabled={pending || disabled} aria-busy={pending} className={`inline-flex items-center justify-center gap-2 disabled:opacity-50 ${className}`}>
      {pending && <Spinner />}
      {children}
    </button>
  );
}
