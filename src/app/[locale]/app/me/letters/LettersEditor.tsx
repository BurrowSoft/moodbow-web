"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { Dialog, dialogButton } from "@/components/Dialog";
import { GetHelpNow, SafetyCard } from "@/components/SafetyCard";
import { LETTER_RULES, type Letter, type LetterMonths } from "@/lib/journal/letters";
import { DEFAULT_REMINDERS, opensOn, remindersValid, type LetterReminder } from "@/lib/journal/letterReminders";
import { LetterReminders } from "./LetterReminders";
import { dateLine } from "@/lib/journal/today";
import { flagsCrisis } from "@/lib/safety/crisis";
import { afterHelpCard, helpCardShown, keepHelpCard } from "@/lib/safety/helpCardShown";
import { useWordCheck } from "@/lib/safety/useWordCheck";
import { holdLeaving, holdLinks } from "@/lib/ui/leaveGuard";
import { LockedItem } from "../../PlusSheet";
import { deleteLetter, openLetter, saveLetter, type LetterResult } from "./actions";

const MONTHS_KEY: Record<LetterMonths, "in1" | "in3" | "in6" | "in12"> = { 1: "in1", 3: "in3", 6: "in6", 12: "in12" };
const SECTION = "rounded-3xl border border-border bg-surface p-[24px] max-sm:px-[max(12px,calc(40px-1rem))]";

