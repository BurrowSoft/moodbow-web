"use client";

import { startTransition, useActionState, useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { Link } from "@/i18n/navigation";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { EXERCISE_MINUTES, MOODS, SLEEP_HOURS, SLEEP_QUALITIES, SLEEP_START, STRESS_LEVELS, type CheckIn, type SleepQuality } from "@/lib/journal/checkIn";
import { CHECKIN_SAVED_EVENT } from "@/lib/journal/checkInSaved";
import { dateLine } from "@/lib/journal/today";
import { valueHex } from "@/lib/journal/valueColours";
import { localKey } from "@/lib/localData";
import { onSignOut } from "@/lib/signOutSignal";
import { SAVE_WAIT_MS, TimedOut, withTimeout } from "@/lib/ui/withTimeout";
import { SlowLoading } from "@/components/SlowLoading";
import { ValueDot } from "@/components/ValueDot";
import { Dialog, dialogButton } from "@/components/Dialog";
import { checkInChips, formatHours } from "./checkInChips";
import { JOURNAL_CARD, MOOD_FACE, MOOD_LABEL, MOOD_ROW, PRIMARY_SAVE } from "@/lib/ui/journalLayout";
import { MoodFace } from "@/components/MoodFace";
import { onArrival } from "@/lib/ui/arrival";
import { useUntilLoaded } from "@/lib/ui/untilLoaded";
import { saveCheckIn, type CheckInState } from "./actions";
import { publishTodayMood } from "@/lib/journal/todayMood";
import { useCheckInDraft } from "./CheckInDraft";
import { TagsField } from "./TagsField";
import { RoutineFailed, RoutineField, RoutineSummary, sameTicks, type CardRoutine } from "./RoutineField";
import { GetHelpNow, SafetyCard } from "@/components/SafetyCard";
import { claimLateNote, lateNoteKey } from "@/lib/journal/lateNote";
import { parseTags, tagsFlagCrisis } from "@/lib/journal/tags";
import { CRISIS_KEYWORDS } from "@/lib/safety/keywords";
import { countTap } from "@/lib/analyticsEvents";

// The daily check-in (M4): mood required (5 labelled circles), then the
// optional sleep / exercise / stress rows. After saving, a summary row with
// Edit. Offline: the card keeps a pending copy per user in this browser and
// sends it when the browser is back online (checkinSavedOfflineWeb).
type Fields = { mood: number | null; sleepHours: string; sleepQuality: SleepQuality | ""; exercise: string; stress: string };

const fromRow = (row: CheckIn | null): Fields => ({
  mood: row?.mood ?? null,
  sleepHours: row?.sleep_hours != null ? String(row.sleep_hours) : "",
  sleepQuality: row?.sleep_quality ?? "",
  exercise: row?.exercise_minutes != null ? String(row.exercise_minutes) : "",
  stress: row?.stress != null ? String(row.stress) : "",
});

// The same five values (a check-in's content, without its version).
const sameFields = (a: Fields, b: Fields) =>
  a.mood === b.mood && a.sleepHours === b.sleepHours && a.sleepQuality === b.sleepQuality && a.exercise === b.exercise && a.stress === b.stress;

// One pending copy per user per day (UX): saving offline on two days keeps
// both, a later save for the same day replaces only that day's, and every
// pending day syncs on reconnect (decision 72: never a silent drop).
const pendingKey = (uid: string, date: string) => localKey("pending-checkin", uid, date);

// The pending copy names its own day: synced after midnight, it must still
// land on the day it was made, not on the new today.
// tags: the day's tags when they changed with this save (UX, 11 Nov); they
// travel with the copy, so offline and Keep mine lose nothing.
type Pending = { fields: Fields; expected: string; date: string; tags?: string[] };

const isPending = (p: Pending | null): p is Pending =>
  !!p && typeof p.date === "string" && typeof p.expected === "string" && typeof p.fields?.mood === "number";

// Every pending copy of this user, oldest day first. Also reads the
// one-per-user key from before per-day copies (mb:pending-checkin:<uid>).
function readAllPending(uid: string): { key: string; pending: Pending }[] {
  const legacy = localKey("pending-checkin", uid);
  const found: { key: string; pending: Pending }[] = [];
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key || (key !== legacy && !key.startsWith(`${legacy}:`))) continue;
      try {
        const p = JSON.parse(window.localStorage.getItem(key) ?? "null") as Pending | null;
        if (isPending(p)) found.push({ key, pending: p });
      } catch {
        // a corrupt copy is ignored
      }
    }
  } catch {
    // storage unavailable
  }
  return found.sort((a, b) => a.pending.date.localeCompare(b.pending.date));
}

export function removePending(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // storage unavailable
  }
}

// The pending copy for a save whose request failed (the inverse of toFormData).
function pendingFromForm(form: FormData): Pending {
  const text = (name: string) => String(form.get(name) ?? "");
  return {
    fields: {
      mood: Number(text("mood")),
      sleepHours: text("sleep_hours"),
      sleepQuality: text("sleep_quality") as SleepQuality | "",
      exercise: text("exercise_minutes"),
      stress: text("stress"),
    },
    expected: text("expected_updated_at"),
    date: text("local_date"),
    ...(form.has("tags") ? { tags: parseTags(form.get("tags")) ?? [] } : {}),
  };
}

// This user's pending copies as the forms that save them, oldest day first:
// Me → Sign out tries them once before it asks (UX & PM 2026-11-03).
// A check-in saved offline, synced through /api/check-in-sync (saveCheckIn's
// own rules), never the saveCheckIn server action: Next runs server actions
// one at a time, so a sync stalled on the network would hold every other
// action (Me → Sign out's) behind it (Web Tester, #166). This request is
// aborted after `ms`, which the card treats as a dropped connection (the
// copy stays for the next reconnect).
export async function syncCheckIn(form: FormData, ms: number): Promise<CheckInState> {
  const stop = new AbortController();
  const timer = window.setTimeout(() => stop.abort(), ms);
  try {
    const res = await fetch("/api/check-in-sync", { method: "POST", body: form, signal: stop.signal });
    if (!res.ok) throw new Error(`check-in sync answered ${res.status}`);
    return (await res.json()) as CheckInState;
  } finally {
    window.clearTimeout(timer);
  }
}

export function pendingForms(uid: string): { key: string; form: FormData }[] {
  return readAllPending(uid).map(({ key, pending }) => ({ key, form: toFormData(pending.fields, pending.expected, pending.date, key, pending.tags) }));
}

