"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Dialog, dialogButton } from "@/components/Dialog";
import { wholeNames } from "@/lib/wholeNames";
import { GetHelpNow, SafetyCard } from "@/components/SafetyCard";
import { BoConsent } from "./BoConsent";
import { BoReply } from "./BoReply";
import { ClearBo } from "./ClearBo";
import { Link } from "@/i18n/navigation";
import { BO_CLIENT_WAIT_MS, BO_DEFAULT_MAX_CHARS, BO_ERROR_TEXT, BO_WAIT_RETRY_MS, boCardMayOpen, boReasonProblem, type BoMessage, type BoProblem, type BoSend, type BoStatus } from "@/lib/journal/bo";
import { BO_PICTURE_ACCEPT, preparePicture } from "@/lib/journal/boPicture";
import { flagsCrisis } from "@/lib/safety/crisis";
import { CRISIS_KEYWORDS } from "@/lib/safety/keywords";
import { useKeyboardOpen } from "@/lib/ui/keyboardOpen";
import { useOutOfSight } from "@/lib/ui/outOfSight";
import { focusUnclaimed, markLeftBo, takeOpenedByButton } from "./boFocus";
import { keepBoAgreed, useBoAgreed } from "./boAgreed";
import { PRIMARY_SAVE } from "@/lib/ui/journalLayout";
import { BO_HEADING } from "@/lib/ui/largeText";
import { countTap } from "@/lib/analyticsEvents";

const BO_HEADER_MOST = 0.25;
// The usual save button, whose height doesn't grow with the text: at 300 % it took a quarter of
// a phone's window, and pushed a failed send's line out of view.
const BO_SEND = `${PRIMARY_SAVE} !min-h-[48px] !py-[8px] !px-[24px]`;
// Beside the box while a phone's keyboard is up, so the row, the box and Send all fit in what's
// left of the window, at 300 % too: the text is capped and the height doesn't grow with it.
const BO_TYPING_SEND = "inline-flex min-h-[48px] max-w-[45%] shrink-0 items-center justify-center rounded-full bg-accent px-[12px] text-center font-medium text-on-accent [font-size:min(1rem,max(8vw,16px))] [overflow-wrap:anywhere] hover:bg-accent-hover disabled:opacity-50";
// The compact row's text, capped to the phone, and a help button that doesn't grow with it.
const BO_END_TEXT = "[font-size:min(1rem,max(8vw,16px))]";
const BO_END_HELP = `inline-flex min-h-[44px] max-w-full items-center justify-center rounded-full border border-border bg-bg px-[12px] text-center font-medium text-text hover:bg-pill ${BO_END_TEXT}`;

// These end the conversation for now: there's no sending from here.
const CLOSED: BoProblem[] = ["region_off", "region_unknown", "bo_unavailable", "needs_email", "bo_not_available", "language_off", "age_off", "bo_off"];
// The same message may simply go again, or (region_unknown: the route may have failed)
// Bo may answer on a second look.
const RETRY: BoProblem[] = ["bo_failed", "no_answer", "offline", "in_progress", "rate_limited", "region_unknown"];

