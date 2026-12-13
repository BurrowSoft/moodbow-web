// Price first (UX, 8 Dec, as the app's #371 after App Review 3.1.2(c): the free trial was more prominent than the
// price). On every surface that shows what Plus costs:
//   1. the billed amount, "{price} a year" (or "{offer} for your first year, then {price} a year"), is the largest and
//      boldest pricing text, above any trial or offer text, and at least 1.3 times their size (UX, 8 Dec, as the app);
//   2. the trial and offer lines are smaller and secondary, under it;
//   3. no button names the trial, "free" or the offer: they say Start Plus or See Plus.
// The Plus screen's footer (PlusScreen.tsx), Me's Plus card and Today's (PlusInMe.tsx's PlusBanner, TodayCards.tsx).
// Trial first on the web (Vitor 13 Dec, UX accepted it for the trial case only): with the free week, the lead line is
// "7 days free" (plus.trialFree) in the price's class, and the billed amount is the smaller line right under it, "then
// {price} a year" (plus.thenPriceYear), in the trial's class: the same two sizes, swapped. Since #488 the Plus screen's
// button names the free week (Start my 7-day free trial). Without the free week, and during an offer, rules 1 and 2 hold
// as above. The app keeps its own rule (3.1.2(c)); it has no link to the web's Plus page or checkout. Stripe Checkout's
// line above Pay (checkoutLine.ts) is unchanged: Stripe's own summary leads with the free days there.
// Sizes in em, so each follows its block's own size and decision 231's cap at large text, and the ratio holds at every
// text size. priceFirst.test.ts pins each ratio; e2e/large-text.spec.ts measures it in a browser at 100 % and 200 %.
import { LABEL_TRACKING } from "./largeText";

// The Plus screen: the billed amount at 1.25em, bold, over the trial, renewal and offer lines at 0.875em (1.43×).
export const PRICE_LINE = "text-[1.25em] font-semibold";
export const SECONDARY_LINE = "text-[0.875em] text-muted";
// Me's Plus card: the price at the card title's size, bold, over the free week at 0.8125em (1.38×).
export const PLUS_CARD_PRICE = "text-[1.125em] font-semibold text-text";
export const PLUS_CARD_TRIAL = "text-[0.8125em] text-muted";
// The Christmas card: its title is its price line (1.125em, bold); the offer's tag and its small print are 0.8125em
// (1.38×). They're the card's tag and small print (largeText.ts: PLUS_CARD_TAG, PLUS_CARD_SMALL) at that size.
export const PLUS_CARD_PRICE_TITLE = "pr-[48px] text-[1.125em] font-semibold leading-snug";
export const PLUS_CARD_OFFER_TAG_TEXT = `text-[0.8125em] leading-[calc(1.25/0.8125)] font-medium uppercase ${LABEL_TRACKING}`;
export const PLUS_CARD_OFFER_SMALL = "text-center text-[0.8125em] leading-[calc(1.25/0.8125)]";
// Today's compact card (no offer): the price at 16 px, bold, in the card's main ink, over the free week at 12 px (1.33×).
export const TODAY_CARD_PRICE = "text-base font-semibold text-text";
export const TODAY_CARD_TRIAL = "text-xs text-muted";
