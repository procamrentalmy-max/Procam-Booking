/**
 * Testing mode: the practice bookings the admin can make for a merchant. Pure data (no database), shared by the admin screen and the server.
 *
 * Everything a practice booking creates belongs to a "test customer", whose email ends in TEST_EMAIL_DOMAIN. That is how a test row is told from a real one
 * without any change to the database: messages are never sent to such a customer, no card is ever touched for them, and ending testing mode deletes them.
 */

export const TEST_EMAIL_DOMAIN = "testing.procam.invalid";

export function isTestEmail(email: string | null | undefined): boolean {
  return typeof email === "string" && email.toLowerCase().endsWith(`@${TEST_EMAIL_DOMAIN}`);
}

export type TestBookingMethod = "WALK_IN" | "ONLINE" | "FLYER";
export type TestPaymentMethod = "CASH" | "QR" | "CARD";

export const TEST_BOOKING_METHODS: { id: TestBookingMethod; label: string; note: string }[] = [
  { id: "WALK_IN", label: "Walk-in customer", note: "Stands at the counter and chose Now. The shop confirmed the order and the customer is paying." },
  { id: "ONLINE", label: "Normal booking", note: "Booked on the website for a time slot and shows the booking QR at the counter." },
  { id: "FLYER", label: "Flyer booking", note: "Booked after scanning a flyer QR, so the booking carries the flyer place's 10% commission." },
];

/** Which ways of paying each kind of booking has (cash is only for a customer standing at the shop). */
export const TEST_PAYMENT_METHODS: Record<TestBookingMethod, { id: TestPaymentMethod; label: string }[]> = {
  WALK_IN: [
    { id: "CASH", label: "Cash" },
    { id: "QR", label: "E-wallet QR" },
    { id: "CARD", label: "Card (already paid)" },
  ],
  ONLINE: [
    { id: "CARD", label: "Card (already paid)" },
    { id: "QR", label: "E-wallet QR" },
  ],
  FLYER: [
    { id: "CARD", label: "Card (already paid)" },
    { id: "QR", label: "E-wallet QR" },
  ],
};

export function isValidTestScenario(booking: string, payment: string): booking is TestBookingMethod {
  const options = TEST_PAYMENT_METHODS[booking as TestBookingMethod];
  return !!options && options.some((o) => o.id === payment);
}

/** What the merchant should do next, written for the admin to read out or watch for. */
export function testScenarioSteps(booking: TestBookingMethod, payment: TestPaymentMethod): string[] {
  const handover = ["Do the handover: the photos, the batteries, the checklist and the customer's name.", "Later, take it back with the return screen to finish the practice."];
  if (booking === "WALK_IN") {
    if (payment === "CASH") return ["On the dashboard, under Walk-in orders, open the order that is waiting to pay.", "Take the cash, then tap Customer paid in cash.", "Tap Hand over the drone.", ...handover];
    if (payment === "QR") return ["A red Incoming QR payment appears at the top of the dashboard. Tap it.", "Ask for the paid screen, then tap Paid screen checked: confirm.", "Tap Hand over the drone.", ...handover];
    return ["On the dashboard, Ready for pickup shows a walk-in that is paid.", "Tap Hand over the drone.", ...handover];
  }
  const flyer = booking === "FLYER" ? ["The pickup page shows the green flyer note: this booking came from a flyer."] : [];
  if (payment === "QR") {
    return ["Tap Scan QR (or open the booking from the dashboard) and scan the customer's booking QR, then tap Accept order.", "The handover page says the customer pays by QR. Tap Check their QR payment, see the paid screen and confirm it.", ...flyer, ...handover];
  }
  return ["Tap Scan QR and scan the customer's booking QR, then tap Accept order.", ...flyer, ...handover];
}

/** The screen the admin's customer phone shows first, and why. */
export function testScenarioStart(booking: TestBookingMethod, payment: TestPaymentMethod): string {
  if (booking === "WALK_IN") {
    if (payment === "CASH") return "The customer's phone: waiting for the shop to take the cash.";
    if (payment === "QR") return "The customer's phone: the shop's payment QR, to scan and pay.";
    return "The customer's phone: payment received, the staff will hand over the drone.";
  }
  if (payment === "QR") return "The customer's phone: the payment QR to scan, and the booking QR for the shop.";
  return "The customer's phone: the booking QR to show the shop.";
}