function toFormData(fields: Fields, expectedUpdatedAt: string, date: string, fromPending?: string, tags?: string[]): FormData {
  const form = new FormData();
  form.set("local_date", date);
  form.set("mood", String(fields.mood ?? ""));
  form.set("sleep_hours", fields.sleepHours);
  form.set("sleep_quality", fields.sleepQuality);
  form.set("exercise_minutes", fields.exercise);
  form.set("stress", fields.stress);
  form.set("expected_updated_at", expectedUpdatedAt);
  // Only when the day's tags changed: saveCheckIn then sets them after the check-in.
  if (tags) form.set("tags", JSON.stringify(tags));
  // from_pending tells the action it's a synced copy; pending_key which one
  // to remove once it's answered.
  if (fromPending) {
    form.set("from_pending", "1");
    form.set("pending_key", fromPending);
  }
  return form;
}

// date: the day this card is for (today on Today, the day in the day view).
// autoFocus: focus the first mood when the card opens ("Add a check-in").
// keepDraft: Today's card; its unsaved choices survive leaving Today
// (CheckInDraft, in memory only, #9765 M-01).
// loadFailed: today's check-in couldn't be read, so the empty card comes with
// its error and Try again, until this card holds a real row.
// initialTags: the day's tags where tags are on (null: off); recentTags: the person's, for the picker.
// routine (1.4 F, routine-live): the items that can be ticked on this day and the day's ticks
// (item ids); null: off, or the read failed (no row).
// lateNote (1.4 D, late-note-live): the profile's time zone for the late-night note; null: off.
type Props = {
  initial: CheckIn | null;
  uid: string;
  date: string;
  dateLocaleTag: string;
  autoFocus?: boolean;
  keepDraft?: boolean;
  loadFailed?: boolean;
  initialTags?: string[] | null;
  recentTags?: string[];
  country?: string | null;
  routine?: CardRoutine | null;
  lateNote?: { zone: string | null } | null;
  firstRun?: boolean;
};

// A2, 1.4.5 (first-run-live): "Skip for now" lasts for this browser session only, per user, so
// the next visit offers the first check-in again until one exists (UX, 4 Dec). Session storage
// holds no journal data; unreadable storage just means the first-run card shows.
export const firstRunSkipKey = (uid: string) => localKey("first-run-skipped", uid);
const noSubscribe = () => () => {};
function readFirstRunSkipped(uid: string): boolean {
  try {
    return window.sessionStorage.getItem(firstRunSkipKey(uid)) === "1";
  } catch {
    return false;
  }
}

// An offline copy the server refused ("rejected": e.g. a day that is in the
// future for the account's zone). Never silent (decision 72): one notice per
// day, until dismissed. A copy that meets another device's check-in isn't a
// notice: it opens the check-in conflict dialog (decision 209).
type Notice = { date: string; kind: "rejected" };

// A check-in saved without knowing the day's version that met another one
// (decision 209): both are shown, and nothing is dropped until the person
// chooses. key: the pending copy holding "mine" meanwhile (none if this
// browser can't store one).
type Conflict = { date: string; mine: Fields; mineTags?: string[]; theirs: CheckIn; key: string | null };

// A check-in's values as the conflict dialog and checkInChips show them.
const valuesOf = (f: Fields) => ({
  mood: f.mood ?? 0,
  sleep_hours: f.sleepHours === "" ? null : Number(f.sleepHours),
  sleep_quality: f.sleepQuality === "" ? null : f.sleepQuality,
  exercise_minutes: f.exercise === "" ? null : Number(f.exercise),
  stress: f.stress === "" ? null : Number(f.stress),
});
type Notify = (notice: Notice) => void;

// The sleep stepper's − and +: round icon buttons, ≥ 44 px targets.
const STEP_BUTTON = "shrink-0 inline-flex h-[44px] w-[44px] items-center justify-center rounded-full text-accent hover:bg-pill";
function StepIcon({ plus }: { plus: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d={plus ? "M8 12h8M12 8v8" : "M8 12h8"} />
    </svg>
  );
}

// One side of the conflict dialog: the mood's face and word, then sleep
// (hours and quality, as the summary), movement and stress with their colour
// dots (r1, decision 209). Every value is shown, so two versions that differ
// in any of them never look the same (reviewer).
function ConflictVersion({ label, values, testId }: { label: string; values: Pick<CheckIn, "mood" | "sleep_hours" | "sleep_quality" | "exercise_minutes" | "stress">; testId: string }) {
  const t = useTranslations("today");
  const chips = checkInChips(values, t, useLocale());
  if (values.sleep_quality) {
    const q = values.sleep_quality;
    chips.splice(values.sleep_hours != null ? 1 : 0, 0, { label: t(`sleep${q[0].toUpperCase()}${q.slice(1)}` as "sleepPoor"), hex: null });
  }
  return (
    <div className="min-w-0 rounded-2xl bg-pill p-[12px] [overflow-wrap:anywhere] [font-size:min(1rem,max(10vw,32px))]" data-testid={testId}>
      <p className="leading-[1.429] text-muted [font-size:min(0.875rem,max(8.75vw,28px))]">{label}</p>
      {/* flex-wrap: a mood word too long to sit beside the face goes under it whole, with the card's
          full width, instead of breaking inside the word ("Schlecht" at 320 px, de; #431's journey). */}
      <p className="mt-[8px] flex flex-wrap items-center gap-[8px] font-medium text-text">
        <MoodFace mood={values.mood} className="h-[28px] w-[28px] shrink-0" />
        <span className="min-w-0" data-testid={`${testId}-mood`}>
          {t(`mood${values.mood}` as "mood1")}
        </span>
      </p>
      <ul className="mt-[8px] space-y-[4px] leading-[1.429] text-text [font-size:min(0.875rem,max(8.75vw,28px))]">
        {chips.map(({ label: chip, hex }) => (
          <li key={chip} className="flex items-center gap-[8px]">
            <ValueDot hex={hex} />
            {chip}
          </li>
        ))}
      </ul>
    </div>
  );
}

// Its own component: only this needs the router, and only when the read failed.
function CheckInLoadFailed() {
  const t = useTranslations("today");
  const ta = useTranslations("app");
  const router = useRouter();
  const [retrying, startRetry] = useTransition();
  return (
    <div className="mb-[16px]">
      <p role="alert" data-testid="today-checkin-error" className="font-medium text-accent">
        {t("errGeneric")}
      </p>
      <button
        type="button"
        data-testid="today-checkin-retry"
        // Focusable while it retries, as on JournalUnavailable.
        aria-disabled={retrying}
        onClick={() => !retrying && startRetry(() => router.refresh())}
        className="mt-[8px] inline-flex min-h-[48px] max-w-full items-center rounded-full border border-border px-[24px] font-medium text-accent hover:bg-pill aria-disabled:opacity-60"
      >
        {ta("tryAgain")}
      </button>
      <SlowLoading active={retrying} />
    </div>
  );
}

