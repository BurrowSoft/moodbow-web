"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { dialogButton } from "@/components/Dialog";
import { Link } from "@/i18n/navigation";
import { CHECKIN_SAVED_EVENT, isLowMood, type CheckInSavedDetail } from "@/lib/journal/checkInSaved";
import { markSetupLaterDone, readSetupLaterDone } from "@/lib/journal/setupLater";
import type { PlusOfferPrices } from "@/lib/plus/page";
import { PlusBanner, useClosedToday } from "./me/PlusInMe";
import { LABEL_TRACKING } from "@/lib/ui/largeText";
import { TODAY_CARD_PRICE, TODAY_CARD_TRIAL } from "@/lib/ui/priceFirst";

// Today's Plus card on first landing (1.3 §6): the same card as Me's, closed for the day on either.
// The server decides whether it may show at all (free, Plus row read, nothing flagged or low saved
// today); a check-in saved here with one of the two lowest faces hides it at once.
export function TodayPlusCard({ trial, price, offer = null, date }: { trial: boolean; price: string; offer?: PlusOfferPrices | null; date: string }) {
  const [low, setLow] = useState(false);
  useEffect(() => {
    const onSaved = (e: Event) => {
      const d = (e as CustomEvent<CheckInSavedDetail>).detail;
      if (d?.date === date && isLowMood(d.mood)) setLow(true);
    };
    window.addEventListener(CHECKIN_SAVED_EVENT, onSaved);
    return () => window.removeEventListener(CHECKIN_SAVED_EVENT, onSaved);
  }, [date]);
  const t = useTranslations("plus");
  const [closed, close] = useClosedToday();
  if (low) return null;
  // In December, for someone eligible: the compact Christmas card (board 21b), its own close.
  if (offer) return <PlusBanner trial={trial} price={price} offer={offer} id="today-plus-card" tryId="today-plus-try" compact />;
  if (closed) return null;
  // Compact (board 21; UX ruling 2): the tag, one line, the price line and ✕; the title opens Plus.
  return (
    <section aria-labelledby="today-plus-card-title" data-testid="today-plus-card" className="relative rounded-2xl bg-pill py-[12px] ps-[16px] pe-[52px]">
      <button type="button" aria-label={t("bannerClose")} data-testid="today-plus-card-close" onClick={close} className="absolute top-1 right-1 inline-flex h-11 w-11 items-center justify-center rounded-full text-muted">
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
      <p className={`text-xs font-medium ${LABEL_TRACKING} text-accent uppercase`}>{t("label")}</p>
      <h2 id="today-plus-card-title" className="font-medium text-text">
        <Link href="/app/me/plus" data-testid="today-plus-try" className="underline-offset-4 hover:underline">
          {t("todayCardTitle")}
        </Link>
      </h2>
      {/* With the free week, trial first (priceFirst.ts; Vitor 13 Dec): "7 days free" in the card's main ink, then
          "then {price} a year" on its own smaller line. Without it, price first: the yearly price alone. */}
      {trial ? (
        <>
          <p data-testid="today-plus-trial" className={TODAY_CARD_PRICE}>
            {t("trialFree")}
          </p>
          <p data-testid="today-plus-price" className={TODAY_CARD_TRIAL}>
            {t("thenPriceYear", { price })}
          </p>
        </>
      ) : (
        <p data-testid="today-plus-price" className={TODAY_CARD_PRICE}>
          {t("priceYear", { price })}
        </p>
      )}
    </section>
  );
}

// Setup after first use (1.3 §6): offered once there's a check-in, while the reminder is still off
// (the protective default). Gone for good on this device once it's closed or Setup is opened.
const noSubscribe = () => () => {};

export function SetupLaterCard() {
  const t = useTranslations("today");
  const to = useTranslations("onboarding");
  // Hidden in the server's HTML (no storage there), so it never flashes for someone who closed it.
  const done = useSyncExternalStore(noSubscribe, readSetupLaterDone, () => true);
  const [closed, setClosed] = useState(false);
  if (done || closed) return null;
  return (
    <section aria-labelledby="today-setup-later-title" data-testid="today-setup-later" className="space-y-3 rounded-3xl border border-border bg-surface p-[20px]">
      <h2 id="today-setup-later-title" className="text-lg font-medium text-text">
        {to("setupTitle")}
      </h2>
      <p>{t("setupLaterBody")}</p>
      <div className="flex flex-wrap gap-3">
        <Link href="/setup" data-testid="today-setup-later-open" onClick={markSetupLaterDone} className={dialogButton(true)}>
          {t("setupLaterOpen")}
        </Link>
        <button
          type="button"
          data-testid="today-setup-later-close"
          onClick={() => {
            markSetupLaterDone();
            setClosed(true);
          }}
          className={dialogButton()}
        >
          {t("setupLaterClose")}
        </button>
      </div>
    </section>
  );
}
