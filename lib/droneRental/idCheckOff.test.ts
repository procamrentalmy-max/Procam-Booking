import { describe, expect, it } from "vitest";
import { DRONE_ID_CHECK_ENABLED } from "@/lib/features";
import { KYC_PER_BOOKING_MYR, earningsForBooking } from "./earnings";

// The online ID check is off (lib/features.ts) since customers are no longer told about a deposit or a hold, so there is no smaller one to offer: nothing is
// sent to Didit and no check cost is counted. The earnings, income and swap-only tests mock it on to keep covering the cost when it is switched back on.
describe("the optional online ID check", () => {
  it("is off", () => {
    expect(DRONE_ID_CHECK_ENABLED).toBe(false);
    expect(KYC_PER_BOOKING_MYR).toBe(0);
  });
  it("costs nothing on a booking that did not do it", () => {
    const e = earningsForBooking([{ amount: 30, method: "CARD" }]);
    expect(e.costs.kyc).toBe(0);
    // platform 18% (5.40) and the card fee 3.1% + RM1 (1.93), then 50/50
    expect(e.net).toBeCloseTo(30 - 5.4 - 1.93, 10);
  });
  it("costs nothing either while the check is switched off", () => {
    const e = earningsForBooking([{ amount: 30, method: "CARD" }], { kyc: true });
    expect(e.costs.kyc).toBe(0);
  });
});
