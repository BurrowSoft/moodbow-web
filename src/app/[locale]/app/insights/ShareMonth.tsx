"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Dialog, dialogButton } from "@/components/Dialog";
import { segment } from "@/lib/ui/journalLayout";
import { drawCard } from "@/lib/share/drawCard";
import { stripPngMetadata } from "@/lib/share/pngChunks";
import { cardFileName, formatMonth, LAYOUT, MIN_CHECK_INS, monthBands, THEMES, type CardFormat, type CardTheme } from "@/lib/share/moodbow";
import { MILESTONE_TITLE_SIZE, type Milestone } from "@/lib/share/cards";
import { MIN_POINTS, type Range } from "@/lib/journal/insights";
import { graphemeCount, preview } from "@/lib/journal/entry";
import { loadMonthCheckIns, loadYearCheckIns } from "./shareActions";
import { YEAR_MIN_MONTHS, yearBands, yearFileName } from "@/lib/share/year";
import type { MonthCheckIn } from "@/lib/share/moodbow";
import { countTap } from "@/lib/analyticsEvents";
import { pageGate } from "@/lib/conditions";
import { keepHelpCard } from "@/lib/safety/helpCardShown";

// Days you showed up (1.4 C, showed-up-live): the cards' count line becomes "Showed up on n days",
// one family with Insights' line (UX 18 Nov); before that, "n days journaled" as today.
const daysKey = pageGate("showed-up-live") !== "hidden" ? "shareShowedUp" : "shareDaysJournaled";

