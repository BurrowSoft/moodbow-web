"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useState, type MouseEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Dialog, dialogButton } from "@/components/Dialog";
import { ShortCodeLine } from "@/components/DialByHand";
import { HelpNumberText } from "@/components/HelpNumberText";
import { Link } from "@/i18n/navigation";
import { pageGate } from "@/lib/conditions";
import { helpCardAnswered, helpCardClosed, helpCardLeft, helpCardOpened, useHelpCardAsked } from "@/lib/safety/helpCardShown";
import { helpLineSize, helplinesFor, isShortCode, telHref } from "@/lib/safety/helplines";
import { useRequestCountry } from "@/components/RequestCountry";
import { countryName } from "@/lib/region/countries";

// The safety card (M8, r1 §M8, decision 124): the same card after a flagged
// save, behind Me → the help button (meGetHelpNow, "Want to talk to someone?")
// and under a reflection that names it. A
// dismissible dialog; focus moves to its title; Esc or Close closes it.
// Numbers from the country registry as tel: links (one with * or # has none on iOS: ShortCodeLine); without a known
// country, the generic emergency line; the helpline directory always
// (decision 135). neutral: opened by the person from Me (safetyBodyNeutral,
// #9765 S-03); after a flagged entry or a crisis signal, safetyBody. Each
// number once, inside its link (the link text says it, so it can still be
// read out or copied on a computer that can't dial).
// where: Bo only (UX, 2026-11-09): the country the server verified from the region token, where
// the person is. Its numbers come first; when Me's country differs, both sets are named and Me's
// follow below. A country with no numbers at all would head an empty set, so then Me's alone.
// inline: in Bo's conversation, beside the message it's about (UX, 29 Dec): the same words and numbers as a part of the
// page, not a dialog over it. It has nothing to close: the next message takes it away.
type SafetyCardProps = { country: string | null | undefined; neutral?: boolean; where?: string | null } & ({ inline: true; onClose?: undefined } | { inline?: false; onClose: () => void });
export function SafetyCard({ country, onClose, neutral = false, where = null, inline = false }: SafetyCardProps) {
  const t = useTranslations("safety");
  const tc = useTranslations("common");
  const titleId = useId();
  // While it's open, no question comes over it and no landed save takes it away (lib/safety/helpCardShown).
  useLayoutEffect(() => (inline ? undefined : helpCardOpened()), [inline]);
  // Close, Escape and the plan's link: they closed it, so sign-in mustn't open it again. The same function as long as
  // onClose is: the dialog sets itself up again for a new one.
  const close = useCallback(() => {
    if (!onClose) return;
    helpCardClosed();
    onClose();
  }, [onClose]);
  // No profile country (a page that couldn't read it, or none set): the country this request
  // came from (the root layout's), so a number to tap is there whenever one can be. With none,
  // the card as before: the sentence and Find a helpline.
  const requestCountry = useRequestCountry();
  const requested = country ? null : requestCountry;
  const locale = useLocale();
  // Me's: the profile's country, else the request's (#269).
  const mine = (country || requested || "").toUpperCase() || null;
  const verified = where ? helplinesFor(where, locale) : null;
  const first = where && verified && (verified.helpline || verified.emergency) ? where.toUpperCase() : null;
  const both = first !== null && mine !== null && first !== mine;
  const lines = first && verified ? verified : helplinesFor(country || requested, locale);
  const also = both ? helplinesFor(mine, locale) : null;
  // Numbers from where the request came from, not the person's own country: say whose they
  // are, so someone travelling or on a VPN can tell (UX). The browser's own country name.
  const fromRequest = !both && !country && requested && (lines.helpline || lines.emergency) ? countryName(requested, locale) : null;
  // My safety plan (1.2), below the helplines, only where it has content (the Reviewer's read):
  // asked once the card is open, so help never waits on it; a yes or no, never the plan. A plain request, not a server
  // action: with the session ended, an action's answer sends the page to sign-in, and the card went with it. Nothing is
  // asked while the plan isn't offered: the answer would be no.
  const [plan, setPlan] = useState(false);
  useEffect(() => {
    if (pageGate("safety-plan-live") === "hidden") return;
    let open = true;
    const ask = async () => ((await (await fetch("/api/safety-plan", { method: "POST" })).json()) as { has?: unknown }).has === true;
    ask()
      .then((has) => open && setPlan(has))
      .catch(() => {
        // no answer: the card without the plan's button
      });
    return () => {
      open = false;
    };
  }, []);
  // The numbers and links stop growing at about 200 % on narrow screens (decision 231). What comes
  // before them stays under the card's own cap (capText in Dialog): at 32 px it pushed the first help
  // line to 939 px, off a 640 px screen (#246). text-sm here: the same 7:8 as at the normal size.
  const help = "[font-size:min(1rem,max(10vw,32px))]";
  const link = "font-medium text-accent underline underline-offset-4";
  const small = "text-muted [font-size:min(0.875rem,max(8.75vw,28px))]";
  const helplineRow = (line: NonNullable<typeof lines.helpline>, id: string, byHandId: string) => {
    const call = (
      <p>
        <a href={telHref(line.dial)} data-testid={id} className={`${link} ${helpLineSize(line.display)}`}>
          <HelpNumberText text={t("safetyCall", { name: line.name, number: line.display })} number={line.display} name={line.name} />
        </a>
      </p>
    );
    // * or # (Chile's *4141; S14, UX 23 Nov): on iOS no link, the number to type and Copy number; elsewhere the link
    // with Copy number under it.
    return isShortCode(line.dial) ? <ShortCodeLine link={call} name={line.name} display={line.display} dial={line.dial} testId={byHandId} dialByHand={t("planDialByHand")} copyLabel={t("planCopyNumber")} copiedLabel={t("planNumberCopied")} lineClass={small} /> : call;
  };
  // Its own line; the visible text is the spoken name (WCAG 2.5.3). The country's note, if it has one, under it
  // (countries.json emergency.note; ID's 112), like the helpline's hours.
  const emergencyRow = (line: NonNullable<typeof lines.emergency>, id: string, noteId: string) => (
    <>
      <p>
        <a href={telHref(line.dial)} data-testid={id} className={`${link} ${helpLineSize(line.display)}`}>
          <HelpNumberText text={t("safetyCallEmergency", { number: line.display })} number={line.display} />
        </a>
      </p>
      {line.note && (
        <p data-testid={noteId} className={small}>
          {line.note}
        </p>
      )}
    </>
  );
  const body = t(neutral ? "safetyBodyNeutral" : "safetyBody");
  const content = (
    <div className="w-full space-y-[max(6px,calc(28px-1rem))] text-left">
      {fromRequest && (
        <p data-testid="safety-request-country" className="font-medium text-text">
          {fromRequest}
        </p>
      )}
      {both && (
        <h3 data-testid="safety-country" className="font-medium text-text">
          {countryName(first, locale)}
        </h3>
      )}
      {lines.helpline && helplineRow(lines.helpline, "safety-call-helpline", "safety-helpline-byhand")}
      {lines.helpline?.hours && (
        <p data-testid="safety-helpline-hours" className={small}>
          {lines.helpline.hours}
        </p>
      )}
      <p className="text-text">{t("safetyEmergency")}</p>
      {lines.emergency && emergencyRow(lines.emergency, "safety-call-emergency", "safety-emergency-note")}
      {/* Me's country's numbers, below where the person is (Bo, UX 2026-11-09). */}
      {also && mine && (also.helpline || also.emergency) && (
        <div data-testid="safety-also" className="space-y-[max(6px,calc(28px-1rem))] pt-[8px]">
          <h3 data-testid="safety-also-country" className="font-medium text-text">
            {countryName(mine, locale)}
          </h3>
          {also.helpline && helplineRow(also.helpline, "safety-also-call-helpline", "safety-also-helpline-byhand")}
          {also.emergency && emergencyRow(also.emergency, "safety-also-call-emergency", "safety-also-emergency-note")}
        </div>
      )}
      {/* Always, as a quiet link under the numbers (decision 135). */}
      <p>
        <a href={lines.directoryUrl} target="_blank" rel="noopener noreferrer" data-testid="safety-find-helpline" className={`${small} underline underline-offset-4`}>
          {t("safetyFindHelpline")}
          {" "}
          <span className="sr-only">{tc("opensInNewTab")}</span>
        </a>
      </p>
      {plan && (
        <p>
          <Link href="/app/me/safety-plan" data-testid="safety-plan-button" onClick={close} className={`${link} [font-size:min(1rem,max(10vw,32px))]`}>
            {t("safetyPlanButton")}
          </Link>
        </p>
      )}
      <p className={small}>{t("safetyNotTherapy")}</p>
    </div>
  );
  if (inline)
    return (
      <section aria-labelledby={titleId} data-testid="safety-card" data-default-colours="" className="self-stretch rounded-2xl border border-border bg-surface p-[max(8px,calc(32px-1rem))] leading-normal [font-size:min(1rem,max(8vw,16px))]">
        <h2 id={titleId} className="font-medium leading-tight text-text [font-size:min(1.125rem,max(8vw,18px))]">
          {t("safetyTitle")}
        </h2>
        <p className="mb-[max(6px,calc(28px-1rem))] mt-[max(4px,calc(24px-1rem))] text-muted">{body}</p>
        {content}
      </section>
    );
  return (
    <Dialog title={t("safetyTitle")} body={body} onCancel={close} testId="safety-card" initialFocus="title" capText defaultColours>
      {content}
      {/* Close is secondary (outline): the help above is what stands out
          (decision 206, the same as the app). */}
      <button type="button" data-testid="safety-close" className={`${dialogButton()} ${help}`} onClick={close}>
        {t("safetyClose")}
      </button>
    </Dialog>
  );
}

