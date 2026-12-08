// Price first (UX, 8 Dec, as the app's #371 after App Review 3.1.2(c): the free trial was more prominent than the
// price). On every surface that shows what Plus costs:
//   1. the billed amount, "{price} a year" (or "{offer} for your first year, then {price} a year"), is the largest and
//      boldest pricing text, above any trial or offer text;
//   2. the trial and offer lines are smaller and secondary, under it;
//   3. no button names the trial, "free" or the offer: they say Start Plus or See Plus.
// The Plus screen's footer (PlusScreen.tsx), Me's Plus card and Today's (PlusInMe.tsx's PlusBanner, TodayCards.tsx).
// Sizes in em, so each follows its block's own size and decision 231's cap at large text.

// The billed amount: bold, at its block's size, in its block's ink.
export const PRICE_LINE = "font-semibold";
// A trial, offer or renewal line under it: smaller and muted.
export const SECONDARY_LINE = "text-[0.875em] text-muted";
// The Christmas card's title is its price line: the card title's size, bold.
export const PLUS_CARD_PRICE_TITLE = "pr-[48px] text-[1.125em] font-semibold leading-snug";
// On Me's Plus card, the price and the free week under the card's words, above its button.
export const PLUS_CARD_PRICE = "font-semibold text-text";
export const PLUS_CARD_TRIAL = "text-[0.875em] text-muted";
// Today's compact card (no offer): the price in the card's main ink, the free week on its own smaller line.
export const TODAY_CARD_PRICE = "text-sm font-semibold text-text";
export const TODAY_CARD_TRIAL = "text-xs text-muted";
