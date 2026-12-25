"use client";

import { JOURNAL_HEADING } from "@/lib/ui/journalLayout";
import { startTransition, useActionState, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useLocale, useTranslations } from "next-intl";
import { BackLink } from "@/components/BackLink";
import { GetHelpNow } from "@/components/SafetyCard";
import { Dialog, dialogButton } from "@/components/Dialog";
import { useRouter } from "@/i18n/navigation";
import type { CheckIn } from "@/lib/journal/checkIn";
import { MoodFace } from "@/components/MoodFace";
import { ValueDot } from "@/components/ValueDot";
import type { Entry } from "@/lib/journal/entry";
import type { Origin } from "@/lib/journal/origin";
import type { PlanState } from "@/lib/journal/aiPlan";
import type { Reflection } from "@/lib/journal/reflect";
import { dateLine } from "@/lib/journal/today";
import { checkInChips } from "../../checkInChips";
import { deleteEntry, saveEntry, type DeleteState } from "../actions";
import { deletedRedirect, EntryEditor, hasDraft, type EditorStart } from "../EntryEditor";
import { useAnnounce, useFocusTitleAfterLeaving } from "../../Announcer";
import { ReflectPanel } from "../ReflectPanel";
import type { EntryPicture } from "@/lib/journal/pictures";
import { EntryPictures } from "./EntryPictures";
import { deletePicture } from "./pictureActions";
import type { RecallMonth } from "@/lib/journal/momentRecall";
import { RecallChips } from "./RecallChips";
import { countTap } from "@/lib/analyticsEvents";
import { keepHelpCard } from "@/lib/safety/helpCardShown";

// The entry view (decision 151, the same layout as the app): a top bar with
// Back, the ★ moment toggle, ✎ Edit entry and ⋯ (Delete only; board 20); the date; that day's
// check-in strip; the entry as plain, selectable text; the reflection (or
// Reflect) with "Write your answer"; and "Add to this entry…". A pointer
// click on the text opens the editor with the caret there, unless the click
// ended a text selection (copying). The text isn't a button: a button's
// contents are presentational, so screen readers would skip the entry (UX
// agreed); keyboards edit through ✎ Edit entry (one Tab after ★) or "Add to this entry…".
// Save and Cancel come back here; Back goes where the entry was opened from.
type Props = {
  entry: Entry;
  checkIn: CheckIn | null;
  from: Origin;
  backLabel: string;
  dateLocaleTag: string;
  uid: string;
  today: string;
  country?: string | null;
  // null: no Reflect (AI off, not consented, or its reflection unreadable).
  // plan: AI plans' counts (get_my_ai_plan) while the plans are on, else null; plusOn: the Plus table exists.
  reflect: { initial: Reflection | null; balance: number; plan?: PlanState | null; plusOn?: boolean } | null;
  // Pictures (035), only where pictures-live is on: this entry's own, and whether adding is open
  // (true: Plus; false: no Plus, a lock to the Plus screen; null: Plus off or unreadable, no add).
  pictures?: { list: EntryPicture[]; plus: boolean | null };
  // Memories (034): this moment's "Bring this back" months; undefined while moment-recall-live is off.
  recall?: RecallMonth[];
};

type Mode = { kind: "view" } | { kind: "edit"; start: EditorStart };

const noSubscribe = () => () => {};
const isRedirect = (e: unknown) => typeof (e as { digest?: unknown })?.digest === "string" && (e as { digest: string }).digest.startsWith("NEXT_REDIRECT");

// An unsaved draft of this entry lives in this browser only: then the
// editor opens straight away (once in the browser), so it isn't hidden.
export function EntryScreen(props: Props) {
  const inBrowser = useSyncExternalStore(noSubscribe, () => true, () => false);
  const draft = inBrowser && hasDraft(props.uid, props.entry.id);
  return <Screen key={draft ? "draft" : "view"} {...props} startEditing={draft} />;
}

type CaretDocument = {
  caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  caretRangeFromPoint?: (x: number, y: number) => Range | null;
};

// Where in the entry's text a click landed, as an index into the body (the
// text is rendered as-is, so the two match); the end when the browser can't say.
function caretOffset(el: HTMLElement, x: number, y: number): number | "end" {
  const doc = document as unknown as CaretDocument;
  const position = doc.caretPositionFromPoint?.(x, y);
  const range = position ? null : doc.caretRangeFromPoint?.(x, y);
  const node = position ? position.offsetNode : range?.startContainer;
  const offset = position ? position.offset : range?.startOffset;
  if (!node || offset === undefined || node.nodeType !== Node.TEXT_NODE || !el.contains(node)) return "end";
  let at = offset;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n && n !== node; n = walker.nextNode()) at += n.textContent?.length ?? 0;
  return at;
}