// The help button (meGetHelpNow, "Want to talk to someone?", decision 153).
// Its tap is the one help event counted (cta_help_open, specs/analytics.md),
// and only where the button is always there (counted, UX & PM + the Reviewer,
// 17 Nov): one shown because of a crisis match or a hard week would tell, by its
// page, that the match happened, so those never count. The card showing by
// itself, and every helpline or call tap, never do.
//
// opens the card, at the top
// of Me on its own and under a reflection that names it. A calm secondary
// button, never red or alarming (decision 128). neutral: on Me, where
// nothing flagged led to it. A real link to the public help page, so help never depends on the
// page's scripts (#248); once they're running it opens the card instead. The link carries the
// country, so that page can show its numbers without reading the account. Its words stay whole: browser
// hyphens split "par-ler" with room to spare (Web Tester). It stops growing at about 200 % on a narrow
// screen, in em, so at the normal size it's the size of the text around it.
// icon: Today's standing help button (UX & PM, 13 Nov; specs/1.2-features.md): a lifebuoy, named
// and titled with the same words, opening the same card. Quiet (no colour of its own, no banner) and
// 48 px in px, so large text never makes it push Write out of Today's header.
// reopen: sign-in's. The card was open when the session ended, so it opens again here by itself (UX, 25 Dec;
// lib/safety/helpCardShown), with this button's neutral words whatever had opened it. Not counted: nobody tapped.
export function GetHelpNow({ country, testId, className, neutral, icon, counted = false, reopen = false }: { country: string | null | undefined; testId: string; className?: string; neutral?: boolean; icon?: boolean; counted?: boolean; reopen?: boolean }) {
  const count = counted ? "cta_help_open" : undefined;
  const t = useTranslations("me");
  const [open, setOpen] = useState(false);
  const asked = useHelpCardAsked() && reopen;
  const close = useCallback(() => {
    setOpen(false);
    if (reopen) helpCardAnswered();
  }, [reopen]);
  useEffect(() => (reopen ? helpCardLeft : undefined), [reopen]);
  const openCard = (e: MouseEvent) => {
    // A new tab or window is still theirs to ask for.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    setOpen(true);
  };
  const name = t("meGetHelpNow");
  return (
    <>
      {icon ? (
        <Link
          href={country ? `/help/get-help-now?country=${encodeURIComponent(country)}` : "/help/get-help-now"}
          prefetch={false}
          data-testid={testId}
          data-count={count}
          data-help-entry=""
          onClick={openCard}
          aria-label={name}
          title={name}
          className={className ?? "inline-flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-full text-muted hover:bg-pill hover:text-text"}
        >
          <LifebuoyIcon />
        </Link>
      ) : (
        // data-help-entry: the way to help keeps whole words at any size (globals.css).
        <Link href={country ? `/help/get-help-now?country=${encodeURIComponent(country)}` : "/help/get-help-now"} prefetch={false} data-testid={testId} data-count={count} data-help-entry="" onClick={openCard} className={className ?? `${dialogButton(false, false)} [font-size:min(1em,max(10vw,32px))]`}>
          {name}
        </Link>
      )}
      {(open || asked) && <SafetyCard country={country} onClose={close} neutral={neutral} />}
    </>
  );
}

// A lifebuoy, in the tab bar's line style; its name is the link's (aria-label), so it's hidden here.
function LifebuoyIcon() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" data-testid="lifebuoy-icon">
      <circle cx="12" cy="12" r="10" />
      <circle cx="12" cy="12" r="4" />
      <path d="m4.93 4.93 4.24 4.24M14.83 9.17l4.24-4.24M14.83 14.83l4.24 4.24M9.17 14.83l-4.24 4.24" />
    </svg>
  );
}
