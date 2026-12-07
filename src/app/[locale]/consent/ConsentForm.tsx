"use client";

import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { primaryButtonClass } from "@/components/AuthField";
import { BackLink } from "@/components/BackLink";
import { OneTickConsent } from "@/components/OneTickConsent";
import { wholeNames } from "@/lib/wholeNames";
import { giveConsent, type ConsentState } from "./actions";

// The one-tick consent (1.4.4 A1, decision 269; OneTickConsent, "continue"): one health box and Continue
// always enabled; without the tick, the error under the box, focus on it, nothing sent (the action checks
// again). Continue itself agrees to the Terms, the Privacy Policy and 18+ (the legal line). No AI box: AI
// consent is asked only in Me → AI, where AI is actually available (UX, 23 Nov, the AI go-live, as the app).
// Below the wide layout (rem-based, so large text counts as narrow), type stops growing at about 200 %
// (decision 231). Nothing is cut off: the page still scrolls, and pinch zoom stays on.
// showBack: new accounts only (Back → Welcome slide 3, the privacy promise).
export function ConsentForm({ showBack, legalInEnglish = false }: { showBack: boolean; legalInEnglish?: boolean }) {
  const t = useTranslations("onboarding");
  const ta = useTranslations("auth");
  const [state, action, pending] = useActionState<ConsentState, FormData>(giveConsent, { status: "idle" });
  const [health, setHealth] = useState(false);
  const [tapMissing, setTapMissing] = useState(false);
  const healthBox = useRef<HTMLInputElement>(null);
  const serverMissing = state.status === "error" && state.error === "required";
  // The server's answer to a missing tick (sent before the page's code ran): focus on the box, as a tap does.
  useEffect(() => {
    if (serverMissing) healthBox.current?.focus();
  }, [serverMissing, state]);

  const checkTick = (e: FormEvent<HTMLFormElement>) => {
    if (health) return;
    e.preventDefault();
    setTapMissing(true);
    healthBox.current?.focus();
  };
  return (
    <form action={action} onSubmit={checkTick} noValidate data-hyphenate className="space-y-[16px] max-sm:[font-size:min(1rem,max(10vw,32px))]">
      <OneTickConsent variant="continue" checked={health} onChange={setHealth} boxRef={healthBox} missing={!health && (tapMissing || serverMissing)} legalInEnglish={legalInEnglish}>
        {/* A server error: said, and Continue stays there to try again (never a dead screen). */}
        {state.status === "error" && state.error === "generic" && (
          <p role="alert" data-testid="consent-error" className="font-medium text-accent">
            {ta("errGeneric")}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-[24px] pt-[8px]">
          <button type="submit" data-testid="consent-continue" data-count="consent_continue" disabled={pending} className={`${primaryButtonClass} max-sm:[font-size:min(1rem,max(10vw,32px))]`}>
            {wholeNames(t("consentContinue"))}
          </button>
          {showBack && <BackLink href="/welcome?slide=3" label={t("back")} testId="consent-back" />}
        </div>
      </OneTickConsent>
    </form>
  );
}