export function CheckInCard(props: Props) {
  const t = useTranslations("today");
  const [notices, setNotices] = useState<Notice[]>([]);
  // One live region, always mounted, so a save is announced (a region
  // that appears together with its text often isn't; a11y pass).
  const [announcement, setAnnouncement] = useState("");
  const notify = useCallback<Notify>(
    (notice) => setNotices((shown) => (shown.some((n) => n.date === notice.date && n.kind === notice.kind) ? shown : [...shown, notice])),
    [],
  );
  // Dismissing a notice removes the focused button: focus the card instead.
  const wrapper = useRef<HTMLDivElement>(null);
  return (
    <div ref={wrapper} tabIndex={-1} className="space-y-4 outline-none">
      {/* One region, always there, so each notice is announced as it comes. */}
      <div role="status" className="space-y-4 empty:hidden" data-testid="checkin-notices">
      {notices.map((notice) => (
        <div
          key={`${notice.kind}-${notice.date}`}
          data-testid={`checkin-${notice.kind}`}
          className="flex items-start gap-4 rounded-2xl bg-pill p-[16px] text-sm text-text"
        >
          <p className="flex-1">
            {t("offlineCheckinRejected", { date: dateLine(notice.date, props.dateLocaleTag) })}
          </p>
          <button
            type="button"
            data-testid={`checkin-${notice.kind}-dismiss`}
            onClick={() => {
              setNotices((shown) => shown.filter((n) => n !== notice));
              wrapper.current?.focus();
            }}
            className="font-medium text-accent underline underline-offset-4"
          >
            {t("dismiss")}
          </button>
        </div>
      ))}
      </div>
      <p role="status" className="sr-only" data-testid="checkin-announce">
        {announcement}
      </p>
      <Card {...props} notify={notify} announce={setAnnouncement} />
    </div>
  );
}

