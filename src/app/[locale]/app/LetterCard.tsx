"use client";

import { useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { dialogButton } from "@/components/Dialog";
import { localKey } from "@/lib/localData";
import { keepHelpCard } from "@/lib/safety/helpCardShown";
import { JOURNAL_CARD } from "@/lib/ui/journalLayout";
import { letterNotNow, openLetter } from "./me/letters/actions";

// A letter from you, on its day (1.2; content/contracts/letters.json). Only the date it was written
// until Open: the text isn't in the page before then, only fetched by Open. Not now: that letter a
// week on (the server), and no letter card again today on this device (UX 12 Nov, as the app and
// the toolbox card): one offer a day, not one letter after another. Stored per user and day,
// removed on sign-out (SIGN_OUT_TRACE_KINDS).
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};
// The day's hide. "help" is what an older version of the page kept for some letters: hidden too.
const HIDDEN = "1";
const hiddenFor = (key: string): boolean => {
  try {
    const value = window.localStorage.getItem(key);
    return value === HIDDEN || value === "help";
  } catch {
    return false;
  }
};

// The session ended: the page goes to sign-in, and an open help card goes on there.
const unanswered = (e: unknown) => {
  keepHelpCard(e);
  return { status: "error" as const };
};

export type TodayLetter = { id: string; writtenLabel: string };

// Rendered whenever letters are on, with or without a letter due: the opened one stays when the
// page is read again and brings none.
export function LetterCard({ letter, uid, today }: { letter: TodayLetter | null; uid: string; today: string }) {
  const key = localKey("letter-card-hidden", uid, today);
  const hidden = useSyncExternalStore(subscribe, () => hiddenFor(key), () => false);
  // Not now this visit, when storage can't keep it: the same, until the page reloads.
  const [gone, setGone] = useState(false);
  // The letter opened on this visit. It isn't due any more, so when the page is read again it brings none, or the next one:
  // the one they're reading stays (UX, 25 Dec).
  const [opened, setOpened] = useState<TodayLetter | null>(null);
  // Hidden for today, unless this letter is open here (it was opened before Not now could hide it).
  const due = opened ?? (gone || hidden ? null : letter);
  if (!due) return null;
  return <DueLetter letter={due} storageKey={key} onOpened={() => setOpened(due)} onNotNow={() => setGone(true)} />;
}

function DueLetter({ letter, storageKey, onOpened, onNotNow }: { letter: TodayLetter; storageKey: string; onOpened: () => void; onNotNow: () => void }) {
  const { id, writtenLabel } = letter;
  const t = useTranslations("letters");
  const tt = useTranslations("today");
  const [body, setBody] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const open = async () => {
    setBusy(true);
    setFailed(false);
    const result = await openLetter(id).catch(unanswered);
    setBusy(false);
    if (result.status === "ok") {
      setBody(result.body);
      onOpened();
    } else setFailed(true);
  };
  const notNow = async () => {
    setBusy(true);
    setFailed(false);
    const result = await letterNotNow(id).catch(unanswered);
    setBusy(false);
    if (result.status !== "ok") return setFailed(true);
    try {
      window.localStorage.setItem(storageKey, HIDDEN);
    } catch {
      // storage unavailable: gone until the page reloads
    }
    listeners.forEach((cb) => cb());
    onNotNow();
    // The card goes with its button: focus to Today's heading, as other cards do.
    document.getElementById("today-title")?.focus();
  };

  return (
    <section aria-labelledby="letter-card-title" data-testid="letter-card" className={JOURNAL_CARD}>
      <h2 id="letter-card-title" className="text-lg font-medium text-text">
        {t("cardLine", { date: writtenLabel })}
      </h2>
      {body !== null ? (
        <p data-testid="letter-card-body" className="mt-3 whitespace-pre-wrap text-text [overflow-wrap:break-word]">
          {body}
        </p>
      ) : (
        <div className="mt-3 flex flex-wrap gap-[12px]">
          <button type="button" data-testid="letter-card-open" disabled={busy} onClick={() => void open()} className={dialogButton(true)}>
            {t("open")}
          </button>
          <button type="button" data-testid="letter-card-not-now" disabled={busy} onClick={() => void notNow()} className={dialogButton()}>
            {t("notNow")}
          </button>
        </div>
      )}
      {failed && (
        <p role="alert" data-testid="letter-card-failed" className="mt-2 text-sm text-text">
          {tt("errGeneric")}
        </p>
      )}
    </section>
  );
}
