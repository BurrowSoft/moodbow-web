import { createTranslator, type AbstractIntlMessages } from "next-intl";

// The line right above Stripe Checkout's Pay button (custom_text.submit; UX, 8 Dec). Stripe's own
// summary leads with the free days and nothing we send changes that, so the billed amount is said
// here, in bold, next to the button: price first, as on the Plus screen (priceFirst.ts). Built only
// from the Plus screen's approved strings in the page's language, so there is no new copy to translate.
// Thai has no full stop, so its parts are joined with a space (UX, 8 Dec).

// Stripe's limit for custom_text messages.
export const CHECKOUT_LINE_MAX = 1200;

export type CheckoutLinePrices = {
  // The yearly price and, during the offer, the first year's: formatted as the page shows them (formatPrice).
  year: string;
  firstYear: string | null;
  // The free week is in this checkout.
  trial: boolean;
};

export function checkoutSubmitLine(locale: string, messages: AbstractIntlMessages, { year, firstYear, trial }: CheckoutLinePrices): string {
  const t = createTranslator({ locale, messages, namespace: "plus" }) as unknown as (key: string, values?: Record<string, string>) => string;
  const lead = firstYear !== null ? t("offerPriceLine", { offer: firstYear, price: year }) : t("priceYear", { price: year });
  const rest = [...(trial && firstYear === null ? [t("trialIncluded")] : []), t("renews")].join(" ");
  return locale === "th" ? `**${lead}** ${rest}` : `**${lead}**. ${rest}`;
}