function Screen({ entry: initial, checkIn, from, backLabel, dateLocaleTag, uid, today, country, reflect, pictures: picturesIn, recall, startEditing }: Props & { startEditing: boolean }) {
  const t = useTranslations("entry");
  const tt = useTranslations("today");
  const locale = useLocale();
  const ta = useTranslations("app");
  const router = useRouter();
  const announce = useAnnounce();
  const focusTitleAfterLeaving = useFocusTitleAfterLeaving();
  const [entry, setEntry] = useState(initial);
  const [mode, setMode] = useState<Mode>(startEditing ? { kind: "edit", start: { at: "end" } } : { kind: "view" });
  // Each opening of the editor starts fresh (a new caret, a new question).
  const [opened, setOpened] = useState(0);
  const [menu, setMenu] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [momentFailed, setMomentFailed] = useState(false);
  const [pictures, setPictures] = useState<EntryPicture[]>(picturesIn?.list ?? []);
  // Unstarring a moment with pictures asks first (spec): keep them on the entry, or delete them.
  const [askPictures, setAskPictures] = useState(false);
  const [deletingPictures, setDeletingPictures] = useState(false);
  const savingMoment = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const returning = useRef(false);

  const edit = (start: EditorStart) => {
    setMenu(false);
    setOpened((n) => n + 1);
    setMode({ kind: "edit", start });
  };

  // Back from the editor: its newest saved version (the date may have
  // moved: refresh that day's check-in), and focus on the date heading.
  const onLeave = useCallback(
    (saved: Entry | null) => {
      if (saved) {
        setEntry(saved);
        router.refresh();
      }
      returning.current = true;
      setMode({ kind: "view" });
    },
    [router],
  );
  useEffect(() => {
    if (mode.kind === "view" && returning.current) {
      returning.current = false;
      heading.current?.focus();
    }
  }, [mode]);

  // ★: saved straight away; a failed save puts it back and offers Try
  // again (decision 111). Another device's newer version wins the view.
  // The "Bring this back in" card shows on every moment, under the text (board 20; UX, 14 Nov:
  // no ⋯ item for it, no 6 s slide-in).
  const [recallMonths, setRecallMonths] = useState<RecallMonth[]>(recall ?? []);
  const toggleMoment = async () => {
    if (savingMoment.current) return;
    if (entry.is_moment && pictures.length > 0) return setAskPictures(true);
    await saveMoment();
  };
  const unstarDeleting = async () => {
    setDeletingPictures(true);
    let left = pictures;
    for (const p of pictures) {
      // The session ended: the page goes to sign-in, and an open help card goes on there (the star and Delete, below, too).
      const result = await deletePicture(p.id).catch(keepHelpCard);
      if (result?.status === "ok") left = left.filter((x) => x.id !== p.id);
    }
    setPictures(left);
    setDeletingPictures(false);
    setAskPictures(false);
    // Every picture gone: unstarred. One that wouldn't go: still a moment, and it says so.
    if (left.length === 0) await saveMoment();
    else setMomentFailed(true);
  };
  const saveMoment = async () => {
    if (savingMoment.current) return;
    savingMoment.current = true;
    setMomentFailed(false);
    const before = entry;
    setEntry({ ...before, is_moment: !before.is_moment });
    const form = new FormData();
    form.set("id", before.id);
    form.set("entry_date", before.entry_date);
    form.set("body", before.body);
    form.set("is_moment", String(!before.is_moment));
    form.set("expected_updated_at", before.updated_at);
    try {
      const result = await saveEntry({ status: "idle" }, form);
      if (result.status === "saved") {
        if (result.entry.is_moment) countTap("moment_saved");
        setEntry(result.entry);
      }
      else {
        setEntry(result.status === "error" && result.error === "stale" && result.latest ? result.latest : before);
        setMomentFailed(true);
      }
    } catch (e) {
      keepHelpCard(e);
      if (isRedirect(e)) throw e;
      setEntry(before);
      setMomentFailed(true);
    } finally {
      savingMoment.current = false;
    }
  };

  const [deleteState, deleteAction, deleting] = useActionState<DeleteState, FormData>(async (prev, form) => {
    try {
      return await deleteEntry(prev, form);
    } catch (e) {
      if (deletedRedirect(e)) {
        announce?.(t("entryDeletedAnnounce"));
        focusTitleAfterLeaving?.();
      }
      keepHelpCard(e);
      if (isRedirect(e)) throw e;
      // offline or the request failed: nothing was deleted
      return { status: "error" };
    }
  }, { status: "idle" });
  const closeDelete = useCallback(() => setConfirmDelete(false), []);

  const openAt = (e: React.MouseEvent<HTMLDivElement>) => {
    // The click ended a text selection: copying, not editing.
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed) return;
    edit({ at: caretOffset(e.currentTarget, e.clientX, e.clientY) });
  };

  const chips = checkIn ? checkInChips(checkIn, tt, locale) : [];
  return (
    <>
      {/* Wraps at large text: ★ ✎ ⋯ stay together at the right and drop under Back (or onto two
          lines) rather than off a 320 px screen at 300 % (journey 1153; the Reviewer, #325). */}
      <div className="flex flex-wrap items-center gap-1">
        {/* While editing, the editor's top row holds Back (with Save). */}
        {mode.kind === "view" && <BackLink href={from} label={backLabel} testId="nav-back" />}
        {/* Help everywhere (audit batch H): beside Back. While editing, the editor's own shows. */}
        {mode.kind === "view" && <GetHelpNow country={country} testId="entry-help" counted neutral icon />}
        {mode.kind === "view" && (
          <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1" data-testid="entry-actions">
            <button
              type="button"
              data-testid="entry-moment-toggle"
              aria-pressed={entry.is_moment}
              aria-label={t("entryMoment")}
              onClick={() => void toggleMoment()}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-accent hover:bg-pill"
            >
              <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" className={entry.is_moment ? "fill-accent" : "fill-none"} stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
                <path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z" />
              </svg>
            </button>
            {/* ✎ Edit entry, one tap (and one Tab) to the editor, caret at the end (board 20, as the app). */}
            <button
              type="button"
              data-testid="entry-view-edit"
              aria-label={t("entryEditTitle")}
              onClick={() => edit({ at: "end" })}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-accent hover:bg-pill"
            >
              <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17z" />
                <path d="M14 8l2 2" />
              </svg>
            </button>
            <div
              className="relative shrink-0"
              onKeyDown={(e) => {
                if (e.key === "Escape" && menu) {
                  setMenu(false);
                  more.current?.focus();
                }
              }}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setMenu(false);
              }}
            >
              <button
                ref={more}
                type="button"
                data-testid="entry-more"
                aria-label={t("entryMoreActions")}
                aria-expanded={menu}
                aria-controls="entry-menu"
                onClick={() => setMenu((open) => !open)}
                className="inline-flex h-11 w-11 items-center justify-center rounded-full text-accent hover:bg-pill"
              >
                <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true">
                  <circle cx="5" cy="12" r="1.8" />
                  <circle cx="12" cy="12" r="1.8" />
                  <circle cx="19" cy="12" r="1.8" />
                </svg>
              </button>
              <ul id="entry-menu" hidden={!menu} className="absolute right-0 top-12 z-10 min-w-44 rounded-2xl border border-border bg-surface p-[4px] shadow-lg">
                <li>
                  <button
                    type="button"
                    data-testid="entry-menu-delete"
                    onClick={() => {
                      setMenu(false);
                      // The dialog gives focus back to what had it when it
                      // opened: ⋯, not this item, which the closed menu hides
                      // (Esc / Cancel left it on BODY; a11y pass, 1.0).
                      more.current?.focus();
                      setConfirmDelete(true);
                    }}
                    className="flex min-h-11 w-full items-center rounded-xl px-4 text-left text-text hover:bg-pill"
                  >
                    {t("entryDelete")}
                  </button>
                </li>
              </ul>
            </div>
          </div>
        )}
      </div>
      {/* The editor has its own heading, Edit entry (a11y pass 5). */}
      {mode.kind === "edit" && <EntryEditor key={opened} initial={entry} newId={entry.id} uid={uid} today={today} country={country} backTo={from} start={mode.start} onLeave={onLeave} back={<BackLink href={from} label={backLabel} testId="nav-back" />} />}
      {/* Hidden, not unmounted, while editing: a reflection made on this
          visit is still here after (ReflectPanel keeps it). */}
      <article hidden={mode.kind === "edit"} className="mt-6 space-y-6" data-testid="entry-view">
      {momentFailed && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" data-testid="entry-moment-error" className="font-medium text-accent">
            {tt("errGeneric")}
          </p>
          <button type="button" data-testid="entry-moment-retry" onClick={() => void toggleMoment()} className="font-medium text-accent underline underline-offset-4">
            {ta("tryAgain")}
          </button>
        </div>
      )}
      {deleteState.status === "error" && !deleting && (
        <p role="alert" data-testid="entry-delete-error" className="font-medium text-accent">
          {tt("errGeneric")}
        </p>
      )}

      <h1 ref={heading} tabIndex={-1} data-testid="entry-date" className={`${JOURNAL_HEADING} focus:outline-none`}>
        {dateLine(entry.entry_date, dateLocaleTag)}
      </h1>

      {checkIn && checkIn.local_date === entry.entry_date && (
        <div data-testid="entry-checkin" className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="flex items-center gap-2 text-sm font-medium text-text">
            <MoodFace mood={checkIn.mood} className="h-7 w-7" />
            {tt(`mood${checkIn.mood}` as "mood1")}
          </span>
          {chips.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {chips.map(({ label, hex }) => (
                <li key={label} className="inline-flex items-center gap-[6px] rounded-full bg-pill px-[12px] py-0.5 text-xs text-text">
                  <ValueDot hex={hex} />
                  {label}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div
        data-testid="entry-body"
        onClick={openAt}
        className="-mx-[12px] cursor-text whitespace-pre-wrap rounded-2xl px-[12px] py-2 text-lg leading-relaxed text-text [overflow-wrap:anywhere] hover:bg-pill"
      >
        {entry.body}
      </div>

      {/* Pictures (035; board 20): under the text. Adding only on a moment, with Plus. */}
      {picturesIn && (
        <EntryPictures
          entryId={entry.id}
          pictures={pictures}
          onChange={setPictures}
          add={!entry.is_moment || picturesIn.plus === null ? "none" : picturesIn.plus ? "open" : "locked"}
        />
      )}
      {/* Board 20: "Bring this back in" as a card under the entry's text (and its photos, when
          pictures come), not above the date. */}
      {mode.kind === "view" && recall && entry.is_moment && <RecallChips id={entry.id} value={recallMonths} onChange={setRecallMonths} />}
      {askPictures && (
        <Dialog title={t("momentPicturesTitle")} body={t("momentPicturesBody")} onCancel={() => setAskPictures(false)} testId="entry-moment-pictures">
          <button type="button" data-testid="unstar-keep-pictures" disabled={deletingPictures} className={dialogButton()} onClick={() => {
            setAskPictures(false);
            void saveMoment();
          }}>
            {t("momentPicturesKeep")}
          </button>
          <button type="button" data-testid="unstar-delete-pictures" disabled={deletingPictures} className={dialogButton(true)} onClick={() => void unstarDeleting()}>
            {t("momentPicturesDelete")}
          </button>
        </Dialog>
      )}

      {reflect && (
        <ReflectPanel entryId={entry.id} initial={reflect.initial} balance={reflect.balance} plan={reflect.plan ?? null} plusOn={reflect.plusOn ?? false} country={country} onAnswer={(question) => edit({ at: "end", question })} />
      )}

      <button
        type="button"
        data-testid="entry-add-more"
        onClick={() => edit({ at: "end" })}
        className="flex min-h-12 w-full items-center rounded-2xl border border-dashed border-border px-[16px] text-left text-muted hover:bg-pill"
      >
        {t("entryAddMore")}
      </button>

      {confirmDelete && (
        <Dialog title={t("entryDeleteTitle")} body={t("entryDeleteBody")} onCancel={closeDelete} testId="entry-delete-dialog">
          <button type="button" data-testid="entry-delete-cancel" className={dialogButton()} onClick={closeDelete}>
            {t("cancel")}
          </button>
          <button
            type="button"
            data-testid="entry-delete-confirm"
            className={dialogButton(true)}
            onClick={() => {
              setConfirmDelete(false);
              const form = new FormData();
              form.set("id", entry.id);
              form.set("from", from);
              startTransition(() => deleteAction(form));
            }}
          >
            {t("entryDelete")}
          </button>
        </Dialog>
      )}
      </article>
    </>
  );
}
