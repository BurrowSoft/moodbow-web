"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { dialogButton } from "@/components/Dialog";
import { Link } from "@/i18n/navigation";
import type { PlusOfferPrices } from "@/lib/plus/page";
import type { PlusView } from "@/lib/plus/view";
import { FESTIVE_CARD, Lights, Tree } from "../../PlusSheet";
import { SAVE_WAIT_MS } from "@/lib/ui/withTimeout";
import { countTap } from "@/lib/analyticsEvents";
import { LABEL_TRACKING, OFFER_STRIP_LIGHTS, PLUS_TABLE, PLUS_TABLE_CELL, PLUS_TABLE_HEAD, PLUS_TABLE_NAME, PLUS_TABLE_WORDS, PLUS_TABLE_WORDS_CELL } from "@/lib/ui/largeText";
import { PRICE_LINE, SECONDARY_LINE } from "@/lib/ui/priceFirst";

// Free rows, then what Plus adds: "your journal is free, Insights come with Plus" (Vitor, 14 Nov;
// specs/1.3-offer-review-voice-taps.md §2). Decision 265 (as the app's #319): "No ads" leads, ticked
// in both columns; Your week (the weekly AI report) is the one AI row, shown only while AI is
// available (decision 257: weekly-report-live met and aiShown(me), the page's yourWeek), else the
// table names no AI. Nothing free today gets a lock (wording only). rowExtras: one row for the
// prompt library, the other ways to breathe and more reminders (UX, 14 Nov), never one each.
// Large text on a narrow screen: the page is a 13em column or narrower (the hyphen rule's query, globals.css).
const narrowLargeText = () => typeof window !== "undefined" && window.matchMedia?.("(max-width: 13em)").matches === true;

// AI plans (specs/ai-plans.md §5), only while the plans are on and AI is available (the page's aiPlans):
// rowAiWeek, with a number in each column (each plan's weekly reflections), and rowAiDeeper (Plus).
// Their place is the app's (#328, UX): after Insights, then Your week.
// Moodbow 2.0's pets (UX, 14 Dec): Bo free and the 14 others with Plus, both "in the app" (the web has no pets; a
// Plus bought here unlocks them there). Only with the page's pets (app-bo-two and ai-live met). Left out, neither.
const FREE_ROWS = ["rowNoAds", "rowJournal", "rowBoPet", "rowTimeline", "rowHelp", "rowAppointment", "rowData"] as const;
const PLUS_ROWS = ["rowInsights", "rowAiWeek", "rowAiDeeper", "rowYourWeek", "rowMorePatterns", "rowReview", "rowLetters", "rowExtras", "rowPdf", "rowThemes", "rowThemesOnly", "rowIcons", "rowPets"] as const;
const PET_ROWS: readonly string[] = ["rowBoPet", "rowPets"];
// Themes and app icons share a row until themes can be had with paws in the app (pawExtras, app-paw-extras): then a row
// each, and themes' Free cell says so, as the pets' does.
const EXTRAS_ROWS: readonly string[] = ["rowThemesOnly", "rowIcons"];

// Rows that show a value in each column instead of a tick (Free, Plus).
const VALUES: Partial<Record<(typeof FREE_ROWS)[number] | (typeof PLUS_ROWS)[number], [string, string]>> = { rowAiWeek: ["7", "21"] };
const PLAN_ROWS: readonly string[] = ["rowAiWeek", "rowAiDeeper"];

