import { describe, expect, it } from "vitest";
import { TEST_BOOKING_METHODS, TEST_EMAIL_DOMAIN, TEST_PAYMENT_METHODS, isTestEmail, isValidTestScenario, testScenarioSteps, testScenarioStart } from "./testingScenarios";

describe("test customers", () => {
  it("are told from real ones by the email domain only", () => {
    expect(isTestEmail(`test-1a2b@${TEST_EMAIL_DOMAIN}`)).toBe(true);
    expect(isTestEmail(`TEST-1A2B@${TEST_EMAIL_DOMAIN.toUpperCase()}`)).toBe(true);
    expect(isTestEmail("aina@gmail.com")).toBe(false);
    expect(isTestEmail(`x@${TEST_EMAIL_DOMAIN}.com`)).toBe(false);
    expect(isTestEmail("testing.procam.invalid")).toBe(false);
    expect(isTestEmail(null)).toBe(false);
    expect(isTestEmail(undefined)).toBe(false);
  });
});

describe("the practice bookings", () => {
  it("offer cash only to a walk-in customer", () => {
    expect(TEST_PAYMENT_METHODS.WALK_IN.map((p) => p.id)).toEqual(["CASH", "QR", "CARD"]);
    expect(TEST_PAYMENT_METHODS.ONLINE.map((p) => p.id)).toEqual(["CARD", "QR"]);
    expect(TEST_PAYMENT_METHODS.FLYER.map((p) => p.id)).toEqual(["CARD", "QR"]);
  });

  it("accept every offered combination and refuse the rest", () => {
    for (const m of TEST_BOOKING_METHODS) for (const p of TEST_PAYMENT_METHODS[m.id]) expect(isValidTestScenario(m.id, p.id)).toBe(true);
    expect(isValidTestScenario("ONLINE", "CASH")).toBe(false);
    expect(isValidTestScenario("FLYER", "CASH")).toBe(false);
    expect(isValidTestScenario("NOPE", "CARD")).toBe(false);
    expect(isValidTestScenario("WALK_IN", "BITCOIN")).toBe(false);
  });

  it("tell the merchant what to do and the admin where the customer's phone starts, for every combination", () => {
    for (const m of TEST_BOOKING_METHODS) {
      for (const p of TEST_PAYMENT_METHODS[m.id]) {
        const steps = testScenarioSteps(m.id, p.id);
        expect(steps.length).toBeGreaterThanOrEqual(3);
        expect(steps.some((s) => /hand ?over/i.test(s))).toBe(true);
        expect(testScenarioStart(m.id, p.id)).toMatch(/customer's phone/);
      }
    }
  });

  it("mention the QR check for a QR booking, the cash button for cash and the flyer note for a flyer booking", () => {
    expect(testScenarioSteps("ONLINE", "QR").join(" ")).toMatch(/Check their QR payment/);
    expect(testScenarioSteps("WALK_IN", "QR").join(" ")).toMatch(/Incoming QR payment/);
    expect(testScenarioSteps("WALK_IN", "CASH").join(" ")).toMatch(/Customer paid in cash/);
    expect(testScenarioSteps("FLYER", "CARD").join(" ")).toMatch(/flyer/i);
    expect(testScenarioSteps("ONLINE", "CARD").join(" ")).not.toMatch(/flyer/i);
  });
});
