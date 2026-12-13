import { describe, expect, it } from "vitest";
import type { EntitlementRow } from "./entitlements";
import { plusPriceLabel, plusView } from "./view";

const NOW = Date.parse("2026-11-11T12:00:00Z");
const DAY = 86_400_000;
const at = (ms: number) => new Date(ms).toISOString();
const row = (over: Partial<EntitlementRow> = {}): EntitlementRow => ({
  user_id: "u1",
  source: "stripe",
  status: "active",
  trial_ends_at: null,
  current_period_end: at(NOW + 300 * DAY),
  current_period_start: null,
  trial_started_at: at(NOW - 400 * DAY),
  store_customer_id: "cus_1",
  store_subscription_id: "sub_1",
  store_product_id: "price_1",
  ...over,
});

describe("plusView: what a page shows about Plus", () => {
  it("no row: free, with the 7 free days", () => {
    expect(plusView(null, NOW)).toEqual({ kind: "free", trial: true });
  });
  it("Plus from any store; the days left only during the free week", () => {
    expect(plusView(row(), NOW)).toEqual({ kind: "plus", source: "stripe", daysLeft: null, until: at(NOW + 300 * DAY) });
    expect(plusView(row({ source: "apple" }), NOW)).toMatchObject({ kind: "plus", source: "apple", daysLeft: null });
    expect(plusView(row({ status: "trialing", trial_ends_at: at(NOW + 5 * DAY), current_period_end: at(NOW + 5 * DAY) }), NOW)).toEqual({ kind: "plus", source: "stripe", daysLeft: 5, until: at(NOW + 5 * DAY) });
  });
  it("a failed Stripe renewal: the card state, not an offer", () => {
    expect(plusView(row({ status: "past_due" }), NOW)).toEqual({ kind: "past_due" });
  });
  it("inside the 7-day grace (041): still Plus, and Me asks for the card; after it, the card state", () => {
    expect(plusView(row({ status: "past_due", current_period_start: at(NOW - 2 * DAY) }), NOW)).toMatchObject({ kind: "plus", source: "stripe", paymentFailed: true });
    expect(plusView(row({ status: "past_due", current_period_start: at(NOW - 8 * DAY) }), NOW)).toEqual({ kind: "past_due" });
    expect(plusView(row({ source: "play", status: "past_due", current_period_start: at(NOW - 2 * DAY) }), NOW)).toMatchObject({ kind: "free" });
    expect(plusView(row(), NOW)).not.toHaveProperty("paymentFailed");
  });
  // 042: a pending cancel. Plus is still on, and Me says when it ends and that it won't renew.
  it("a pending cancel (cancel_at): still Plus, with endsAt; none once it renews, none without Plus", () => {
    const ends = at(NOW + 5 * DAY);
    expect(plusView(row({ status: "trialing", trial_ends_at: ends, current_period_end: ends, cancel_at: ends }), NOW)).toEqual({ kind: "plus", source: "stripe", daysLeft: 5, until: ends, endsAt: ends });
    expect(plusView(row({ cancel_at: at(NOW + 300 * DAY) }), NOW)).toMatchObject({ kind: "plus", daysLeft: null, endsAt: at(NOW + 300 * DAY) });
    expect(plusView(row({ cancel_at: null }), NOW)).not.toHaveProperty("endsAt");
    expect(plusView(row({ status: "canceled", cancel_at: ends }), NOW)).toEqual({ kind: "free", trial: false });
  });
  it("ended, with the free week used: free, without the trial", () => {
    expect(plusView(row({ status: "canceled" }), NOW)).toEqual({ kind: "free", trial: false });
    expect(plusView(row({ current_period_end: at(NOW - 1) }), NOW)).toEqual({ kind: "free", trial: false });
  });
});

describe("plusPriceLabel: US$59.99 in the language's own format, never a bare $", () => {
  it.each(["en", "fr", "es", "pt-br", "de", "it", "th", "vi", "id"])("%s", (locale) => {
    const label = plusPriceLabel(locale);
    expect(label).toMatch(/59[.,]99/);
    expect(label).toMatch(/US|USD/);
  });
  it("English: US$59.99", () => {
    expect(plusPriceLabel("en")).toBe("US$59.99");
  });
});