function Tick({ label, plus }: { label: string; plus?: boolean }) {
  return (
    <svg role="img" aria-label={label} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className={`mx-auto ${plus ? "text-accent" : "text-text"}`}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}
function Lock({ label }: { label: string }) {
  return (
    <svg role="img" aria-label={label} width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mx-auto text-muted">
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

// The Plus screen (decision 246, mockups 2 and 2b): the table scrolls in its
// own box with its scrollbar always shown (overflow-y: scroll), and the
// footer with the price and the one button never scrolls, so the action is
// in view on landing at any size. No first-charge date, no countdown, no
// pre-ticked box: Stripe's own page confirms the terms.
// offer: the Christmas special (1.3), only while it runs and for someone eligible (the server decides).
// safetyPlan: whether the free help row names the safety plan, only once the web has it (safety-plan-live met;
// UX, 26 Nov: a claim never goes live before the feature). Without it, the same row without the plan (its test id
// unchanged).
// yourWeek: whether the Your week row shows (decision 265): weekly-report-live met and aiShown(me), from the page.
// Left out, no AI row. aiPlans: the AI plans' two rows (above). Left out, neither. pets: the 2.0 pet rows (above). morePets: the pets row counts 2.2's 25 (app-two-two). petRoom: it names their things and colours too (app-pet-room). paws: with paws live (paws-live), the pets row's Free cell says how a free account gets pets, with paws, in the app's words (UX, 21 Dec); Plus keeps every pet at once.
export function PlusScreen({ view, price, offer = null, started, safetyPlan = false, yourWeek = false, aiPlans = false, pets = false, morePets = false, petRoom = false, paws = false, pawExtras = false }: { view: PlusView; price: string | null; offer?: PlusOfferPrices | null; started: boolean; safetyPlan?: boolean; yourWeek?: boolean; aiPlans?: boolean; pets?: boolean; morePets?: boolean; petRoom?: boolean; paws?: boolean; pawExtras?: boolean }) {
  const t = useTranslations("plus");
  const tt = useTranslations("today");
  const locale = useLocale();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [waitedLong, setWaitedLong] = useState(false);
  const has = view.kind === "plus";
  const waiting = started && !has;

  // Back from Stripe before the webhook landed: look again for about 20 s,
  // then a calm line (UX: no error tone).
  useEffect(() => {
    if (!waiting) return;
    const tick = setInterval(() => router.refresh(), 2_000);
    const long = setTimeout(() => {
      clearInterval(tick);
      setWaitedLong(true);
    }, 20_000);
    return () => {
      clearInterval(tick);
      clearTimeout(long);
    };
  }, [waiting, router]);
  // Counted by name only (specs/analytics.md, the app's names): the screen opened, and back
  // from Stripe with Plus on. Never the price, the plan or the offer.
  const purchased = started && has;
  useEffect(() => {
    if (waiting) return;
    countTap(purchased ? "plus_purchased" : "plus_opened");
  }, [purchased, waiting]);

  const go = async (path: "/api/checkout/stripe" | "/api/billing/portal") => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      // A dead connection ends at SAVE_WAIT_MS as the generic line, never a button busy forever (audit D).
      const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ locale }), signal: AbortSignal.timeout(SAVE_WAIT_MS) });
      const body = (await res.json().catch(() => ({}))) as { url?: string; code?: string };
      if (body.url) {
        window.location.assign(body.url);
        return;
      }
      setError(body.code === "needs_email" ? t("needsEmail") : tt("errGeneric"));
    } catch {
      setError(tt("errGeneric"));
    }
    setBusy(false);
  };

  const shown = (k: string) => (PLAN_ROWS.includes(k) ? aiPlans : PET_ROWS.includes(k) ? pets : EXTRAS_ROWS.includes(k) ? pawExtras : k !== "rowThemes" || !pawExtras);
  // A Free cell in words: how to have it without Plus.
  const freeWords = (k: string) => (k === "rowPets" && paws ? { text: t("rowPetsFreePaws"), testId: "plus-pets-free-paws" } : k === "rowThemesOnly" ? { text: t("rowThemesFreePaws"), testId: "plus-themes-free-paws" } : null);
  const rows = FREE_ROWS.filter(shown).map((k) => ({ k, free: true }));
  const plusRows = PLUS_ROWS.filter((k) => (k !== "rowYourWeek" || yourWeek) && shown(k)).map((k) => ({ k, free: false }));

  // Large text (UX, 12 Nov, the Web Tester's long-language pass): when the whole footer would take
  // more than 40 % of the screen's height, the table was left a slit. Then the page scrolls as a
  // whole, the phone bar steps aside (a one-task page off Me, with Back), and only the price, the
  // renewal line and the main button stay pinned at the bottom; Not now and Manage go to the end
  // of the content. Measured with the full footer; measured again when the screen or the text size
  // changes. The same rule is the app's.
  const screen = useRef<HTMLDivElement>(null);
  const footer = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const [large, setLarge] = useState(false);
  // Large mode, and even the compact pinned part would leave the content under 40 % (a short
  // screen at large text): nothing is pinned, and the page is one scroll ending with the price,
  // the renewal line and the button together (UX 12 Nov, specs/plus.md; the same rule as the app).
  const [unpinned, setUnpinned] = useState(false);
  // Large text where the page is a 13em column (UX, 20 Nov): nothing pinned, and the price, the renewal line and Start
  // also right under the title, so they're in view on landing; the same block still ends the page.
  const [narrow, setNarrow] = useState(false);
  const sizeKey =() => `${window.innerWidth}x${window.innerHeight}:${getComputedStyle(document.documentElement).fontSize}`;
  useLayoutEffect(() => {
    const root = screen.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    if (!large) {
      // The footer over 40 % of the screen, or the table left under a third of it (a member's
      // footer is one button, but at 300 % the box itself is small).
      const check = () => {
        // Large text where the page is a 13em column: large mode, and unpinned below (UX, 20 Nov).
        if (narrowLargeText()) {
          setNarrow(true);
          return setLarge(true);
        }
        const height = footer.current?.getBoundingClientRect().height ?? 0;
        const table = scroll.current?.getBoundingClientRect().height ?? 0;
        // Nothing laid out yet (or no layout at all): nothing to judge.
        if (table === 0 && height === 0) return;
        if (height > 0.4 * window.innerHeight || table < window.innerHeight / 3) setLarge(true);
      };
      check();
      const observer = new ResizeObserver(check);
      observer.observe(root);
      window.addEventListener("resize", check);
      return () => {
        observer.disconnect();
        window.removeEventListener("resize", check);
      };
    }
    // In large mode: the compact pinned part over 60 % of the screen leaves the content under
    // 40 %, so it unpins (measured while pinned; kept until the screen or text size changes).
    // Where the page is a 13em column it never pins: the price and its button sit at the end of
    // the page instead of covering 40 % of it (UX, 20 Nov, the Web Tester's fr/pt-BR sweep).
    const fits = () => {
      const isNarrow = narrowLargeText();
      setNarrow(isNarrow);
      if (!unpinned && (isNarrow || (footer.current?.getBoundingClientRect().height ?? 0) > 0.6 * window.innerHeight)) setUnpinned(true);
    };
    fits();
    // Back to measuring the full footer when the screen or text size changes.
    const entered = sizeKey();
    const changed = () => {
      if (sizeKey() === entered) return;
      setUnpinned(false);
      setNarrow(false);
      setLarge(false);
    };
    const observer = new ResizeObserver(changed);
    observer.observe(root);
    window.addEventListener("resize", changed);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", changed);
    };
  }, [large, unpinned]);
  useEffect(() => {
    if (!large) return;
    const html = document.documentElement;
    html.dataset.tabsAside = "";
    // Unpinned: the price is in the page's flow at the end; no room to keep under it.
    if (unpinned) {
      return () => {
        delete html.dataset.tabsAside;
      };
    }
    // The pinned part is fixed at the bottom (UX, 12 Nov: on screen at every scroll position, the
    // site footer included), so the page keeps room under its end for it: the content and the
    // site footer scroll up clear of it, never under it.
    const body = document.body;
    const pinned = footer.current;
    // The tap test (UX, 14 Nov, the Web Tester's #311 row): with the page scrolled to its end, Not
    // now's centre must be above the pinned part, so a tap on it lands on Not now and never on the
    // price or Start. When it can't come out from under it, nothing is pinned.
    const tapTest = () => {
      const notNow = screen.current?.querySelector<HTMLElement>('[data-testid="plus-rest"] [data-testid="plus-not-now"]');
      if (!notNow || !pinned) return;
      const box = notNow.getBoundingClientRect();
      if (box.height === 0) return;
      const end = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const centreAtEnd = box.top + window.scrollY + box.height / 2 - end;
      if (centreAtEnd > window.innerHeight - pinned.getBoundingClientRect().height) setUnpinned(true);
    };
    const room = () => {
      body.style.paddingBottom = pinned ? `${Math.ceil(pinned.getBoundingClientRect().height)}px` : "";
      tapTest();
    };
    room();
    const observer = typeof ResizeObserver === "undefined" || !pinned ? null : new ResizeObserver(room);
    if (pinned) observer?.observe(pinned);
    return () => {
      delete html.dataset.tabsAside;
      observer?.disconnect();
      body.style.paddingBottom = "";
    };
  }, [large, unpinned]);

  // The main action: what stays pinned at any size. top: its copy under the title where large text makes the page a
  // 13em column (UX, 20 Nov: in view on landing, and never Start without the price and the renewal line next to it),
  // with its own test ids, and no second live region (the end copy's status is the one announced).
  const actionBlock = (top = false) => {
    const id = (name: string) => `plus-${top ? "top-" : ""}${name}`;
    return waiting ? (
      <p role={top ? undefined : "status"} data-testid={id("waiting")} className="font-medium">
        {waitedLong ? t("onItsWay") : t("starting")}
      </p>
    ) : has ? null : view.kind === "past_due" ? (
      <>
        <p className="text-[0.875em]">{t("pastDue")}</p>
        <button type="button" data-testid={id("update-card")} disabled={busy} onClick={() => void go("/api/billing/portal")} className={dialogButton(true)}>
          {t("updateCard")}
        </button>
      </>
    ) : offer ? (
      <>
        {/* Price first (priceFirst.ts): the billed amounts lead, the largest and boldest pricing text, at every size;
            the Christmas strip, the offer's name, comes under them, and the button names neither. */}
        <p data-testid={id("price")} className={`${PRICE_LINE} ${large ? "leading-tight" : ""}`}>
          {t("offerPriceLine", { offer: offer.firstYear, price: offer.price })}
        </p>
        {/* Decoration and the offer's name: dropped at large text, where the price line already says it all. */}
        {!large && (
          <div data-testid={id("offer-strip")} className={`flex items-center gap-[12px] rounded-2xl px-[12px] py-[8px] text-left ${FESTIVE_CARD}`}>
            <Tree />
            <span className="min-w-0 flex-1">
              <span className="block text-[0.875em] text-[#F3D27A]">{t("offerLabel")}</span>
              <span className="block text-[0.875em]">{t("offerStripBody")}</span>
            </span>
            <span className={OFFER_STRIP_LIGHTS}>
              <Lights />
            </span>
          </div>
        )}
        <button type="button" data-testid={id("start")} disabled={busy} onClick={() => void go("/api/checkout/stripe")} className={`${dialogButton(true)} ${large ? "leading-tight" : ""}`}>
          {t("start")}
        </button>
        {/* The renewal right under the button (the ruling), secondary: it no longer repeats the price. */}
        <p data-testid={id("renews")} className={`${SECONDARY_LINE} ${large ? (top ? "leading-tight" : "leading-snug") : ""}`}>
          {t("renews")}
        </p>
      </>
    ) : price === null ? (
      <>
        {/* No price from Stripe (UX, 13 Dec): never a typed one. No price, no trial line, Start off, and why. */}
        <p data-testid={id("unavailable")} className={`${SECONDARY_LINE} ${large ? "leading-tight" : ""}`}>
          {t("pricesUnavailable")}
        </p>
        <button type="button" data-testid={id("start")} disabled className={`${dialogButton(true)} ${large ? "leading-tight" : ""}`}>
          {t("start")}
        </button>
      </>
    ) : (
      <>
        {/* With the free week, trial first (priceFirst.ts; Vitor 13 Dec): "7 days free" leads at the price line's size,
            and "then {price} a year" is the smaller line under it, at every text size (it is the price). Without it,
            price first: the yearly price is the largest, boldest pricing text. The button names the free week when
            there is one (UX ruling A, 13 Dec, as in the app). At large text the lines sit closer, so the content keeps
            room. The order (UX, the Web Tester's board comparison): the lead line, the price line when trial, the
            button, then the renewal line under it. */}
        {view.trial ? (
          <>
            <p data-testid={id("trial")} className={`${PRICE_LINE} ${large ? "leading-tight" : ""}`}>
              {t("trialFree")}
            </p>
            <p data-testid={id("price")} className={`${SECONDARY_LINE} ${large ? "leading-tight" : ""}`}>
              {t("thenPriceYear", { price })}
            </p>
          </>
        ) : (
          <p data-testid={id("price")} className={`${PRICE_LINE} ${large ? "leading-tight" : ""}`}>
            {t("priceYear", { price })}
          </p>
        )}
        <button type="button" data-testid={id("start")} disabled={busy} onClick={() => void go("/api/checkout/stripe")} className={`${dialogButton(true)} ${large ? "leading-tight" : ""}`}>
          {view.trial ? t("startTrial") : t("start")}
        </button>
        {/* In em, so it follows the footer's cap at large text (the same size as before otherwise). */}
        {/* Under the title its lines sit a little closer still, so the three are in view on landing (#410's CI, de). */}
        {/* "Renews yearly. Cancel anytime." is the one cancel line (Vitor 13 Dec: never "cancel anytime" twice, so the
            separate where-to-cancel line is gone from every purchase block). */}
        <p data-testid={id("renews")} className={`${SECONDARY_LINE} ${large ? (top ? "leading-tight" : "leading-snug") : ""}`}>
          {t("renews")}
        </p>
      </>
    );
  };
  const action = actionBlock();
  // Its copy under the title (UX, 20 Nov): large text in a 13em column, nothing pinned, for someone who can start.
  const topAction = large && unpinned && narrow ? actionBlock(true) : null;
  // Manage (or where to manage it) and Not now: in the footer, or at the end of the content.
  const rest = (
    <>
      {has && !waiting ? (
        view.source === "stripe" ? (
          <button type="button" data-testid="plus-manage" disabled={busy} onClick={() => void go("/api/billing/portal")} className={dialogButton(true)}>
            {t("manage")}
          </button>
        ) : (
          <p data-testid="plus-manage-store" className="font-medium">
            {view.source === "play" ? t("managePlay") : t("manageApple")}
          </p>
        )
      ) : null}
      {/* During the offer the screen names it and its end date in every layout (UX, 8 Dec). In the large layout the
          footer keeps only the price-first block, so the strip's words come here, small and muted: under the same cap
          as the price's block, so the price stays at least 1.3× them at every size (priceFirst.ts). */}
      {!has && large && offer && (
        <div className="[font-size:min(1rem,max(10vw,32px))]">
          <p data-testid="plus-offer-note" className={SECONDARY_LINE}>
            <span className="block">{t("offerLabel")}</span>
            <span className="block">{t("offerStripBody")}</span>
          </p>
        </div>
      )}
      {!has && (
        <Link href="/app/me" data-testid="plus-not-now" className="inline-flex min-h-11 items-center justify-center text-sm font-medium text-accent underline underline-offset-4">
          {t("notNow")}
        </Link>
      )}
    </>
  );
  const errorLine = error && (
    <p role="alert" data-testid="plus-error" className="text-sm">
      {error}
    </p>
  );
  const pinned = large ? action !== null || error : true;

  return (
    <div
      ref={screen}
      data-testid="plus-screen"
      data-large={large || undefined}
      data-unpinned={(large && unpinned) || undefined}
      className={
        large
          ? "flex flex-col"
          : "flex h-[calc(100dvh-var(--tab-bar-h,5.5rem)-1.5rem-max(16px,calc(56px-1rem)))] min-h-0 flex-col md:h-[calc(100dvh-5rem)]"
      }
    >
      <div
        ref={scroll}
        data-testid="plus-scroll"
        // Its own scroll area (a Tab stop, named) only while the footer splits the screen.
        tabIndex={large ? undefined : 0}
        aria-label={large ? undefined : t("tableCaption")}
        // At large text its spacing in px (#410's CI: 36 px of rem gaps pushed de's renewal line under the fold).
        className={large ? "space-y-[12px] pb-[12px]" : "min-h-0 flex-1 space-y-3 overflow-y-scroll pb-3 [scrollbar-width:thin]"}
      >
        {/* Decision 231's cap in em on the lead (the title has its own), so at large text the price, the renewal line
            and Start under it are in view on landing (UX, 20 Nov); text-sm in rem was 42 px at 300 %. */}
        <div className={`relative ${large ? "space-y-[4px]" : "space-y-1"} pr-[48px] [font-size:min(1em,max(10vw,32px))]`}>
          {/* Close (all sizes, offer or not): on the title's row, where Back was; Not now and the
              browser's Back still leave too (UX, 14 Nov). */}
          <Link href="/app/me" aria-label={t("close")} data-testid="plus-close" className="absolute top-0 right-0 inline-flex h-11 w-11 items-center justify-center rounded-full text-muted">
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </Link>
          {/* At large text the eyebrow is for screen readers only and the title at the 32 px cap, so
              the whole title is in view on landing above the pinned part (UX, 12 Nov: de put it at
              304, then 220-300 under a pinned top of 276; the price and button say it's Plus).
              During the offer there's none: the footer's Christmas strip carries it (Vitor). */}
          {!offer && (
            <p data-testid="plus-eyebrow" className={large ? "sr-only" : `text-sm font-medium ${LABEL_TRACKING} text-accent uppercase`}>
              {t("label")}
            </p>
          )}
          <h1
            data-testid="plus-title"
            className={`font-medium leading-tight [overflow-wrap:anywhere] ${large ? "[font-size:min(1.375rem,max(10vw,32px))]" : "[font-size:min(1.375rem,max(11.25vw,36px))] sm:text-2xl"}`}
          >
            {has ? t("titleHas") : t("title")}
          </h1>
          {!topAction && <p className="text-[0.875em] text-muted">{t("lead")}</p>}
        </div>
        {/* UX, 20 Nov (#410): "under the 13em breakpoint, no pinned footer. Instead an offer block (price, the
            renewal line, Start) sits right after the title/lead, before the feature table, so it's in view on landing
            at 320/300. The same block repeats at the end; never Start without the price and renewal next to it." And
            after the Web Tester's fr re-check (the renewal line at 545–650 of 640): "under 13em the top order becomes
            title → offer block (price, Start, renewal) → lead → table." */}
        {topAction && (
          <>
            {/* The page's full width and no panel, so its lines are as few as they can be (#410's CI); a thin rule
                above and below keeps it apart from the lead and the table (UX, 20 Nov). */}
            <div data-testid="plus-offer-top" className="flex flex-col gap-[4px] border-y border-border py-[4px] text-center [font-size:min(1rem,max(10vw,32px))]">
              {topAction}
            </div>
            {/* The lead, after the offer: the same cap and size as in the header. */}
            <div className="[font-size:min(1em,max(10vw,32px))]">
              <p data-testid="plus-lead" className="text-[0.875em] text-muted">
                {t("lead")}
              </p>
            </div>
          </>
        )}
        {/* At about 22em wide or narrower each row stacks, its name on its own line and Free and Plus named under
            it (globals.css, [data-plus-table]); the explicit roles keep it a table for screen readers then. */}
        <table data-testid="plus-table" data-plus-table="" role="table" className={PLUS_TABLE}>
          <caption className="sr-only">{t("tableCaption")}</caption>
          <thead role="rowgroup">
            <tr role="row" className="bg-pill">
              <th scope="col" role="columnheader" className="px-[12px] py-2 text-left font-medium">
                <span className="sr-only">{t("colFeature")}</span>
              </th>
              {/* Free and Plus take their own width, whole and never hyphenated (UX, 20 Nov: "Kos- / ten- / los" in a
                  3.5em column at 100 % on 390 px, de); the feature names give up the room. Stacked, this row goes. */}
              <th scope="col" role="columnheader" className={PLUS_TABLE_HEAD}>
                {t("colFree")}
              </th>
              <th scope="col" role="columnheader" className={`${PLUS_TABLE_HEAD} text-accent`}>
                {t("colPlus")}
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {[...rows, ...plusRows].map(({ k, free }) => (
              <tr key={k} role="row" data-testid={`plus-row-${k}`} className="border-t border-border">
                <th scope="row" role="rowheader" className={PLUS_TABLE_NAME}>
                  {t(k === "rowHelp" && !safetyPlan ? "rowHelpNoPlan" : k === "rowPets" && petRoom ? "rowPetsRoom" : k === "rowPets" && morePets ? "rowPetsTwoTwo" : k)}
                </th>
                <td role="cell" data-label={t("colFree")} className={freeWords(k) ? PLUS_TABLE_WORDS_CELL : PLUS_TABLE_CELL}>
                  {VALUES[k] ? <span className="block text-center font-medium tabular-nums">{VALUES[k][0]}</span> : freeWords(k) ? <span data-testid={freeWords(k)?.testId} className={PLUS_TABLE_WORDS}>{freeWords(k)?.text}</span> : free ? <Tick label={t("included")} /> : <Lock label={t("plusOnly")} />}
                </td>
                <td role="cell" data-label={t("colPlus")} data-plus-col="" className={PLUS_TABLE_CELL}>
                  {VALUES[k] ? <span className="block text-center font-medium tabular-nums text-accent">{VALUES[k][1]}</span> : <Tick label={t("included")} plus />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {large && (
          <div data-testid="plus-rest" className="flex flex-col items-center gap-2 pt-2 text-center">
            {rest}
          </div>
        )}
      </div>

      {pinned && (
        <div
          ref={footer}
          data-testid="plus-footer"
          // At large text: pinned, its text capped at 32 px (the 2x target, decision 231) and
          // its spacing in px, so it takes as little of the screen as it can.
          className={`flex shrink-0 flex-col border-t border-border bg-surface px-[12px] text-center ${
            large ? `${unpinned ? "" : "fixed inset-x-0 bottom-0 z-20 "}gap-[8px] pt-[12px] pb-[8px] [font-size:min(1rem,max(10vw,32px))]` : "gap-2 pt-3 pb-2"
          }`}
        >
          {action}
          {errorLine}
          {!large && rest}
        </div>
      )}
    </div>
  );
}