// Me → Letters to future me (1.2; content/contracts/letters.json). Write one and choose when it opens;
// a locked one shows only its dates (its text isn't even here until it's opened); open early
// with a confirm (only before opens_on; on or after its day, Open just opens); delete with a
// confirm; no edit. The matcher runs on the text at saving and opens the help card on a
// match, as entries do. Nothing about that is stored.
// Moodbow Plus (1.3 §3): write "plus" shows the editor; "locked" shows a locked row whose tap
// opens the Plus sheet; "none" (the Plus row couldn't be read) shows neither. The list, Open,
// Not now and Delete never depend on it. If Plus lapses while a letter is being written, the
// server saves it once; after that, the text stays here with a Copy button, never lost.
export function LettersEditor({
  initial,
  dateLocaleTag,
  country,
  today,
  write,
}: {
  initial: Letter[];
  dateLocaleTag: string;
  country: string | null | undefined;
  today: string;
  write: "plus" | "locked" | "none";
}) {
  const t = useTranslations("letters");
  const tt = useTranslations("today");
  const tp = useTranslations("safetyPlan");
  const router = useRouter();
  const [lapsed, setLapsed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [letters, setLetters] = useState(initial);
  const [body, setBody] = useState("");
  const [months, setMonths] = useState<LetterMonths>(1);
  // Reminders (033): the opening day at 09:00 by default, and up to 3 heads-ups.
  const [reminders, setReminders] = useState<LetterReminder[]>(DEFAULT_REMINDERS);
  const [badReminders, setBadReminders] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [card, setCard] = useState(false);
  const { keywords, check } = useWordCheck();
  // The opened letters that get Get help now, from the letters alone: typing a new one doesn't read them all again.
  const withHelp = useMemo(() => new Set(letters.filter((l) => l.opened && flagsCrisis(l.body ?? "", keywords)).map((l) => l.id)), [letters, keywords]);
  // The same function every render: the dialog sets itself up again for a new one, and took the focus back to its title
  // each time an answer came.
  const closeCard = useCallback(() => setCard(false), []);
  const [confirm, setConfirm] = useState<{ kind: "open" | "delete"; letter: Letter } | null>(null);
  // A card that comes later, by itself (useWordCheck): an open question makes way, two dialogs would lock each other. Not
  // over a card that's open already.
  const lateCard = () => {
    if (helpCardShown()) return;
    setConfirm(null);
    setLeaving(null);
    setCard(true);
  };
  const date = (iso: string) => dateLine(iso, dateLocaleTag);

  // The text a save has sent, until its answer comes.
  const [sent, setSent] = useState<string | null>(null);
  // "Leave without saving?" is open; go: where they were going.
  const [leaving, setLeaving] = useState<{ go: () => void } | null>(null);
  const keepEditing = useCallback(() => setLeaving(null), []);
  const written = body.trim() !== "";
  // Not a letter that's on its way: its save finishes on the next page too. What was typed after Save isn't in it.
  const unsaved = written && body !== sent;

  // Leaving would drop the words: a link or a tab asks first, and so does a keyboard shortcut.
  useEffect(() => {
    if (!unsaved) return;
    const freeLinks = holdLinks((to) => setLeaving({ go: () => router.push(to) }));
    const freeShortcuts = holdLeaving((go) => setLeaving({ go }));
    return () => {
      freeLinks();
      freeShortcuts();
    };
  }, [unsaved, router]);
  // Closing or reloading the tab: the browser's own question (it can't show ours). While a save is out too: closing can
  // cut it off.
  useEffect(() => {
    if (!written) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      // Not with the help card open: Chrome takes a tap on one of its phone numbers for leaving the page, and would
      // ask before calling (the entry editor does the same).
      if (helpCardShown()) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [written]);

  const run = async <T,>(call: Promise<T>): Promise<T | null> => {
    setBusy(true);
    setFailed(false);
    // The session ended: the page goes to sign-in, and an open help card goes on there.
    const result = await call.catch(keepHelpCard);
    setBusy(false);
    return result;
  };
  const save = async () => {
    if (busy || body.trim() === "") return;
    // Before any request, as entries: the card needs no network (#190).
    if (check((list) => flagsCrisis(body, list), lateCard)) setCard(true);
    // A shorter "Open it" can leave a heads-up on or before today: say so, never send it.
    if (!remindersValid(reminders, today, opensOn(today, months))) return setBadReminders(true);
    setBadReminders(false);
    const before = new Set(letters.map((l) => l.id));
    // Only reminders that differ from the default travel (p_reminders): a database without 033 has
    // no such argument, and the default is what it does anyway (the Reviewer, #319).
    const custom = JSON.stringify(reminders) !== JSON.stringify(DEFAULT_REMINDERS);
    setSent(body);
    const result: LetterResult | null = await run(custom ? saveLetter(body, months, reminders) : saveLetter(body, months));
    setSent(null);
    // The server's own check (its today can differ from the page's near midnight): the same line.
    if (result?.status === "invalid_reminders") return setBadReminders(true);
    // Plus ended and its one save is used: keep the text on screen to copy.
    if (result?.status === "plus_required") return setLapsed(true);
    if (result?.status !== "ok") return setFailed(true);
    setLetters(result.letters);
    const made = result.letters.find((l) => !before.has(l.id));
    setSaved(made ? made.opensOn : null);
    // Only the text that was saved goes. Words typed while the save was out aren't in the letter: they stay, and so does
    // a question about them.
    setBody((now) => (now === body ? "" : now));
    setReminders(DEFAULT_REMINDERS);
  };
  const open = async (letter: Letter) => {
    const result = await run(openLetter(letter.id));
    setConfirm(null);
    if (result?.status !== "ok") return setFailed(true);
    setLetters((list) => list.map((l) => (l.id === letter.id ? { ...l, body: result.body, opened: true } : l)));
    // Opened outside Today's card (which the server matched first): matched here, as at saving.
    const helpFirst = () => {
      // Help first: a leave question opened meanwhile makes way, in the same step, so the card gets the focus.
      setLeaving(null);
      setCard(true);
    };
    if (check((list) => flagsCrisis(result.body, list), lateCard)) helpFirst();
  };
  const remove = async (letter: Letter) => {
    const result = await run(deleteLetter(letter.id));
    setConfirm(null);
    if (result?.status !== "ok") return setFailed(true);
    // Not under a help card opened meanwhile from this letter, which would go with it: once they close it (UX, 25 Dec).
    afterHelpCard(() => setLetters(result.letters));
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(body);
      setCopied(true);
    } catch {
      // No clipboard (an old browser, or permission): the text stays in the field to select.
      setCopied(false);
    }
  };

  return (
    <div className="space-y-6">
      {write === "locked" && (
        <section aria-labelledby="letter-new-title" data-testid="letters-locked" className={SECTION}>
          <h2 id="letter-new-title" className="text-lg font-medium text-text max-sm:[font-size:min(1.125rem,max(11.25vw,36px))]">
            {t("editorTitle")}
          </h2>
          <p className="mt-1 text-muted">{t("lockedBody")}</p>
          <div className="mt-3">
            <LockedItem
              label={t("writeLocked")}
              testId="letters-write-lock"
              className={`${dialogButton()} inline-flex items-center gap-2`}
            />
          </div>
        </section>
      )}
      {write === "plus" && (
      <section aria-labelledby="letter-new-title" className={SECTION}>
        <h2 id="letter-new-title" className="text-lg font-medium text-text max-sm:[font-size:min(1.125rem,max(11.25vw,36px))]">
          {t("editorTitle")}
        </h2>
        {letters.length === 0 && (
          <p data-testid="letters-empty" className="mt-1 text-muted">
            {t("empty")}
          </p>
        )}
        {/* noValidate: a heads-up a shorter "Open it" no longer fits is over its field's max; the
            editor's own line says so, not the browser's bubble (and Save isn't silently blocked). */}
        <form
          noValidate
          className="mt-3 flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <textarea
            value={body}
            onChange={(e) => {
              setBody(e.target.value);
              setSaved(null);
            }}
            placeholder={t("placeholder")}
            aria-label={t("editorTitle")}
            maxLength={LETTER_RULES.maxChars}
            rows={8}
            data-testid="letter-text"
            className="w-full min-w-0 rounded-2xl border border-border bg-surface p-[12px] text-text placeholder:text-muted"
          />
          <fieldset className="flex flex-wrap gap-x-4 gap-y-2">
            <legend className="mb-1 font-medium text-text">{t("openLabel")}</legend>
            {(LETTER_RULES.monthChoices as LetterMonths[]).map((m) => (
              <label key={m} className="flex min-h-11 items-center gap-[8px] text-text">
                {/* At least 24 px (audit D polish); the whole label still picks it. */}
                <input type="radio" name="letter-months" value={m} checked={months === m} onChange={() => setMonths(m)} data-testid={`letter-months-${m}`} className="h-6 w-6 shrink-0 accent-accent" />
                {/* At 300 % on a 320 px phone the section's column is about 270 px, and German's "Monaten" (7 letters, under
                    the global rule's 8) didn't fit beside the radio: 16 px sideways (journeys, #388/#389). Here, and only
                    here, words of 7 letters may hyphenate as well ("Mona-ten"): the choices hold no name (wholeNames.test). */}
                <span className="min-w-0 [hyphenate-limit-chars:7_3_3]">{t(MONTHS_KEY[m])}</span>
              </label>
            ))}
          </fieldset>
          <LetterReminders value={reminders} onChange={(next) => { setReminders(next); setBadReminders(false); }} today={today} opens={opensOn(today, months)} />
          {badReminders && (
            <p role="alert" data-testid="letter-reminders-invalid" className="text-sm text-text">
              {t("remindersInvalid")}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" data-testid="letter-save" disabled={busy || body.trim() === ""} className={dialogButton(true)}>
              {t("save")}
            </button>
            <p role="status" data-testid="letter-saved" className="text-sm text-muted">
              {saved ? t("savedLine", { date: date(saved) }) : ""}
            </p>
          </div>
          {lapsed && (
            <div role="alert" data-testid="letters-lapsed" className="flex flex-col gap-3">
              <p className="text-text">{t("lapsedBody")}</p>
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" data-testid="letter-copy" onClick={() => void copy()} className={dialogButton()}>
                  {t("copy")}
                </button>
                <p role="status" className="text-sm text-muted">
                  {copied ? t("copied") : ""}
                </p>
              </div>
            </div>
          )}
        </form>
      </section>
      )}

      {letters.length > 0 && (
        <ul data-testid="letters-list" className="space-y-3">
          {letters.map((letter) => (
            <li key={letter.id} data-testid="letter" data-locked={letter.opened ? undefined : ""} className="rounded-2xl border border-border bg-surface p-[16px]">
              {letter.opened ? (
                <>
                  {/* Matched each time it's shown, not only on the visit it was opened (the Reviewer's read, L1). */}
                  {withHelp.has(letter.id) && (
                    <div className="mb-3">
                      <GetHelpNow country={country} testId="letter-open-help" neutral />
                    </div>
                  )}
                  <p className="font-medium text-text">{t("cardLine", { date: date(letter.writtenOn) })}</p>
                  <p data-testid="letter-body" className="mt-2 whitespace-pre-wrap text-text [overflow-wrap:break-word]">
                    {letter.body}
                  </p>
                </>
              ) : (
                <p className="font-medium text-text">{t("timelineLine", { date: date(letter.opensOn) })}</p>
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                {!letter.opened && (
                  <button type="button" data-testid="letter-open" disabled={busy} onClick={() => (letter.opensOn > today ? setConfirm({ kind: "open", letter }) : void open(letter))} className={dialogButton()}>
                    {t("open")}
                  </button>
                )}
                <button type="button" data-testid="letter-delete" disabled={busy} onClick={() => setConfirm({ kind: "delete", letter })} className={dialogButton()}>
                  {t("delete")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {failed && (
        <p role="alert" data-testid="letters-failed" className="text-text">
          {tt("errGeneric")}
        </p>
      )}

      {confirm?.kind === "open" && (
        <Dialog title={t("earlyTitle")} body={t("earlyBody", { date: date(confirm.letter.opensOn) })} onCancel={() => setConfirm(null)} testId="letter-open-early">
          <button type="button" data-testid="letter-keep" onClick={() => setConfirm(null)} className={dialogButton(true)}>
            {t("keepForLater")}
          </button>
          <button type="button" data-testid="letter-open-now" disabled={busy} onClick={() => void open(confirm.letter)} className={dialogButton()}>
            {t("openNow")}
          </button>
        </Dialog>
      )}
      {confirm?.kind === "delete" && (
        <Dialog title={t("deleteTitle")} body={t("deleteBody")} onCancel={() => setConfirm(null)} testId="letter-delete-confirm">
          <button type="button" data-testid="letter-delete-keep" onClick={() => setConfirm(null)} className={dialogButton(true)}>
            {t("keep")}
          </button>
          <button type="button" data-testid="letter-delete-yes" disabled={busy} onClick={() => void remove(confirm.letter)} className={dialogButton()}>
            {t("delete")}
          </button>
        </Dialog>
      )}
      {/* The safety plan's question, with its words and its buttons. */}
      {leaving && (
        <Dialog title={tp("leaveTitle")} onCancel={keepEditing} testId="letter-leave">
          <button type="button" data-testid="letter-keep-editing" onClick={keepEditing} className={dialogButton(true)}>
            {tp("keepEditing")}
          </button>
          <button
            type="button"
            data-testid="letter-leave-anyway"
            onClick={() => {
              setBody("");
              setLeaving(null);
              // Once the question has closed, as in the entry editor: closing puts the focus back, and would undo where a
              // shortcut puts it.
              window.setTimeout(leaving.go, 0);
            }}
            className={dialogButton()}
          >
            {tp("leave")}
          </button>
        </Dialog>
      )}
      {card && <SafetyCard country={country} onClose={closeCard} />}
    </div>
  );
}
