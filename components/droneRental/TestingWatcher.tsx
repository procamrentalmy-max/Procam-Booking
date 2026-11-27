"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";

/**
 * On the merchant dashboard, looks again every few seconds so a testing request from the admin shows up by itself, and vibrates the phone when it does.
 * (Other merchant screens are left alone: they hold forms.)
 */
export function TestingWatcher({ requested }: { requested: boolean }) {
  const router = useRouter();
  const path = usePathname();

  useEffect(() => {
    if (!requested) return;
    try {
      navigator.vibrate?.([200, 100, 200]);
    } catch {
      // not every phone can
    }
  }, [requested]);

  useEffect(() => {
    if (path !== "/merchant") return;
    const tick = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const id = setInterval(tick, 8000);
    return () => clearInterval(id);
  }, [router, path]);

  return null;
}
