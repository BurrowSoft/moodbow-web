"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { primaryButtonClass, textLinkClass } from "@/components/AuthField";
import { ArrowLeft } from "@/components/BackLink";

// The three welcome slides on one URL (M3). Skip on slides 1–2 jumps to
// slide 3 (the privacy promise), whose only button is Get started →
// Consent. The slide is mirrored into ?slide= with replace (no history
// entry per slide, no refetch), so Back from Consent returns to slide 3.
// welcome3BodyNoAi while AI is off (text = enforcement).
const SLIDES = [
  { title: "welcome1Title", body: "welcome1Body" },
  { title: "welcome2Title", body: "welcome2Body" },
  { title: "welcome3Title", body: "welcome3BodyNoAi" },
] as const;

// ?slide=1..3; anything else is slide 1.
export function slideFromQuery(value: string | null): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 3 ? n - 1 : 0;
}

// A2, 1.4.5 (first-run-live): Welcome is one screen, the first slide's words with Get started →
// Create account and I already have an account. No Next, Skip, Back or dots, and ?slide= is ignored,
// so an old link to any slide shows this screen. The block keeps slide 1's test id (the same words).
export function WelcomeOne() {
  const t = useTranslations("onboarding");
  return (
    <div className="flex flex-col items-center text-center">
      <div className="min-h-48" data-testid="welcome-slide-1">
        <h1 id="welcome-title" tabIndex={-1} className="outline-none text-balance [font-size:min(1.75rem,max(11.2vw,36px))] font-medium leading-tight tracking-tight sm:text-4xl">{t("welcome1Title")}</h1>
        <p className="mt-4 [font-size:min(1rem,max(10vw,32px))] leading-relaxed text-muted sm:text-[1.0625rem]">{t("welcome1Body")}</p>
      </div>
      <div className="mt-10 flex w-full flex-col items-center gap-4">
        <Link href="/sign-up" data-testid="welcome-start" data-count="welcome_start" className={`${primaryButtonClass} max-sm:[font-size:min(1rem,max(10vw,32px))]`}>
          {t("welcomeStart")}
        </Link>
        <Link href="/sign-in" data-testid="welcome-have-account" data-count="welcome_have_account" className={`${textLinkClass} mt-1 inline-flex min-h-11 items-center text-sm max-sm:[font-size:min(0.875rem,max(8.75vw,28px))]`}>
          {t("welcomeHaveAccount")}
        </Link>
      </div>
    </div>
  );
}

export function WelcomeSlides() {
  const t = useTranslations("onboarding");
  // Read on mount from the live URL: after browser Back from Consent, Next
  // restores this page from its cache, where only the URL still says 3.
  const params = useSearchParams();
  const [slide, setSlide] = useState(() => slideFromQuery(params.get("slide")));
  const last = slide === SLIDES.length - 1;

  // The slide's heading takes focus after Next / Skip / Back: the link
  // that had it may be gone, and the new slide is read from its title.
  const go = (next: number) => {
    setSlide(next);
    window.setTimeout(() => document.getElementById("welcome-title")?.focus(), 0);
    // No server round trip: Next keeps its router in sync with replaceState.
    window.history.replaceState(window.history.state, "", `?slide=${next + 1}`);
  };
  // Next / Skip / Back are real links to ?slide=N, so they work before JS
  // loads too (decision 73: the server renders that slide). Once running,
  // the click stays on the page instead.
  const slideLink = (next: number) => ({
    href: `?slide=${next + 1}`,
    onClick: (e: React.MouseEvent<HTMLAnchorElement>) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      go(next);
    },
  });

  return (
    <div className="flex flex-col items-center text-center">
      <div className="min-h-48" data-testid={`welcome-slide-${slide + 1}`}>
        <h1 id="welcome-title" tabIndex={-1} className="outline-none text-balance [font-size:min(1.75rem,max(11.2vw,36px))] font-medium leading-tight tracking-tight sm:text-4xl">{t(SLIDES[slide].title)}</h1>
        {/* The dots below are decoration; this says where you are. */}
        <p className="sr-only">{t("welcomeStep", { n: slide + 1, total: SLIDES.length })}</p>
        <p className="mt-4 [font-size:min(1rem,max(10vw,32px))] leading-relaxed text-muted sm:text-[1.0625rem]">{t(SLIDES[slide].body)}</p>
      </div>
      <div className="mt-6 flex gap-2" aria-hidden="true">
        {SLIDES.map((s, i) => (
          <span key={s.title} className={`h-2 w-2 rounded-full ${i === slide ? "bg-accent" : "bg-border"}`} />
        ))}
      </div>
      <div className="mt-10 flex w-full flex-col items-center gap-4">
        {last ? (
          <Link href="/sign-up" data-testid="welcome-start" data-count="welcome_start" className={`${primaryButtonClass} max-sm:[font-size:min(1rem,max(10vw,32px))]`}>
            {t("welcomeStart")}
          </Link>
        ) : (
          <>
            <a data-testid="welcome-next" data-count="welcome_next" {...slideLink(slide + 1)} className={`${primaryButtonClass} max-sm:[font-size:min(1rem,max(10vw,32px))]`}>
              {t("welcomeNext")}
            </a>
            <a data-testid="welcome-skip" data-count="welcome_skip" {...slideLink(SLIDES.length - 1)} className={`${textLinkClass} max-sm:[font-size:min(1rem,max(10vw,32px))]`}>
              {t("welcomeSkip")}
            </a>
          </>
        )}
        {slide > 0 && (
          <a
            data-testid="welcome-back"
            {...slideLink(slide - 1)}
            className="inline-flex min-h-12 items-center gap-2 text-sm font-medium text-muted hover:text-text max-sm:[font-size:min(0.875rem,max(8.75vw,28px))]"
          >
            <ArrowLeft />
            {t("back")}
          </a>
        )}
        {/* A 44 px tall tap area (Web Tester batch E). mt-1 plus the 12 px above a 20 px line keeps the text where mt-4 had it. */}
        <Link href="/sign-in" data-testid="welcome-have-account" data-count="welcome_have_account" className={`${textLinkClass} mt-1 inline-flex min-h-11 items-center text-sm max-sm:[font-size:min(0.875rem,max(8.75vw,28px))]`}>
          {t("welcomeHaveAccount")}
        </Link>
      </div>
    </div>
  );
}