async function callBo<T>(body: object): Promise<T | { status: "no_answer" }> {
  try {
    const answer = await fetch("/api/bo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(BO_CLIENT_WAIT_MS) });
    return (await answer.json()) as T;
  } catch {
    return { status: "no_answer" };
  }
}

// The conversation. Replies are plain text, never links or markup. The unsent text
// lives only here, in memory: never a draft, gone on leaving or signing out. Whether
// a turn was flagged is used and dropped, never kept (rule 6). The help button is
// always on screen, so every limit and error has it. On a phone it's a full screen
// with a back link, on a wider one the tabs stay (UX), through the mark on the root
// (globals.css), as SignedInMark does. The footer goes in both, so this page carries
// the Consumer Health Data link itself: it collects personal information (Footer).
// Bo's text starts in view on arriving if it's no further down the window than this.
const BO_TEXT_START_MOST = 0.75;
// The keys that scroll a page, outside a field.
const BO_SCROLL_KEYS = ["PageUp", "PageDown", "ArrowUp", "ArrowDown", "Home", "End", " "];

// A press in a row that's there only while typing leaves focus in the box: losing it takes the row away before the press
// is a click, and the box gets focus back when the help card closes.
const keepTyping = (e: MouseEvent) => e.preventDefault();

export function BoConversation({ uid, initial, country, back, healthData = false, consented = true, picturesAllowed = false }: { uid: string; initial: BoMessage[]; country: string | null | undefined; back?: ReactNode; healthData?: boolean; consented?: boolean; picturesAllowed?: boolean }) {
  const t = useTranslations("bo");
  // Bo is asked in the page's language, which the function checks against its own list.
  const language = useLocale();
  const tc = useTranslations("common");
  const tm = useTranslations("me");
  useLayoutEffect(() => {
    document.documentElement.dataset.boScreen = "";
    return () => {
      delete document.documentElement.dataset.boScreen;
    };
  }, []);
  const [messages, setMessages] = useState(initial);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<BoProblem | null>(null);
  const [full, setFull] = useState(false);
  const [maxChars, setMaxChars] = useState(BO_DEFAULT_MAX_CHARS);
  const [card, setCard] = useState(false);
  // Opened by a help button here. Held by the page, not the button: the rows above the box go as the card takes focus
  // from it (that's the keyboard closing), and the card must stay.
  const [help, setHelp] = useState(false);
  const openHelp = useCallback(() => setHelp(true), []);
  const closeHelp = useCallback(() => setHelp(false), []);
  // The page's read, and the function's answer on a send. The text stays, for after a yes.
  const [needsConsent, setNeedsConsent] = useState(!consented);
  // Bo's own text is shown once, also to someone whose AI is already on: until they have agreed to it
  // here, or have a conversation (the app's rule). null: this browser hasn't been asked yet, as on the
  // server, so neither the text nor the box shows for that moment.
  const agreed = useBoAgreed(uid);
  const [talkedBefore] = useState(initial.length > 0);
  const askFirst = needsConsent || (!talkedBefore && agreed === false);
  const boxReady = !needsConsent && (talkedBefore || agreed === true);
  // Status's or the last reply's help_country: the card's first numbers, only ever a country the
  // server verified (UX, 2026-11-09).
  const [helpCountry, setHelpCountry] = useState<string | null>(null);
  // Pictures: offered only when the flag allows and the function says so. One per message,
  // in memory only, shown for this visit; the object URLs go with the screen.
  const [picturesOffered, setPicturesOffered] = useState(false);
  // Today's pictures used (024): a line where attach was, with nothing to tap (app #228).
  const [picturesLimit, setPicturesLimit] = useState(false);
  const [picture, setPicture] = useState<{ url: string; base64: string } | null>(null);
  const [pictureState, setPictureState] = useState<"idle" | "reading" | "unreadable">("idle");
  const [pictureConsent, setPictureConsent] = useState<"not-yet" | "asking" | "given">("not-yet");
  const closePictureConsent = useCallback(() => setPictureConsent("not-yet"), []);
  const pictureInput = useRef<HTMLInputElement>(null);
  const objectUrls = useRef<string[]>([]);
  useEffect(() => {
    const urls = objectUrls.current;
    return () => {
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, []);
  // A retry of the same message keeps its key, so it can't be answered or saved twice.
  const attempt = useRef<{ key: string; text: string; picture?: string } | null>(null);
  const cardOpenedAt = useRef<number | null>(null);
  const end = useRef<HTMLDivElement>(null);
  // The line and help are always on screen (UX; the disclosures in specs/bo-risk-read.md).
  // At large text the header can fill the window and cover what's under it, so past a
  // quarter of it, it scrolls away and a compact row holds them at the bottom instead.
  // Whichever is pinned, focus and scrolling clear it. A phone's keyboard shrinks only what's
  // visible, leaving anything sticky out of sight (Reviewer), so while it's up they sit just
  // above the box, which is what the browser keeps in view. Reading back with the keyboard up
  // scrolls that row away too, so a bar holds them at the edge of what's visible until it's back:
  // the line is the only thing that says on every visit that Bo is an AI (UX, 15 Dec).
  const keyboard = useKeyboardOpen();
  const typingRow = useRef<HTMLDivElement>(null);
  const away = useOutOfSight(typingRow, keyboard);
  // At the bottom the bar would lie over Send at the end of the page (large text, with the picture button): as much
  // room as the bar is tall goes under Send while it's there, so Send can be scrolled clear of it.
  const awayBar = useRef<HTMLDivElement>(null);
  const awayRoom = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (awayRoom.current) awayRoom.current.style.height = `${awayBar.current?.offsetHeight ?? 0}px`;
  }, [away]);
  useEffect(() => {
    if (keyboard) typingRow.current?.scrollIntoView?.({ block: "nearest" });
  }, [keyboard]);
  const header = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // Opened by Bo's button: focus on the heading, not the page's body. Leaving: the button
  // takes it back when its page shows it (boFocus.ts).
  useEffect(() => {
    if (takeOpenedByButton() && focusUnclaimed()) heading.current?.focus();
    return markLeftBo;
  }, []);
  const [pinned, setPinned] = useState(true);
  const endRow = useRef<HTMLDivElement>(null);
  // Before the first paint, so the row at the bottom is there when the page is placed, and nobody sees it come.
  useLayoutEffect(() => {
    const bar = header.current;
    if (!bar) return;
    const root = document.documentElement;
    const measure = () => {
      const fits = bar.offsetHeight <= window.innerHeight * BO_HEADER_MOST;
      setPinned(fits);
      root.style.scrollPaddingTop = fits ? `${bar.offsetHeight}px` : "";
      root.style.scrollPaddingBottom = fits ? "" : `${endRow.current?.offsetHeight ?? 0}px`;
    };
    measure();
    window.addEventListener("resize", measure);
    const watcher = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    watcher?.observe(bar);
    if (endRow.current) watcher?.observe(endRow.current);
    return () => {
      window.removeEventListener("resize", measure);
      watcher?.disconnect();
      root.style.scrollPaddingTop = "";
      root.style.scrollPaddingBottom = "";
    };
  }, [pinned]);

  const openCard = useCallback(() => {
    const now = Date.now();
    if (!boCardMayOpen(cardOpenedAt.current, now)) return;
    cardOpenedAt.current = now;
    setCard(true);
  }, []);
  const box = useRef<HTMLTextAreaElement>(null);
  // Back to the box, rather than to nothing: Send is off while a message goes, so it can't
  // take the focus back itself.
  const closeCard = useCallback(() => {
    setCard(false);
    requestAnimationFrame(() => box.current?.focus());
  }, []);

  const showStatus = useCallback((status: BoStatus | { status: "no_answer" }) => {
    if (status.status === "ok") {
      setMaxChars(status.maxChars);
      setPicturesOffered(status.pictures);
      setPicturesLimit(status.picturesLimit === true);
      // Kept even when a switch says no: help is on this screen too.
      setHelpCountry(status.helpCountry ?? null);
      setProblem(status.available ? null : boReasonProblem(status.reason));
    } else if (status.status === "error") {
      if (status.code === "not_authenticated") window.location.reload();
      else setProblem(status.code);
    } else setProblem(navigator.onLine ? "region_unknown" : "offline");
  }, []);
  // Only the latest question's answer counts: one from before a yes that comes after it would
  // close Bo again until a reload.
  const statusAsked = useRef(0);
  const askStatus = useCallback(() => {
    const mine = ++statusAsked.current;
    void callBo<BoStatus>({ action: "status", language }).then((status) => {
      if (mine === statusAsked.current) showStatus(status);
    });
  }, [language, showStatus]);
  // The status read before consent can say less than after it (pictures: app #228, Bo window
  // 2026-11-09), so the function is asked again once it's given.
  const consentGiven = useCallback(() => {
    setNeedsConsent(false);
    keepBoAgreed(uid);
    askStatus();
  }, [uid, askStatus]);

  useEffect(() => {
    askStatus();
    const asked = statusAsked;
    return () => {
      asked.current++;
    };
  }, [askStatus]);

  // To the end, unless that leaves the start of a line about this send above the window, as
  // at large text: then to its start, as the start is what says what happened (UX, #205). A
  // full conversation from an earlier send doesn't pull the page back. A new reply
  // that doesn't fit shows its start too, on arrival only, and a person who scrolled away while
  // it came stays where they went. Bo's line and help stay in the window: they're sticky.
  const problemLine = useRef<HTMLDivElement>(null);
  const fullLine = useRef<HTMLDivElement>(null);
  // Bo's own text is read from its start, never from its button. On arriving with nothing said yet the
  // page stays at its top, or goes to the text where large text leaves its start out of view; after a send, or under a conversation, it goes to where the text starts.
  const consentText = useRef<HTMLDivElement>(null);
  const hasSent = useRef(false);
  // Until the person does something here, what comes late (the row at the bottom, the pictures) places the
  // page again: it makes the page longer, and the row would be left lying over Send (Web Tester, #509).
  const touched = useRef(false);
  useEffect(() => {
    const touch = () => {
      touched.current = true;
    };
    const kinds = ["pointerdown", "keydown", "wheel", "touchmove"] as const;
    for (const kind of kinds) window.addEventListener(kind, touch, { passive: true });
    return () => {
      for (const kind of kinds) window.removeEventListener(kind, touch);
    };
  }, []);
  const placedFor = useRef<unknown[] | null>(null);
  const placed = useRef({ full: false, reply: initial.at(-1)?.id });
  // What the person did, not how far the page moved: a phone's keyboard closing as Send goes
  // off moves it too (Reviewer). A scrollbar drag isn't seen, and just goes to the reply.
  const scrolledAway = useRef(false);
  useEffect(() => {
    if (!sending) return;
    scrolledAway.current = false;
    const scrolled = () => {
      scrolledAway.current = true;
    };
    const key = (e: KeyboardEvent) => {
      if (BO_SCROLL_KEYS.includes(e.key) && !(e.target as Element | null)?.closest?.("textarea, input, select")) scrolled();
    };
    window.addEventListener("wheel", scrolled, { passive: true });
    window.addEventListener("touchmove", scrolled, { passive: true });
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("wheel", scrolled);
      window.removeEventListener("touchmove", scrolled);
      window.removeEventListener("keydown", key);
    };
  }, [sending]);
  useEffect(() => {
    // Neither the text nor the box yet, until this browser's yes is read: so arriving moves the page once.
    if (!askFirst && !boxReady) return;
    const why = [messages, sending, problem, full, askFirst, boxReady];
    const onlyLayout = placedFor.current !== null && why.every((v, i) => v === placedFor.current?.[i]);
    placedFor.current = why;
    if (onlyLayout && (touched.current || hasSent.current)) return;
    if (askFirst && messages.length === 0 && !problem && !hasSent.current) {
      const text = consentText.current;
      if (text && text.getBoundingClientRect().top > (window.innerHeight - (endRow.current?.offsetHeight ?? 0)) * BO_TEXT_START_MOST) text.scrollIntoView?.({ block: "start" });
      return;
    }
    const newFull = full && !placed.current.full;
    const last = messages.at(-1);
    const newReply = last?.author === "ai" && last.id !== placed.current.reply;
    if (!(newReply && scrolledAway.current)) {
      end.current?.scrollIntoView?.({ block: "end" });
      const replies = document.querySelectorAll<HTMLElement>('[data-testid="bo-message-ai"]');
      const line = problemLine.current ?? consentText.current ?? (newFull ? fullLine.current : newReply ? replies[replies.length - 1] : null);
      // The pinned header, when there is one, is this much of the window's top.
      const top = parseFloat(document.documentElement.style.scrollPaddingTop) || 0;
      if (line && line.getBoundingClientRect().top < top) line.scrollIntoView?.({ block: "start" });
    }
    placed.current = { full, reply: last?.id };
  }, [messages, sending, problem, full, askFirst, boxReady, pinned, picturesOffered, picturesLimit]);

  const tooLong = [...text].length > maxChars;
  const closed = problem !== null && CLOSED.includes(problem);
  const canSend = (text.trim() !== "" || picture !== null) && !tooLong && !sending && !closed && pictureState !== "reading";

  // Over the limit the server stops before its crisis check, and Send is off, so
  // this is the only check that text gets: once, when it crosses (Mobile Dev, H10).
  const change = (next: string) => {
    if ([...next].length > maxChars && !tooLong && flagsCrisis(next, CRISIS_KEYWORDS)) openCard();
    // A line about the last send doesn't belong to what's now in the box.
    if (problem && !closed) setProblem(null);
    setText(next);
  };

  const send = async () => {
    if (!canSend) return;
    const sent = text;
    // The picture that goes: one added while it waits stays for the next message (#210).
    const sentPicture = picture;
    // Before any request: the card needs no network (as for entries, #190).
    if (flagsCrisis(sent, CRISIS_KEYWORDS)) openCard();
    if (attempt.current?.text !== sent || attempt.current.picture !== sentPicture?.base64) attempt.current = { key: crypto.randomUUID(), text: sent, picture: sentPicture?.base64 };
    // Known to be offline: no request. navigator.onLine can also say online with no
    // connection, and that ends as no_answer.
    if (!navigator.onLine) return setProblem("offline");
    const client_key = attempt.current.key;
    hasSent.current = true;
    setSending(true);
    setProblem(null);
    // A retry sends the picture again: the function checks the key first, and ignores it
    // on a turn it already has (bo.md).
    const body = { action: "send", client_key, text: sent, language, ...(sentPicture ? { picture: { media_type: "image/jpeg", data: sentPicture.base64 } } : {}) };
    let answer = await callBo<BoSend>(body);
    // Another send of this key is running: wait, and retry once (bo.md).
    if (answer.status === "error" && answer.code === "in_progress") {
      await new Promise((done) => setTimeout(done, BO_WAIT_RETRY_MS));
      answer = await callBo<BoSend>(body);
    }
    setSending(false);
    // Send was off while it went, which dropped focus; back to the box, where the text is.
    requestAnimationFrame(() => box.current?.focus({ preventScroll: true }));
    if (answer.status === "ok") {
      // Every reply alike (specs/analytics.md): never what was said, never whether the card opened.
      countTap("bo_reply");
      // The country this message was checked with beats the last status's, none included: the
      // server's line then used Me's, and so does the card (Reviewer, 2026-11-09).
      setHelpCountry(answer.helpCountry ?? null);
      if (answer.openCard) openCard();
      setFull(answer.conversationFull);
      const { reply, conversationFull } = answer;
      const pictureUrl = sentPicture?.url;
      // Only the one that went: a picture added while it waited stays attached.
      setPicture((now) => (now === sentPicture ? null : now));
      setMessages((list) => [...list, { id: client_key, author: "person", body: sent, pictureUrl }, { id: `${client_key}-reply`, author: "ai", body: reply, sentWith: client_key, unkept: conversationFull }]);
      // Typed while it went (the box stays open for up to a minute): kept, and only what went
      // is taken out of it (B5, on paper).
      setText((now) => (now === sent ? "" : now.startsWith(sent) ? now.slice(sent.length).replace(/^\s+/, "") : now));
      attempt.current = null;
      return;
    }
    if (answer.status === "no_answer") return setProblem(navigator.onLine ? "no_answer" : "offline");
    // The session went: the layout sends them to sign in.
    if (answer.code === "not_authenticated") return window.location.reload();
    // Nothing was sent or stored (bo.md).
    if (answer.code === "ai_consent_required") return setNeedsConsent(true);
    // The text can still go, without the picture.
    if (answer.code === "pictures_off" || answer.code === "pictures_need_email" || answer.code === "picture_limit") {
      setPicture(null);
      setPicturesOffered(false);
      // The day's limit: its line takes attach's place, said once, with nothing to tap.
      if (answer.code === "picture_limit") return setPicturesLimit(true);
    }
    setProblem(answer.code);
  };

  const choosePicture = async (file: File | undefined) => {
    if (!file) return;
    setPictureState("reading");
    const made = await preparePicture(file);
    if (!made.ok) {
      setPicture(null);
      return setPictureState("unreadable");
    }
    const url = URL.createObjectURL(made.blob);
    objectUrls.current.push(url);
    setPicture({ url, base64: made.base64 });
    setPictureState("idle");
  };

  // Its own moment, before the first picture of a visit. Declining sends nothing, and
  // text still works.
  const addPicture = () => {
    if (pictureConsent === "given") pictureInput.current?.click();
    else setPictureConsent("asking");
  };

  const retry = () => void (closed || (text.trim() === "" && !picture) ? callBo<BoStatus>({ action: "status", language }).then(showStatus) : send());

  return (
    <div data-testid="bo-conversation" className="flex flex-col gap-4 [overflow-wrap:anywhere]">
      <header ref={header} data-testid="bo-header" data-pinned={pinned ? "" : undefined} className={`flex flex-wrap items-center gap-x-[8px] gap-y-[4px] bg-bg py-[8px] ${pinned && !keyboard ? "sticky top-0 z-10" : ""}`}>
        {back && <div className="md:hidden">{back}</div>}
        {/* Its own row where the page is a 13em column, where "Moodbow" fits, so the name stays whole (UX, 20 Nov:
            "Mood / bow" at fr 320 px / 300 %); Get help now goes under it, as it does wherever both don't fit. */}
        <h1 ref={heading} tabIndex={-1} className={BO_HEADING}>
          {wholeNames(t("screenLine"))}
        </h1>
        <GetHelpNow country={country} where={helpCountry} testId="bo-get-help" counted neutral onOpen={openHelp} />
      </header>
      <p className="text-sm text-muted">
        {t("smallLine")}
        {" "}
        <Link href="/help/bo" data-testid="bo-help" className="underline underline-offset-4">
          {t("helpLink")}
        </Link>
        {healthData && (
          <>
            {" "}
            <Link href="/consumer-health-data" data-testid="bo-health-data" className="underline underline-offset-4">
              {tc("consumerHealthData")}
            </Link>
          </>
        )}
      </p>
      <div role="log" aria-label={t("screenLine")} className="flex flex-col gap-3">
        {messages.length === 0 && <p className={bubble("ai")}>{t("firstLine")}</p>}
        {messages.map((m) =>
          m.author === "ai" ? (
            <BoReply key={m.id} message={m} className={bubble("ai")} />
          ) : (
            <div key={m.id} data-testid="bo-message-person" data-message-id={m.id} data-picture={m.pictureUrl ? "here" : m.hasPicture ? "kept" : undefined} className={bubble("person")}>
              {m.pictureUrl ? (
                // A blob of this visit's, which an image optimiser can't take.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={m.pictureUrl} alt={t("pictureAlt")} data-testid="bo-message-picture" className="mb-[8px] max-h-[240px] max-w-full rounded-xl" />
              ) : (
                m.hasPicture && <p data-testid="bo-message-photo" className="text-sm text-muted">{t("pictureStored")}</p>
              )}
              {m.body}
            </div>
          ),
        )}
        {sending && (
          <p data-testid="bo-typing" className={bubble("ai")}>
            <span aria-hidden="true" className="inline-block h-[8px] w-[24px] rounded-full bg-border motion-safe:animate-pulse" />
            <span className="sr-only">{t("typing")}</span>
          </p>
        )}
      </div>
      {full && (
        <div ref={fullLine} data-testid="bo-full" className="flex flex-col items-start gap-2 text-sm text-text">
          <p>{t("conversationFull")}</p>
          <div className="flex flex-wrap items-center gap-[12px]">
            <Link href="/app/me#me-your-data" data-testid="bo-full-export" className="inline-flex min-h-11 items-center font-medium text-accent underline underline-offset-4">
              {tm("meExport")}
            </Link>
            <ClearBo
              testId="bo-full-clear"
              onCleared={() => {
                setMessages([]);
                setFull(false);
              }}
            />
          </div>
        </div>
      )}
      {(problem || tooLong) && (
        <div ref={problemLine} role="alert" data-testid="bo-problem" className="flex flex-col items-start gap-2">
          <p className={`text-text ${BO_END_TEXT}`}>{t(tooLong ? "tooLong" : BO_ERROR_TEXT[problem as BoProblem])}</p>
          {problem && RETRY.includes(problem) && !tooLong && (
            <button type="button" data-testid="bo-retry" disabled={sending} onClick={retry} className={`inline-flex min-h-[44px] items-center rounded-full px-[12px] font-medium text-accent underline underline-offset-4 ${BO_END_TEXT}`}>
              {t("tryAgain")}
            </button>
          )}
        </div>
      )}
      {/* Today's pictures used: where attach was, plain text (no button, nothing to tap). In the
          page's flow, above the box, so at large text it scrolls away; help never moves (UX, app #228). */}
      {picturesAllowed && picturesLimit && !picturesOffered && !closed && boxReady && (
        <p data-testid="bo-picture-limit" className="text-sm text-muted">
          {t("pictureLimit")}
        </p>
      )}
      {askFirst && !closed && (
        <div ref={consentText} data-testid="bo-consent-text">
          <BoConsent onGiven={consentGiven} />
        </div>
      )}
      {!closed && boxReady && (
        <form
          className={`flex gap-2 ${keyboard ? "flex-row flex-wrap items-end" : "flex-col"}`}
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          {keyboard && (
            <div ref={typingRow} onMouseDown={keepTyping} data-testid="bo-typing-row" className="flex w-full flex-wrap items-center justify-between gap-x-[8px] gap-y-[2px]">
              <p className={`min-w-0 font-medium leading-tight text-text [overflow-wrap:anywhere] ${BO_END_TEXT}`}>{t("screenLine")}</p>
              <GetHelpNow country={country} where={helpCountry} testId="bo-get-help-typing" className={BO_END_HELP} neutral onOpen={openHelp} />
            </div>
          )}
          <textarea
            ref={box}
            data-testid="bo-text"
            aria-label={t("messageBox")}
            placeholder={t("messageBox")}
            value={text}
            rows={keyboard ? 2 : 3}
            // At most this tall, and scrolling inside, at any text size: a phone's keyboard leaves
            // about half the window, and the line and help sit just above this.
            autoComplete="off"
            onChange={(e) => change(e.target.value)}
            className={`w-full resize-none overflow-y-auto rounded-2xl border border-border bg-surface p-[12px] text-text ${keyboard ? "max-h-[96px] min-w-0 flex-1 basis-0" : "max-h-[160px]"}`}
          />
          {picturesAllowed && picturesOffered && (
            <div className="flex w-full flex-wrap items-center gap-[12px]">
              {/* No capture, so no camera; nothing asks for a browser permission. */}
              <input ref={pictureInput} type="file" accept={BO_PICTURE_ACCEPT} data-testid="bo-picture-input" className="hidden" aria-hidden="true" tabIndex={-1} onChange={(e) => {
                void choosePicture(e.target.files?.[0]);
                e.target.value = "";
              }} />
              {picture ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={picture.url} alt={t("pictureAlt")} data-testid="bo-picture-preview" className="max-h-[96px] max-w-full rounded-xl" />
                  <button type="button" data-testid="bo-picture-remove" onClick={() => setPicture(null)} className={dialogButton()}>
                    {t("pictureRemove")}
                  </button>
                </>
              ) : (
                <button type="button" data-testid="bo-picture-add" disabled={pictureState === "reading"} onClick={addPicture} className={dialogButton()}>
                  {t("pictureAdd")}
                </button>
              )}
              {pictureState === "reading" && <p role="status" className="text-sm text-muted">{t("pictureReading")}</p>}
              {pictureState === "unreadable" && <p role="alert" data-testid="bo-picture-unreadable" className="text-sm text-text">{t("pictureUnreadable")}</p>}
            </div>
          )}
          <button type="submit" data-testid="bo-send" disabled={!canSend} className={keyboard ? BO_TYPING_SEND : BO_SEND}>
            {t("send")}
          </button>
        </form>
      )}
      {pictureConsent === "asking" && (
        <Dialog title={t("pictureConsentTitle")} details={<p data-testid="bo-picture-consent-body" className="whitespace-pre-line text-text">{wholeNames(t("pictureConsentBody"))}</p>} onCancel={closePictureConsent} testId="bo-picture-consent">
          <button type="button" data-testid="bo-picture-consent-decline" onClick={closePictureConsent} className={dialogButton()}>
            {t("consentDecline")}
          </button>
          <button
            type="button"
            data-testid="bo-picture-consent-accept"
            onClick={() => {
              setPictureConsent("given");
              pictureInput.current?.click();
            }}
            className={dialogButton(true)}
          >
            {t("pictureConsentAccept")}
          </button>
        </Dialog>
      )}
      {!pinned && !keyboard && (
        <div ref={endRow} data-testid="bo-end-row" className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-x-[8px] gap-y-[2px] bg-bg py-[4px]">
          <p data-testid="bo-end-line" className={`min-w-0 font-medium leading-tight text-text [overflow-wrap:anywhere] ${BO_END_TEXT}`}>
            {t("screenLine")}
          </p>
          <GetHelpNow country={country} where={helpCountry} testId="bo-get-help-end" className={BO_END_HELP} neutral onOpen={openHelp} />
        </div>
      )}
      {keyboard && away && (
        <div ref={awayBar} onMouseDown={keepTyping} data-testid="bo-away-row" data-edge={away.edge} className="fixed z-20 flex flex-wrap items-center justify-between gap-x-[8px] gap-y-[2px] bg-bg px-[16px] py-[4px]" style={away.style}>
          <p className={`min-w-0 font-medium leading-tight text-text [overflow-wrap:anywhere] ${BO_END_TEXT}`}>{t("screenLine")}</p>
          <GetHelpNow country={country} where={helpCountry} testId="bo-get-help-away" className={`${BO_END_HELP} leading-tight`} neutral onOpen={openHelp} />
        </div>
      )}
      {keyboard && away?.edge === "bottom" && <div ref={awayRoom} data-testid="bo-away-room" aria-hidden="true" className="-mt-4" />}
      {card && <SafetyCard country={country} where={helpCountry} onClose={closeCard} />}
      {help && <SafetyCard country={country} where={helpCountry} onClose={closeHelp} neutral />}
      {/* Nothing to see in these two, so no gap above them where the window is short of room (large text, the keyboard
          up): the gap grows with the text, 48 px at 300 %, and German's two-line name and help then pushed the box's
          top out of view (Web Tester, 15 Dec). */}
      <div ref={end} data-testid="bo-end" className={keyboard || !pinned ? "-mt-4" : undefined} />
    </div>
  );
}

const bubble = (author: BoMessage["author"]) =>
  `max-w-[90%] whitespace-pre-wrap rounded-2xl p-[12px] [overflow-wrap:anywhere] ${author === "person" ? "self-end bg-pill text-text" : "self-start border border-border bg-surface text-text"}`;
