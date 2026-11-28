import { describe, expect, it } from "vitest";
import { RAIN_REFUND_PROVIDER, netRentalFeeMyr, rainRefundAmountMyr, rainRefundEffect, rainRefundedMyr } from "./rainRefundRules";

describe("rain refund amount", () => {
  it("is half of the rental fee, to the sen", () => {
    expect(rainRefundAmountMyr(23)).toBe(11.5);
    expect(rainRefundAmountMyr(98)).toBe(49);
    expect(rainRefundAmountMyr(128)).toBe(64);
    expect(rainRefundAmountMyr(15)).toBe(7.5);
    expect(rainRefundAmountMyr(0)).toBe(0);
  });
  it("never gives back more than half when the fee has odd sen", () => {
    expect(rainRefundAmountMyr(10.01)).toBe(5);
    expect(rainRefundAmountMyr(0.01)).toBe(0);
  });
});

describe("net rental fee", () => {
  it("takes the refund off the fee", () => {
    expect(netRentalFeeMyr(23, 11.5)).toBe(11.5);
    expect(netRentalFeeMyr(23, 0)).toBe(23);
  });
  it("is never negative", () => {
    expect(netRentalFeeMyr(10, 20)).toBe(0);
  });
});

describe("what a booking has already had refunded", () => {
  it("adds up only rain refund rows that went through", () => {
    expect(
      rainRefundedMyr([
        { amount_myr: 23, provider: "stripe", status: "SUCCEEDED" },
        { amount_myr: "11.50", provider: RAIN_REFUND_PROVIDER, status: "REFUNDED" },
        { amount_myr: 5, provider: RAIN_REFUND_PROVIDER, status: "PENDING" },
      ]),
    ).toBe(11.5);
    expect(rainRefundedMyr(null)).toBe(0);
  });
});

describe("what the rain refund button does", () => {
  it("cancels a booking that has not been picked up", () => {
    expect(rainRefundEffect("CONFIRMED", 0)).toBe("CANCEL_AND_REFUND");
  });
  it("only returns the money once the drone is out or back", () => {
    expect(rainRefundEffect("ACTIVE", 0)).toBe("REFUND");
    expect(rainRefundEffect("COMPLETED", 0)).toBe("REFUND");
  });
  it("is not offered twice, or on a booking that was never paid", () => {
    expect(rainRefundEffect("CONFIRMED", 11.5)).toBeNull();
    expect(rainRefundEffect("PENDING_PAYMENT", 0)).toBeNull();
    expect(rainRefundEffect("CANCELLED", 0)).toBeNull();
    expect(rainRefundEffect("EXPIRED", 0)).toBeNull();
  });
});
