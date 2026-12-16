"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useUntilLoaded } from "@/lib/ui/untilLoaded";
import { wholeNames } from "@/lib/wholeNames";
import { SWITCH_CONTROL, SWITCH_LABEL, SWITCH_ROW } from "@/lib/ui/switchRow";
import { setBoReadsJournal } from "./actions";
import { ClearBo } from "./ClearBo";

// Me → Your conversation with Bo, also where Bo is off: the conversation stays the person's to
// export and clear. Bo has no switch of its own here: Me → AI is the one switch for Bo, reflections
// and reports, as in the app from 2.1. consented: AI is on, with a current consent. Only then is
// the journal switch here, and it never shows without its line.
export function BoMeRow({ hasConversation, readsJournal, consented }: { hasConversation: boolean; readsJournal: boolean; consented: boolean }) {
  const untilLoaded = useUntilLoaded();
  const t = useTranslations("bo");
  const tm = useTranslations("me");
  const [has, setHas] = useState(hasConversation);
  return (
    <section {...untilLoaded} aria-labelledby="me-bo" data-testid="me-bo" className="rounded-3xl border border-border bg-surface p-[24px] max-sm:px-[max(12px,calc(40px-1rem))]">
      {/* Words whole at large text on a phone (Web Tester, #205): 24 px sides at the normal
          size, 12 px from 175 %, and the heading at 2x (decision 231). */}
      <h2 id="me-bo" className="text-lg font-medium text-text max-sm:[font-size:min(1.125rem,max(11.25vw,36px))]">
        {t("meRow")}
      </h2>
      <Link href="/help/bo" data-testid="me-bo-help" className="mt-1 inline-flex min-h-11 items-center text-sm font-medium text-accent underline underline-offset-4">
        {t("helpLink")}
      </Link>
      {consented && <JournalSwitch readsJournal={readsJournal} />}
      {has ? (
        <div className="mt-4 flex flex-wrap items-center gap-[12px]">
          <a href="#me-your-data" data-testid="me-bo-export" className="inline-flex min-h-11 items-center font-medium text-accent underline underline-offset-4">
            {tm("meExport")}
          </a>
          <ClearBo testId="me-bo-clear" onCleared={() => setHas(false)} />
        </div>
      ) : (
        <p data-testid="me-bo-empty" className="mt-4 text-sm text-muted">
          {t("meRowEmpty")}
        </p>
      )}
    </section>
  );
}

// Whether Bo may read the last week's journal. On its own, so it's gone while AI is off in Me → AI
// and starts again from what's saved when AI comes back on, on the same page.
function JournalSwitch({ readsJournal }: { readsJournal: boolean }) {
  const t = useTranslations("bo");
  const [reads, setReads] = useState(readsJournal);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const toggle = async (next: boolean) => {
    // Input is ignored while saving, not disabled: that would drop keyboard focus.
    if (pending) return;
    setPending(true);
    setFailed(false);
    setReads(next);
    const { ok } = await setBoReadsJournal(next).catch(() => ({ ok: false }));
    setPending(false);
    if (ok) return;
    setReads(!next);
    setFailed(true);
  };
  return (
    <>
      <label className={`mt-4 ${SWITCH_ROW} min-h-11 text-text`}>
        <span className={SWITCH_LABEL}>{t("journalSwitch")}</span>
        <input type="checkbox" role="switch" data-testid="me-bo-journal" aria-describedby="me-bo-journal-note" checked={reads} onChange={(e) => void toggle(e.target.checked)} className={`${SWITCH_CONTROL} h-5 w-5 accent-[var(--accent)]`} />
      </label>
      <p id="me-bo-journal-note" data-testid="me-bo-journal-note" className="mt-1 text-sm text-muted">
        {wholeNames(t("journalSwitchNote"))}
      </p>
      {failed && (
        <p role="alert" data-testid="me-bo-failed" className="mt-2 text-sm text-text">
          {t("consentFailed")}
        </p>
      )}
    </>
  );
}