// "My month's moodbow" (M10, specs/m10-share-card.md): preview first,
// always. The card is drawn here in the browser from the month's moods and
// only leaves it if the person shares or downloads it (decision 20). Only
// colours, the month, the count and their own optional line are on it.
// asLink: the quiet text-link trigger (a Timeline month header, decision 161).
// The 1.1 cards (decision 169, behind share-cards-more): with chart and/or
// milestone given, a type switch Moodbow / Chart / Milestone; initialType
// picks the card it opens on (Today's milestone card opens on Milestone).
// year (1.1 J, decision 184): the year on offer (December: this year;
// January: last year), where the year card is on; its type shows once that
// year has at least 3 coloured months.
export type CardType = "moodbow" | "chart" | "milestone" | "year";
const RANGE_KEYS: Record<Range, "shareRangeWeek" | "shareRangeMonth" | "shareRange3Months"> = {
  week: "shareRangeWeek",
  month: "shareRangeMonth",
  "3months": "shareRange3Months",
};
export function ShareMonth({
  month,
  dateLocaleTag,
  label,
  asLink = false,
  testId = "share-open",
  chart,
  milestone,
  year = null,
  initialType = "moodbow",
  onOpen,
  yearOnly = false,
  buttonText,
  buttonClassName,
  yearNote,
}: {
  month: string;
  dateLocaleTag: string;
  label?: "shareButton" | "shareThisMonth" | "milestoneShare" | "calShareMonth";
  asLink?: boolean;
  testId?: string;
  chart?: { range: Range; moods: (number | null)[] };
  milestone?: { n: Milestone; colours: string[] } | null;
  year?: number | null;
  initialType?: CardType;
  onOpen?: () => void;
  // Your year in Moodbow (1.4 A): the Year card alone, counted as year_review_share. The person's
  // own optional line stays (UX's ruling, 18 Nov); yearNote says what the image holds.
  yearOnly?: boolean;
  yearNote?: string;
  buttonText?: string;
  buttonClassName?: string;
}) {
  const t = useTranslations("share");
  const tt = useTranslations("today");
  const tm = useTranslations("me");
  const ti = useTranslations("insights");
  const [open, setOpen] = useState(false);
  const [yearRows, setYearRows] = useState<MonthCheckIn[] | null>(null);
  const [theme, setTheme] = useState<CardTheme>("light");
  const yearCard = year !== null && yearRows ? yearBands(yearRows, year, theme) : null;
  const yearOn = !!yearCard && yearCard.colouredMonths >= YEAR_MIN_MONTHS;
  const types: CardType[] = yearOnly ? ["year"] : ["moodbow", ...(chart ? (["chart"] as const) : []), ...(milestone ? (["milestone"] as const) : []), ...(yearOn ? (["year"] as const) : [])];
  const [type, setType] = useState<CardType>(initialType);
  const [colours, setColours] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [format, setFormat] = useState<CardFormat>("story");
  const [line, setLine] = useState("");
  const [canShareFiles, setCanShareFiles] = useState(false);
  // The finished PNG, made when the preview has drawn (see send).
  const [file, setFile] = useState<File | null>(null);
  // The browser gave no PNG (or one the filter can't read): nothing to
  // share, and never the unfiltered bytes (reviewer #31).
  const [encodeFailed, setEncodeFailed] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);

  // The loading line is filled a moment after the dialog opens: a live
  // region that appears with its text often isn't announced.
  const [sayLoading, setSayLoading] = useState(false);
  // Cleared on close and on unmount, so it never fires after the dialog (or
  // the page) is gone.
  const sayLoadingTimer = useRef<number | null>(null);
  const clearSayLoading = useCallback(() => {
    if (sayLoadingTimer.current !== null) window.clearTimeout(sayLoadingTimer.current);
    sayLoadingTimer.current = null;
  }, []);
  useEffect(() => clearSayLoading, [clearSayLoading]);
  const start = () => {
    setOpen(true);
    if (yearOnly) countTap("year_review_share");
    else countTap("share_month_opened");
    setType(yearOnly ? "year" : types.includes(initialType) ? initialType : "moodbow");
    onOpen?.();
    setSayLoading(false);
    clearSayLoading();
    sayLoadingTimer.current = window.setTimeout(() => {
      sayLoadingTimer.current = null;
      setSayLoading(true);
    }, 100);
    setColours(null);
    setFailed(false);
    // The page's current theme is the default: one chosen in Me →
    // Appearance (<html data-theme>, decision 133), else the system's.
    const chosen = document.documentElement.dataset.theme;
    setTheme(chosen === "dark" || chosen === "light" ? chosen : window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    const probe = typeof File !== "undefined" ? new File([""], cardFileName(month), { type: "image/png" }) : null;
    setCanShareFiles(!!probe && typeof navigator.canShare === "function" && navigator.canShare({ files: [probe] }));
    if (!yearOnly)
      loadMonthCheckIns(month)
        .then((r) => (r.status === "ok" ? setColours(monthBands(r.checkIns, month)) : setFailed(true)))
        .catch((e) => {
          // The session ended: the page goes to sign-in, and an open help card goes on there (the year's, below, too).
          keepHelpCard(e);
          setFailed(true);
        });
    // The year's moods, for its card (a failed read just means no Year type; with yearOnly, the
    // error line).
    setYearRows(null);
    if (year !== null)
      loadYearCheckIns(year)
        .then((r) => (r.status === "ok" ? setYearRows(r.checkIns) : yearOnly && setFailed(true)))
        .catch((e) => {
          keepHelpCard(e);
          if (yearOnly) setFailed(true);
        });
  };
  const close = useCallback(() => {
    clearSayLoading();
    setOpen(false);
  }, [clearSayLoading]);

  const enough = colours !== null && colours.length >= MIN_CHECK_INS;
  // What's still loading: the month (its card), or, with yearOnly, the year.
  const loading = yearOnly ? yearRows === null : type === "moodbow" && colours === null;
  const maxChars = LAYOUT[format].line.maxChars;
  // Characters left, as people see them; never below 0 after a switch to the
  // shorter square limit (the card draws only the first maxChars).
  const left = Math.max(0, maxChars - graphemeCount(line));
  // What the chosen card shows: its title, its count line, its colours (the
  // chart card draws the line instead), and the file's name.
  const chartPoints = chart ? chart.moods.filter((m) => m !== null).length : 0;
  const card =
    (type === "year" || yearOnly) && yearCard && year !== null
      ? { ready: yearOn, title: t("shareYearTitle", { year }), days: t(daysKey, { n: yearCard.days }), colours: yearCard.colours, file: yearFileName(year), label: t("shareYear") }
      : type === "chart" && chart
      ? { ready: chartPoints >= MIN_POINTS, title: t(RANGE_KEYS[chart.range]), days: t(daysKey, { n: chartPoints }), colours: [] as string[], file: `moodbow-chart-${chart.range}.png`, label: t("shareChart") }
      : type === "milestone" && milestone
        ? { ready: true, title: t("shareMilestoneText", { n: milestone.n }), days: "", colours: milestone.colours, file: `moodbow-${milestone.n}-days.png`, label: t("shareMilestone") }
        : { ready: enough, title: formatMonth(month, dateLocaleTag), days: colours ? t(daysKey, { n: colours.length }) : "", colours: colours ?? [], file: cardFileName(month), label: t("shareMoodbow") };
  // What the card draws, as one value: a redraw whenever any of it changes
  // (card itself is a new object each render, reviewer #72).
  const drawKey = [type, card.title, card.days, card.colours.join(), type === "chart" ? (chart?.moods.join() ?? "") : ""].join("|");

  // Draw (again) whenever something on the card changes.
  useEffect(() => {
    const el = canvas.current;
    if (!open || !card.ready || !el) return;
    let cancelled = false;
    setFile(null);
    setEncodeFailed(false);
    (async () => {
      // The page's face: Prompt on a Vietnamese page (globals.css, html:lang(vi)), else Poppins.
      const face = document.documentElement.lang === "vi" ? "--font-prompt" : "--font-poppins";
      const family = getComputedStyle(document.documentElement).getPropertyValue(face).trim() || "sans-serif";
      await Promise.all([document.fonts?.load(`500 72px ${family}`), document.fonts?.load(`400 44px ${family}`)]).catch(() => undefined);
      const logo = new Image();
      logo.src = THEMES[theme].logo;
      // decode() where the browser has it; else the load event.
      await (typeof logo.decode === "function" ? logo.decode() : new Promise((done) => (logo.onload = logo.onerror = done))).catch(() => undefined);
      const ctx = el.getContext("2d");
      if (cancelled || !ctx) return;
      el.width = LAYOUT[format].width;
      el.height = LAYOUT[format].height;
      drawCard(ctx, {
        format,
        theme,
        colours: card.colours,
        monthLabel: card.title,
        daysLabel: card.days,
        line,
        fontFamily: `${family}, sans-serif`,
        logo: logo.complete && logo.naturalWidth > 0 ? logo : null,
        lineChart: type === "chart" ? chart?.moods : undefined,
        titleSize: type === "milestone" ? MILESTONE_TITLE_SIZE[format] : undefined,
      });
      // Pixels only: every chunk the browser's encoder adds is dropped
      // (lib/share/pngChunks.ts); the name is the month.
      el.toBlob(async (blob) => {
        if (cancelled) return;
        const png = blob ? stripPngMetadata(new Uint8Array(await blob.arrayBuffer())) : null;
        if (cancelled) return;
        if (png) setFile(new File([png as BlobPart], card.file, { type: "image/png" }));
        else setEncodeFailed(true);
      }, "image/png");
    })();
    return () => {
      cancelled = true;
    };
    // card is a new object each render; drawKey stands for its content.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, card.ready, drawKey, colours, format, theme, line, month, dateLocaleTag, t]);

  const download = (f: File) => {
    const url = URL.createObjectURL(f);
    const a = document.createElement("a");
    a.href = url;
    a.download = f.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  // share() is called right in the click (Safari only allows it during the
  // click's user activation), so the file is ready before: made when the
  // preview finishes drawing. Cancelling the sheet is nothing; any other
  // refusal falls back to a download.
  const send = () => {
    if (!file) return;
    if (!canShareFiles) return download(file);
    navigator.share({ files: [file] }).catch((e: unknown) => {
      if ((e as { name?: string })?.name !== "AbortError") download(file);
    });
  };

  const choice = segment;

  return (
    <>
      <button
        type="button"
        data-testid={testId}
        onClick={start}
        className={buttonClassName ?? (asLink ? "inline-flex min-h-11 items-center text-sm font-medium text-accent underline underline-offset-4" : dialogButton())}
      >
        {buttonText ?? t(label ?? "shareButton")}
      </button>
      {open && (
        <Dialog title={t("shareTitle")} onCancel={close} testId="share-dialog">
          <div className="w-full space-y-4 text-left">
            {/* Always there while the dialog is open, filled while loading, so
                it's announced (review of #46). */}
            <p role="status" className="sr-only" data-testid="share-loading">
              {sayLoading && loading && !failed ? t("shareLoading") : null}
            </p>
            {yearOnly ? (
              <h3 className="font-medium text-text" data-testid="share-type-year">
                {t("shareYear")}
              </h3>
            ) : types.length > 1 ? (
              <div className="flex flex-wrap gap-2" role="group" aria-label={t("shareCardType")}>
                {types.map((k) => (
                  <button key={k} type="button" data-testid={`share-type-${k}`} aria-pressed={type === k} onClick={() => setType(k)} className={choice(type === k)}>
                    {t(k === "moodbow" ? "shareTypeMonth" : k === "chart" ? "shareChart" : k === "year" ? "shareYear" : "shareMilestone")}
                  </button>
                ))}
              </div>
            ) : (
              <h3 className="font-medium text-text" data-testid="share-type-moodbow">
                {t("shareMoodbow")}
              </h3>
            )}
            {(type === "moodbow" || yearOnly) && failed ? (
              <p role="alert" className="font-medium text-accent">
                {tt("errGeneric")}
              </p>
            ) : loading ? (
              <span className="block h-6 w-6 animate-spin rounded-full border-2 border-border border-t-accent motion-reduce:animate-none" aria-hidden="true" />
            ) : !card.ready ? (
              <p data-testid="share-not-enough" className="text-muted">
                {type === "chart" ? ti("chartNotEnough") : t("shareNotEnough")}
              </p>
            ) : (
              <>
                <canvas
                  ref={canvas}
                  role="img"
                  aria-label={card.label}
                  aria-describedby="share-preview-desc"
                  data-testid="share-preview"
                  className={`mx-auto block rounded-xl border border-border ${format === "story" ? "h-[320px] w-[180px]" : "h-[240px] w-[240px]"}`}
                />
                {/* What the image says, for screen readers (the title, the count and the line). */}
                <p id="share-preview-desc" className="sr-only">
                  <span>{card.title}</span> <span>{card.days}</span> <span>{line}</span>
                </p>
                {/* Two choices, two named groups (decision 143). */}
                <div className="flex flex-wrap gap-2">
                <div className="flex flex-wrap gap-2" role="group" aria-label={t("shareFormat")}>
                  <button type="button" data-testid="share-format-story" aria-pressed={format === "story"} onClick={() => setFormat("story")} className={choice(format === "story")}>
                    {t("shareStory")}
                  </button>
                  <button type="button" data-testid="share-format-square" aria-pressed={format === "square"} onClick={() => setFormat("square")} className={choice(format === "square")}>
                    {t("shareSquare")}
                  </button>
                </div>
                <div className="flex flex-wrap gap-2" role="group" aria-label={t("shareTheme")}>
                  <button type="button" data-testid="share-theme-light" aria-pressed={theme === "light"} onClick={() => setTheme("light")} className={choice(theme === "light")}>
                    {t("shareThemeLight")}
                  </button>
                  <button type="button" data-testid="share-theme-dark" aria-pressed={theme === "dark"} onClick={() => setTheme("dark")} className={choice(theme === "dark")}>
                    {t("shareThemeDark")}
                  </button>
                </div>
                </div>
                <label htmlFor="share-line" className="block leading-[1.429] [font-size:min(0.875rem,max(8.75vw,28px))] font-medium text-text">
                  {t("shareAddLine")}
                </label>
                <input
                  id="share-line"
                  data-testid="share-line"
                  value={line}
                  // The limit counts characters as people see them (an emoji
                  // is one), so no maxLength: it counts code units (decision 206).
                  onChange={(e) => setLine(preview(e.target.value, maxChars))}
                  aria-describedby="share-line-count"
                  className="block w-full rounded-2xl border border-border bg-bg px-[16px] py-3 text-text"
                />
                {/* Shown always; announced only at 10 left and at 0, not on
                    every key (decision 143). */}
                <p id="share-line-count" data-testid="share-line-count" className="leading-[1.429] [font-size:min(0.875rem,max(8.75vw,28px))] text-muted">
                  {t("shareLineCount", { count: left })}
                </p>
                <p role="status" className="sr-only" data-testid="share-line-count-announce">
                  {left === 10 || left === 0 ? t("shareLineCount", { count: left }) : null}
                </p>
                {yearOnly && yearNote && (
                  <p data-testid="share-year-note" className="leading-[1.429] [font-size:min(0.875rem,max(8.75vw,28px))] text-muted">
                    {yearNote}
                  </p>
                )}
                <p className="leading-[1.429] [font-size:min(0.875rem,max(8.75vw,28px))] text-muted">{t("sharePrivacyNote")}</p>
                {encodeFailed && (
                  <p role="alert" data-testid="share-encode-failed" className="font-medium text-accent">
                    {tt("errGeneric")}
                  </p>
                )}
                <div className="flex flex-wrap justify-end gap-3">
                  <button type="button" data-testid="share-send" onClick={send} disabled={!file} className={`${dialogButton(true)} disabled:opacity-50`}>
                    {canShareFiles ? t("shareSend") : t("shareDownload")}
                  </button>
                </div>
              </>
            )}
          </div>
          {/* Always there (also while loading, or with nothing to share):
              where focus goes when the dialog opens, and a way out without
              Esc, e.g. for a touch screen reader (a11y pass). */}
          <button type="button" data-testid="share-close" className={dialogButton()} onClick={close}>
            {tm("cancel")}
          </button>
        </Dialog>
      )}
    </>
  );
}