function Card({ initial, uid, date: cardDate, dateLocaleTag, notify, announce, autoFocus, keepDraft, loadFailed, initialTags = null, recentTags = [], country = null, routine = null, lateNote = null, firstRun = false }: Props & { notify: Notify; announce: (text: string) => void }) {
  // The late-night note (1.4 D): judged at the moment the person saves, from the card only (online
  // or offline; a queued copy syncing later never shows it), once a night per user.
  const [lateShown, setLateShown] = useState(false);
  const lateSaid = useRef(false);
  const savedAt = useRef<Date | null>(null);
  const maybeLateNote = (mood: number | null | undefined) => {
    if (lateNote && savedAt.current && claimLateNote(uid, mood, savedAt.current, lateNote.zone)) setLateShown(true);
    savedAt.current = null;
  };
  const t = useTranslations("today");
  // The day's routine ticks, as the tags: what's saved and what the form holds; sent only when
  // they differ. They never queue offline: the failed line says so instead (UX, 19 Nov).
  const [savedTicks, setSavedTicks] = useState<string[]>(routine?.ticks ?? []);
  const [ticks, setTicks] = useState<string[]>(routine?.ticks ?? []);
  const [routineFailed, setRoutineFailed] = useState(false);
  const routineChanged = routine !== null && !sameTicks(ticks, savedTicks);
  // The day's tags: what's saved, and what the form holds now. Sent only when they differ.
  const tagsOn = initialTags !== null;
  const [savedTags, setSavedTags] = useState<string[]>(initialTags ?? []);
  const [tags, setTags] = useState<string[]>(initialTags ?? []);
  const [tagsFailed, setTagsFailed] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const tagsChanged = tagsOn && JSON.stringify(tags) !== JSON.stringify(savedTags);
  const locale = useLocale();
  const slot = useCheckInDraft<{ fields: Fields; basedOn: string }>();
  const drafts = keepDraft ? slot : null;
  const [draft] = useState(() => drafts?.get(cardDate) ?? null);
  // Waiting for the person's choice, oldest first; the dialog shows the first.
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const addConflict = (c: Conflict) => setConflicts((all) => [...all.filter((x) => x.date !== c.date), c]);
  // The Keep mine save per day, while it's out: an older request for that day
  // still in flight may answer "conflict" after the choice was made, and must
  // not ask again (reviewer).
  const resolving = useRef(new Map<string, FormData>());
  const [row, setRow] = useState<CheckIn | null>(initial);
  const [fields, setFields] = useState<Fields>(draft?.fields ?? fromRow(initial));
  // The lock is the version the person was looking at, not the one this card just read: a draft
  // from an empty card stays insert-only, so a check-in they never saw opens the conflict dialog,
  // and one from an older version gets "stale", which asks the same way. Gone once they've chosen.
  const [draftBase, setDraftBase] = useState<string | null>(draft?.basedOn ?? null);
  const expected = draftBase ?? row?.updated_at ?? "";
  const [editing, setEditing] = useState(initial === null || draft !== null);
  // Unsaved choices go to the draft; anything else (saved, cancelled, a
  // new day's empty card) clears it.
  useEffect(() => {
    drafts?.set(cardDate, editing && !sameFields(fields, fromRow(row)) ? { fields, basedOn: expected } : null);
  }, [drafts, cardDate, editing, fields, row, expected]);
  const [offline, setOffline] = useState(false);
  const [storageFailed, setStorageFailed] = useState(false);
  // A2, 1.4.5: someone who has never checked in (the page says so) meets "How was your day?" with the
  // mood row only, until a check-in exists (saved, or kept offline) or they skip for this session.
  // A copy kept offline on an earlier visit counts as a check-in too, though the server hasn't seen it.
  // The server's snapshots say "not skipped" and "nothing kept", so the first paint matches; either
  // shows once scripts run.
  const skippedEarlier = useSyncExternalStore(noSubscribe, () => readFirstRunSkipped(uid), () => false);
  const keptEarlier = useSyncExternalStore(noSubscribe, () => firstRun && readAllPending(uid).length > 0, () => false);
  const [skippedNow, setSkippedNow] = useState(false);
  const firstRunShown = firstRun && row === null && !offline && !keptEarlier && !skippedEarlier && !skippedNow;
  // Save with no mood on the first-run card: the line under the row (no mood, nothing saved).
  const [pickMood, setPickMood] = useState(false);
  // The card's element, the form or the summary: focus moves inside it. Declared before the first
  // handler that reads it (Save, Skip for now), so the React Compiler still treats it as a ref.
  const root = useRef<HTMLElement | null>(null);
  // The pending copies being sent right now (by key), so none goes twice.
  const flushing = useRef(new Set<string>());
  // Signed out in another tab (UX & PM 2026-11-03, option C; Reviewer #147
  // F1): this card keeps no more copies for that user, so a mood tapped here
  // afterwards (on a shared computer, by the next person) or a save still in
  // flight can't land in the old account's journal later. "Delete it" also
  // removes this user's copies that are still here.
  const signedOut = useRef(false);
  useEffect(
    () =>
      onSignOut(({ uid: who, mode }) => {
        if (who !== uid) return;
        signedOut.current = true;
        // The late-night note's mark is no journal data to keep: it goes at any sign-out.
        try {
          window.localStorage.removeItem(lateNoteKey(uid));
        } catch {
          // storage unavailable
        }
        if (mode === "delete") for (const { key } of readAllPending(uid)) removePending(key);
      }),
    [uid],
  );
  // Every pending copy this card writes goes through here.
  const putPending = (key: string, value: string) => {
    if (!signedOut.current) window.localStorage.setItem(key, value);
  };
  // The live save's wait, kept outside the action (Web Tester, #122 T1a/T1b):
  // while the save's request is open, the action's own result can't commit
  // (React entangles it with Next's open transition; "saved in this browser"
  // came at 46-61 s, not 30). Past SAVE_WAIT_MS this timer keeps the pending
  // copy itself, with urgent updates. keptFor: the form whose copy it kept.
  const waitTimer = useRef<number | undefined>(undefined);
  const keptFor = useRef<FormData | null>(null);
  const [state, action, pending] = useActionState<CheckInState, FormData>(async (prev, form) => {
    let next: CheckInState;
    try {
      // No answer in 30 s counts as a dropped connection: kept as a pending
      // copy, like saving offline (the timeout audit).
      // A synced copy goes through the abortable route, never the server
      // action (#166): a live save is what the person is waiting on.
      next = form.get("from_pending") === "1" ? await syncCheckIn(form, SAVE_WAIT_MS) : await withTimeout(saveCheckIn(prev, form), SAVE_WAIT_MS);
      // The server gave up waiting on Supabase (its own deadline): the same
      // dropped connection, so the same path below (Web Tester, #122 T1a).
      if (next.status === "error" && next.error === "unreachable") throw new TimedOut();
    } catch (e) {
      const day = String(form.get("local_date"));
      if (resolving.current.get(day) === form) resolving.current.delete(day);
      // A redirect (consent, sign-in) is the navigation itself.
      const fromPending = form.get("from_pending") === "1";
      if (fromPending) flushing.current.delete(String(form.get("pending_key")));
      const digest = (e as { digest?: unknown })?.digest;
      if (typeof digest === "string" && digest.startsWith("NEXT_REDIRECT")) {
        // Leaving for sign-in or Consent before this was saved: keep it as a
        // pending copy first, so it syncs once they're back (decision 81).
        if (!fromPending) {
          try {
            const copy = pendingFromForm(form);
            putPending(pendingKey(uid, copy.date), JSON.stringify(copy));
          } catch {
            // storage unavailable: nothing more can be done before leaving
          }
        }
        throw e;
      }
      // The request itself failed (the connection dropped while the browser
      // still says online): not a crash. A synced copy simply stays for the
      // next reconnect; a live save becomes one, exactly like saving offline.
      if (fromPending) return prev;
      try {
        const copy = pendingFromForm(form);
        putPending(pendingKey(uid, copy.date), JSON.stringify(copy));
      } catch {
        return { status: "error", error: "generic" };
      }
      // The copy carries no routine ticks (they never queue): say so.
      if (form.has("routine")) setRoutineFailed(true);
      // Kept in this browser, as saving offline: the person is here, so the late note can show.
      maybeLateNote(pendingFromForm(form).fields.mood);
      setOffline(true);
      setEditing(false);
      return prev;
    }
    // "Changed elsewhere", but the day holds exactly what was sent: our own
    // save, which landed after the browser stopped waiting (30 s). It's saved;
    // no notice, no conflict (UX, after the timeout audit).
    if (next.status === "error" && next.error === "stale" && next.checkIn && sameFields(fromRow(next.checkIn), pendingFromForm(form).fields)) {
      next = { status: "saved", checkIn: next.checkIn };
    }
    // A late answer to a live save the card's own wait already kept: the
    // copy goes once it's answered (as a synced copy's would).
    // An older request's clash for a day whose Keep mine is already out: the
    // choice was made, so it's ignored (the copy, now with the new lock, stays
    // until Keep mine is answered).
    const day = String(form.get("local_date"));
    const keeping = resolving.current.get(day);
    if (keeping === form) resolving.current.delete(day);
    else if (keeping && next.status === "error" && (next.error === "conflict" || next.error === "stale")) {
      if (form.get("from_pending") === "1") flushing.current.delete(String(form.get("pending_key")));
      return prev;
    }
    // A conflict keeps "mine" as a pending copy until the person chooses.
    const answered = next.status === "saved" || (next.status === "error" && next.error !== "generic" && next.error !== "conflict" && next.error !== "stale");
    if (form.get("from_pending") !== "1" && keptFor.current === form) {
      keptFor.current = null;
      if (answered || (next.status === "error" && next.error === "stale")) removePending(pendingKey(uid, pendingFromForm(form).date));
      // Refused or changed elsewhere: back to the form with its error, not
      // "saved in this browser".
      if (next.status === "error" && next.error !== "generic") {
        setOffline(false);
        setEditing(true);
      }
    }
    if (form.get("from_pending") === "1") {
      const key = String(form.get("pending_key"));
      flushing.current.delete(key);
      // The copy is removed only once it's answered, and kept while a retry
      // can still succeed ("generic", e.g. the network dropped again) or
      // while the person hasn't chosen (a conflict). A redirect (consent,
      // sign-in) throws before this line: the copy stays.
      if (answered) removePending(key);
      const date = String(form.get("local_date"));
      // Dropped, but never silently (decision 72).
      if (next.status === "error" && (next.error === "dateInFuture" || next.error === "invalid")) {
        notify({ date, kind: "rejected" });
        return prev;
      }
      // The day has another check-in now (saved elsewhere while this copy
      // waited, or changed since the version it was based on): both
      // versions, and the person chooses (decision 209, never a notice-only
      // drop). With no other version left to show (deleted elsewhere), the
      // copy simply becomes a new check-in on the next sync.
      if (next.status === "error" && (next.error === "conflict" || next.error === "stale")) {
        const mine = pendingFromForm(form);
        if (next.checkIn) addConflict({ date, mine: mine.fields, mineTags: mine.tags, theirs: next.checkIn, key });
        else {
          try {
            putPending(key, JSON.stringify({ ...mine, expected: "" } satisfies Pending));
          } catch {
            // storage unavailable: the copy stays as it was
          }
        }
        return prev;
      }
      // A copy for another day doesn't change this card.
      if (date !== cardDate) return prev;
    } else if (next.status === "error" && (next.error === "conflict" || next.error === "stale") && next.checkIn) {
      // A check-in from this card met one saved elsewhere, first or newer: kept
      // as a pending copy (so nothing is lost before the person chooses), and
      // both versions shown (UX: picks don't vanish behind a message). The form
      // stays as it was, with no error line.
      const mine = pendingFromForm(form);
      const key = pendingKey(uid, mine.date);
      let kept = true;
      try {
        putPending(key, JSON.stringify(mine));
      } catch {
        kept = false;
      }
      addConflict({ date: mine.date, mine: mine.fields, mineTags: mine.tags, theirs: next.checkIn, key: kept ? key : null });
      setOffline(false);
      setEditing(true);
      return prev;
    }
    if (next.status === "saved") {
      countTap("checkin_saved");
      // For what follows on Today (its Plus card hides after one of the two lowest faces).
      window.dispatchEvent(new CustomEvent(CHECKIN_SAVED_EVENT, { detail: { date: next.checkIn.local_date, mood: next.checkIn.mood } }));
      // The tags went with it, or the check-in is saved and they weren't (shown under the field).
      if (next.tags) setSavedTags(next.tags);
      setTagsFailed(next.tagsSaved === false);
      // The same for the routine ticks; a synced offline copy carries none and changes nothing.
      if (form.has("routine")) {
        if (next.routine) {
          setSavedTicks(next.routine);
          setTicks(next.routine);
        }
        setRoutineFailed(next.routineSaved === false);
      }
      // The person's own save (never a queued copy syncing later): the late-night note may show.
      if (form.get("from_pending") !== "1") maybeLateNote(next.checkIn.mood);
      setRow(next.checkIn);
      publishTodayMood(next.checkIn.local_date, next.checkIn.mood);
      setDraftBase(null);
      setFields(fromRow(next.checkIn));
      setEditing(false);
      setOffline(false);
    } else if (next.status === "error" && next.error === "stale") {
      // Only with no row left to show (with one, it's the dialog above): deleted elsewhere. The
      // picks stay, and with no version to lock against, the next Save makes a new check-in.
      setRow(null);
      setDraftBase(null);
    }
    return next;
  }, { status: "idle" });

  // Send every check-in saved while offline once the browser is online
  // again, oldest day first (React runs the queued saves in order).
  useEffect(() => {
    const flush = () => {
      if (!navigator.onLine) return;
      for (const { key, pending: saved } of readAllPending(uid)) {
        if (flushing.current.has(key)) continue;
        flushing.current.add(key);
        startTransition(() => action(toFormData(saved.fields, saved.expected, saved.date, key, saved.tags)));
      }
    };
    flush();
    window.addEventListener("online", flush);
    return () => window.removeEventListener("online", flush);
  }, [action, uid]);

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (fields.mood === null) {
      // First run: Save is always there, so say what's missing and put focus on the row (A2).
      if (firstRunShown) {
        setPickMood(true);
        root.current?.querySelector<HTMLElement>("[role=radio][tabindex='0']")?.focus();
      }
      return;
    }
    setStorageFailed(false);
    // The crisis list reads the tags, as it reads writing (UX): help is offered, the save goes on.
    if (tagsChanged && tagsFlagCrisis(tags, CRISIS_KEYWORDS)) setHelpOpen(true);
    // The moment of the person's save, for the late-night note (judged when it's kept or saved).
    savedAt.current = new Date();
    if (!navigator.onLine) {
      try {
        putPending(pendingKey(uid, cardDate), JSON.stringify({ fields, expected, date: cardDate, ...(tagsChanged ? { tags } : {}) } satisfies Pending));
      } catch {
        // storage unavailable: nothing was kept, so don't say it was saved
        setStorageFailed(true);
        savedAt.current = null;
        return;
      }
      if (routineChanged) setRoutineFailed(true);
      maybeLateNote(fields.mood);
      setOffline(true);
      setEditing(false);
      return;
    }
    const form = toFormData(fields, expected, cardDate, undefined, tagsChanged ? tags : undefined);
    if (routineChanged) form.set("routine", JSON.stringify(ticks));
    window.clearTimeout(waitTimer.current);
    keptFor.current = null;
    waitTimer.current = window.setTimeout(() => {
      try {
        putPending(pendingKey(uid, cardDate), JSON.stringify(pendingFromForm(form)));
      } catch {
        setStorageFailed(true);
        return;
      }
      keptFor.current = form;
      maybeLateNote(fields.mood);
      setOffline(true);
      setEditing(false);
    }, SAVE_WAIT_MS);
    startTransition(() => action(form));
  };
  // The person's choice in the conflict dialog (decision 209).
  const conflict = conflicts[0];
  const resolve = (c: Conflict, keepMine: boolean) => {
    setConflicts((all) => all.filter((x) => x !== c));
    if (keepMine) {
      // Mine over theirs: the lock moves to the version just seen, so a
      // third change meanwhile asks again. Sent as the pending copy (kept
      // first with the new lock), so a dropped request loses nothing.
      if (c.key) {
        try {
          putPending(c.key, JSON.stringify({ fields: c.mine, expected: c.theirs.updated_at, date: c.date, ...(c.mineTags ? { tags: c.mineTags } : {}) } satisfies Pending));
        } catch {
          // storage unavailable: the request below still goes
        }
        flushing.current.add(c.key);
      }
      const form = toFormData(c.mine, c.theirs.updated_at, c.date, c.key ?? undefined, c.mineTags);
      resolving.current.set(c.date, form);
      startTransition(() => action(form));
      return;
    }
    if (c.key) removePending(c.key);
    if (c.date === cardDate) {
      setRow(c.theirs);
      setDraftBase(null);
      setFields(fromRow(c.theirs));
      setEditing(false);
      setOffline(false);
    }
  };
  // Escape: no choice yet, so nothing is dropped; a kept copy asks again on the next sync. Focus
  // goes back to Save: it was off while the save went, so the dialog has nothing to return to.
  // Only if nothing has it: a dialog opened by a background sync returns it to where it was.
  const later = useCallback(() => {
    setConflicts((all) => all.slice(1));
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) document.querySelector<HTMLElement>("[data-testid=checkin-save]")?.focus();
    });
  }, []);
  const conflictDialog = conflict && (
    <Dialog
      title={t("checkInConflictTitle")}
      body={t("checkInConflictBody")}
      onCancel={later}
      testId="checkin-conflict-dialog"
      initialFocus="title"
      details={
        <>
          <p className="leading-[1.429] [font-size:min(0.875rem,max(8.75vw,28px))] font-medium text-text" data-testid="checkin-conflict-date">
            {dateLine(conflict.date, dateLocaleTag)}
          </p>
          {/* Side by side while both fit; the rem minimum stacks them at large text on a narrow
              screen, where a column cut off the mood (Web Tester). */}
          <div className="mt-[12px] grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] gap-[12px]">
            <ConflictVersion label={t("checkInConflictMine")} values={valuesOf(conflict.mine)} testId="checkin-conflict-mine" />
            <ConflictVersion label={t("checkInConflictOther")} values={conflict.theirs} testId="checkin-conflict-other" />
          </div>
        </>
      }
    >
      <button type="button" data-testid="checkin-conflict-use-other" className={dialogButton()} onClick={() => resolve(conflict, false)}>
        {t("checkInConflictUseOther")}
      </button>
      <button type="button" data-testid="checkin-conflict-keep-mine" className={dialogButton(true)} onClick={() => resolve(conflict, true)}>
        {t("checkInConflictKeepMine")}
      </button>
    </Dialog>
  );

  // A save that settled needs no wait; nor does a card that's gone.
  useEffect(() => {
    if (!pending) window.clearTimeout(waitTimer.current);
  }, [pending]);
  useEffect(() => () => window.clearTimeout(waitTimer.current), []);

  const set = (patch: Partial<Fields>) => {
    if (patch.mood != null) setPickMood(false);
    setFields((f) => ({ ...f, ...patch }));
  };
  // "Skip for now" (A2): the usual card, for this browser session; focus stays in the mood row.
  const skipFirstRun = () => {
    try {
      window.sessionStorage.setItem(firstRunSkipKey(uid), "1");
    } catch {
      // storage unavailable: skipped for this page only
    }
    setSkippedNow(true);
    setPickMood(false);
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>("[role=radio][tabindex='0']")?.focus());
  };
  // One step through SLEEP_HOURS (half an hour), stopping at both ends; from
  // empty, either button starts at SLEEP_START (the app).
  const stepSleep = (dir: 1 | -1) =>
    setFields((f) => {
      if (f.sleepHours === "") return { ...f, sleepHours: String(SLEEP_START) };
      const at = SLEEP_HOURS.indexOf(Number(f.sleepHours));
      const next = SLEEP_HOURS[Math.min(SLEEP_HOURS.length - 1, Math.max(0, (at < 0 ? SLEEP_HOURS.indexOf(SLEEP_START) : at) + dir))];
      return { ...f, sleepHours: String(next) };
    });
  const chip = (active: boolean) =>
    `inline-flex min-h-12 max-w-full items-center justify-center gap-[8px] rounded-full border px-[16px] text-center text-sm font-medium [overflow-wrap:anywhere] ${active ? "border-accent bg-pill text-accent" : "border-border text-text hover:bg-pill"}`;
  const errorKey = storageFailed
    ? "errGeneric"
    : state.status === "error"
      ? state.error === "dateInFuture"
        ? "errDateInFuture"
        : state.error === "stale"
          ? "errStaleWrite"
          : "errGeneric"
      : null;

  // Arrow keys in the mood group: move to the previous / next face and
  // choose it (the radio pattern), wrapping around.
  const moveMood = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const at = (MOODS as readonly number[]).indexOf(fields.mood ?? MOODS[0]);
    const next = MOODS[(at + step + MOODS.length) % MOODS.length];
    set({ mood: next });
    e.currentTarget.querySelector<HTMLElement>(`[data-testid=checkin-mood-${next}]`)?.focus();
  };

  // Switching between the form and the summary replaces what had focus
  // (Save, Edit): move it to the new view, and say "Saved" (a11y pass).
  const seen = useRef(false);
  const showsSummary = !editing && fields.mood !== null;
  const moodTitle = useId();
  // A tap before the page's code has run does nothing (#238), so the card says so if that takes a while.
  const untilLoaded = useUntilLoaded();
  // The "c" shortcut (1.1 O): focus the mood (the chosen face, else the
  // first) or, once checked in, the summary's heading.
  useEffect(
    () =>
      onArrival("checkIn", () => {
        const card = root.current;
        (card?.querySelector<HTMLElement>("[role=radio][tabindex='0']") ?? card?.querySelector<HTMLElement>("h2"))?.focus();
      }),
    [],
  );
  // Once it takes input: focus can't land on an inert card, on a page load.
  useEffect(() => {
    if (!untilLoaded.inert && autoFocus && !showsSummary) root.current?.querySelector<HTMLElement>("[role=radio]")?.focus();
    // Only when the card opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [untilLoaded.inert]);
  useEffect(() => {
    if (!seen.current) {
      seen.current = true;
      return;
    }
    if (showsSummary) {
      // The late-night note (1.4 D) is said with it, in the card's own live region, which is there
      // before the save (a region that appears with its text is often not read: the Reviewer, #366).
      // Said once: a later save the same night leaves the line on screen but doesn't say it again.
      const saved = offline ? t("checkinSavedOfflineWeb") : t("checkinSaved");
      const sayLate = lateShown && !lateSaid.current;
      if (sayLate) lateSaid.current = true;
      announce(sayLate ? `${saved} ${t("lateNote")}` : saved);
      root.current?.querySelector<HTMLElement>("h2")?.focus();
    } else {
      announce("");
      const radios = root.current;
      (radios?.querySelector<HTMLElement>("[role=radio][aria-checked=true]") ?? radios?.querySelector<HTMLElement>("[role=radio]"))?.focus();
    }
    // Only on a switch between the two views.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showsSummary]);

  if (showsSummary) {
    // The rest as chips, each stored value with its Sunrise dot (decision
    // 150); sleep quality is words only, and a rest day has no colour.
    const mood = fields.mood as number;
    const chips = [
      fields.sleepHours !== "" ? { label: t("sleepHours", { hours: formatHours(fields.sleepHours, locale) }), hex: valueHex("sleep_hours", fields.sleepHours) } : null,
      fields.sleepQuality ? { label: t(`sleep${fields.sleepQuality[0].toUpperCase()}${fields.sleepQuality.slice(1)}` as "sleepPoor"), hex: null } : null,
      fields.exercise !== ""
        ? {
            label: fields.exercise === "0" ? t("exerciseNone") : fields.exercise === "90" ? t("exercise90") : t("exerciseMinutes", { minutes: Number(fields.exercise) }),
            hex: valueHex("exercise_minutes", fields.exercise),
          }
        : null,
      fields.stress !== "" ? { label: t("stressChip", { level: Number(fields.stress) }), hex: valueHex("stress", fields.stress) } : null,
    ].filter((c): c is { label: string; hex: string | null } => c !== null);
    return (
      <section {...untilLoaded} ref={root} className={JOURNAL_CARD} data-testid="checkin-summary">
        {conflictDialog}
        {/* The mockups (decision 161): the mood's face and its name, Edit on
            the right. The heading still says what it answers, for screen
            readers ("How are you today? Good"). */}
        <div className="flex flex-wrap items-center justify-between gap-[12px]">
          <h2
            tabIndex={-1}
            aria-labelledby={`${moodTitle}-q ${moodTitle}-a`}
            className="flex min-w-0 max-w-full items-center gap-[12px] font-medium leading-[1.556] text-text outline-none [font-size:min(1.125rem,max(9vw,18px))] [overflow-wrap:anywhere]"
            data-testid="checkin-summary-mood"
          >
            <MoodFace mood={mood} className="h-[36px] w-[36px] shrink-0" />
            <span id={`${moodTitle}-q`} className="sr-only">
              {t("checkinTitle")}
            </span>
            <span id={`${moodTitle}-a`} className="min-w-0">{t(`mood${mood}` as "mood1")}</span>
          </h2>
          <button type="button" data-testid="checkin-edit" onClick={() => setEditing(true)} className="min-h-11 max-w-full font-medium text-accent underline underline-offset-4 [overflow-wrap:anywhere]">
            {t("checkinEdit")}
          </button>
        </div>
        {tagsOn && savedTags.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2" data-testid="checkin-summary-tags" aria-label={t("tagsLabel")}>
            {savedTags.map((tag) => (
              <li key={tag} className="inline-flex max-w-full items-center rounded-full border border-border px-[12px] py-1 text-sm text-text [overflow-wrap:anywhere]">
                {tag}
              </li>
            ))}
          </ul>
        )}
        {tagsFailed && (
          <p role="alert" data-testid="checkin-tags-failed" className="mt-2 text-sm font-medium text-accent">
            {t("errGeneric")}
          </p>
        )}
        {routine && <RoutineSummary items={routine.items} ticks={savedTicks} />}
        {routineFailed && <RoutineFailed />}
        {/* 1.4 D: one soft line, with the help button; its tap is never counted (it'd say a low
            mood late at night). */}
        {lateShown && (
          <div data-testid="checkin-late-note" className="mt-3 flex flex-col items-start gap-2">
            <p className="text-sm text-text">{t("lateNote")}</p>
            <GetHelpNow country={country} testId="late-note-get-help" neutral />
          </div>
        )}
        {/* Saved, the card turns into this summary: the help offer opened at Save stays open. */}
        {helpOpen && <SafetyCard country={country} onClose={() => setHelpOpen(false)} />}
        {chips.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2" data-testid="checkin-summary-chips">
            {chips.map(({ label, hex }) => (
              <li key={label} className="inline-flex items-center gap-[8px] rounded-full bg-pill px-[12px] py-1 text-sm text-text">
                <ValueDot hex={hex} />
                {label}
              </li>
            ))}
          </ul>
        )}
        {/* Visual; the announcement is checkin-announce. */}
        <p className="mt-3 text-sm text-muted" data-testid="checkin-status">
          {offline ? t("checkinSavedOfflineWeb") : t("checkinSaved")}
        </p>
      </section>
    );
  }

  return (
    <form {...untilLoaded} ref={(el) => void (root.current = el)} onSubmit={submit} className={JOURNAL_CARD} data-testid="checkin-card">
      {conflictDialog}
      {loadFailed && row === null && <CheckInLoadFailed />}
      {/* One group, named once (a fieldset + a radiogroup were read twice;
          a11y pass): the title labels the radiogroup. */}
      <div>
        {/* The first-run title wraps at word boundaries only (UX, 4 Dec, the Web Tester's F9: fr at 320 px / 300 %
            cut "Commen / t s'est" bare). A balanced heading narrows its lines, and the page's break-word then cut
            a word that fits the card's full width. 8+ letter words still hyphenate at large text (the body's rule). */}
        <h2
          id={moodTitle}
          className={firstRunShown ? "text-lg font-medium text-text [overflow-wrap:normal]" : "text-lg font-medium text-text"}
          data-testid={firstRunShown ? "first-run-title" : undefined}
        >
          {firstRunShown ? t("firstOpenTitle") : t("checkinTitle")}
        </h2>
        {/* The faces (mood-faces.json) with all five labels under them, the
            chosen one in the accent (UX, superseding decision 105's hidden
            labels). Every face stays a ≥ 48 px target; at large text or zoom
            a face grows to its label's longest word and the row wraps, so a
            label never breaks mid-word. */}
        <div className="@container mt-4">
          <div
            className={MOOD_ROW}
            role="radiogroup"
            aria-labelledby={moodTitle}
            aria-required="true"
            aria-invalid={pickMood && firstRunShown ? true : undefined}
            aria-describedby={pickMood && firstRunShown ? `${moodTitle}-pick` : undefined}
            onKeyDown={moveMood}
          >
            {MOODS.map((mood) => (
              <button
                key={mood}
                type="button"
                role="radio"
                aria-checked={fields.mood === mood}
                // One tab stop for the group (the chosen face, else the first);
                // arrows move between faces, as for native radios.
                tabIndex={fields.mood === mood || (fields.mood === null && mood === MOODS[0]) ? 0 : -1}
                data-testid={`checkin-mood-${mood}`}
                onClick={() => set({ mood })}
                className={`${MOOD_FACE} ${fields.mood === mood ? "bg-pill text-accent" : "text-muted hover:bg-pill"}`}
              >
                <MoodFace mood={mood} className="h-9 w-9" selected={fields.mood === mood} />
                <span className={MOOD_LABEL} data-testid={`checkin-mood-label-${mood}`}>
                  {t(`mood${mood}` as "mood1")}
                </span>
              </button>
            ))}
          </div>
        </div>
        {/* A2: Save with no mood on the first-run card. It quotes "Skip for now" as the button says it. */}
        {pickMood && firstRunShown && (
          <p id={`${moodTitle}-pick`} role="alert" data-testid="first-run-pick-mood" className="mt-3 font-medium text-accent [overflow-wrap:anywhere]">
            {t("firstOpenMoodMissing")}
          </p>
        )}
        {/* A2: writing is optional; Write for today, with its own crisis check. */}
        {firstRunShown && (
          <Link href="/app/write" data-testid="first-run-add-words" className="mt-4 inline-flex min-h-[44px] max-w-full items-center font-medium text-accent underline underline-offset-4 [overflow-wrap:anywhere]">
            {t("firstOpenAddWords")}
          </Link>
        )}
      </div>

      {fields.mood !== null && !firstRunShown && (
        <div className="mt-6 space-y-6">
          <fieldset>
            <legend className="text-sm font-medium text-text">
              {t("sleepTitle")} <span className="ml-2 font-normal text-muted">{t("optional")}</span>
            </legend>
            {/* A stepper, as the app (decision 206): − value +, half an hour a
                step, 0 to 14. Empty shows "–"; the first step either way
                starts at 7. There's no way back to empty, the same as the
                app. The value is spoken after each step. */}
            <div className="mt-2 flex items-center gap-1">
              <button
                type="button"
                data-testid="checkin-sleep-hours-minus"
                aria-label={t("sleepLess")}
                title={t("sleepLess")}
                onClick={() => stepSleep(-1)}
                className={STEP_BUTTON}
              >
                <StepIcon plus={false} />
              </button>
              <span data-testid="checkin-sleep-hours" aria-live="polite" className="inline-flex min-w-[80px] items-center justify-center gap-2 text-center text-text [overflow-wrap:anywhere]">
                {/* The chosen value's colour (decision 150): only once one is picked. */}
                {fields.sleepHours !== "" && <ValueDot hex={valueHex("sleep_hours", fields.sleepHours)} testId="checkin-sleep-dot" />}
                {fields.sleepHours === "" ? "–" : t("sleepHours", { hours: formatHours(fields.sleepHours, locale) })}
              </span>
              <button
                type="button"
                data-testid="checkin-sleep-hours-plus"
                aria-label={t("sleepMore")}
                title={t("sleepMore")}
                onClick={() => stepSleep(1)}
                className={STEP_BUTTON}
              >
                <StepIcon plus />
              </button>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {SLEEP_QUALITIES.map((q) => (
                <button
                  key={q}
                  type="button"
                  aria-pressed={fields.sleepQuality === q}
                  data-testid={`checkin-sleep-quality-${q}`}
                  onClick={() => set({ sleepQuality: fields.sleepQuality === q ? "" : q })}
                  className={chip(fields.sleepQuality === q)}
                >
                  {t(`sleep${q[0].toUpperCase()}${q.slice(1)}` as "sleepPoor")}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="text-sm font-medium text-text">
              {t("exerciseTitle")} <span className="ml-2 font-normal text-muted">{t("optional")}</span>
            </legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {EXERCISE_MINUTES.map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={fields.exercise === String(m)}
                  data-testid={`checkin-exercise-${m}`}
                  onClick={() => set({ exercise: fields.exercise === String(m) ? "" : String(m) })}
                  className={chip(fields.exercise === String(m))}
                >
                  {fields.exercise === String(m) && <ValueDot hex={valueHex("exercise_minutes", m)} testId="checkin-exercise-dot" />}
                  {m === 0 ? t("exerciseNone") : m === 90 ? t("exercise90") : t("exerciseMinutes", { minutes: m })}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="text-sm font-medium text-text">
              {t("stressTitle")} <span className="ml-2 font-normal text-muted">{t("optional")}</span>
            </legend>
            <div className="mt-2 flex flex-wrap items-start gap-2">
              {STRESS_LEVELS.map((s) => (
                <div key={s} className="flex flex-col items-center gap-1">
                  <button
                    type="button"
                    aria-pressed={fields.stress === String(s)}
                    // "Stress 1 of 5", not just "1" (the Low/High captions aren't
                    // part of the button; a11y pass).
                    aria-label={t("stressLevelLabel", { n: s })}
                    data-testid={`checkin-stress-${s}`}
                    onClick={() => set({ stress: fields.stress === String(s) ? "" : String(s) })}
                    className={`${chip(fields.stress === String(s))} min-w-12 px-0`}
                  >
                    {fields.stress === String(s) && <ValueDot hex={valueHex("stress", s)} testId="checkin-stress-dot" />}
                    {s}
                  </button>
                  <span className="h-4 text-xs text-muted">{s === 1 ? t("stressLow") : s === 5 ? t("stressHigh") : ""}</span>
                </div>
              ))}
            </div>
          </fieldset>
        </div>
      )}

      {tagsOn && !firstRunShown && (
        <TagsField
          tags={tags}
          recent={recentTags}
          onChange={(next) => {
            setTags(next);
            setTagsFailed(false);
          }}
        />
      )}
      {tagsFailed && (
        <p role="alert" data-testid="checkin-tags-failed" className="mt-2 text-sm font-medium text-accent">
          {t("errGeneric")}
        </p>
      )}
      {routine && !firstRunShown && (
        <RoutineField
          items={routine.items}
          ticks={ticks}
          onChange={(next) => {
            setTicks(next);
            setRoutineFailed(false);
          }}
        />
      )}
      {routineFailed && <RoutineFailed />}
      {/* The profile's country, as the editor's card (the Reviewer, #278); none: the connection's. */}
      {helpOpen && <SafetyCard country={country} onClose={() => setHelpOpen(false)} />}
      {errorKey && (
        <p role="alert" data-testid="checkin-error" className="mt-4 font-medium text-accent">
          {t(errorKey)}
        </p>
      )}
      {/* Off until a mood is picked, except on the first-run card, where it's always there (A2). */}
      <button
        type="submit"
        data-testid="checkin-save"
        disabled={pending || (fields.mood === null && !firstRunShown)}
        className={`mt-6 ${PRIMARY_SAVE}`}
      >
        {t("checkinSave")}
      </button>
      {firstRunShown && (
        <button type="button" data-testid="first-run-skip" onClick={skipFirstRun} className="mt-3 inline-flex min-h-[44px] max-w-full items-center font-medium text-muted underline underline-offset-4 hover:text-text [overflow-wrap:anywhere]">
          {t("firstOpenSkip")}
        </button>
      )}
    </form>
  );
}
