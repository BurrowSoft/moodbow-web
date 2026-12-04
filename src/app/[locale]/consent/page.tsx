import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { redirect } from "@/i18n/navigation";
import { helpCardMessages } from "@/i18n/clientMessages";
import { PageShell } from "@/components/PageShell";
import { GetHelpNow } from "@/components/SafetyCard";
import { SignedInMark } from "@/components/SignedInMark";
import { pageGate } from "@/lib/conditions";
import { getMe, hasCurrentConsent, hasCurrentConsents } from "@/lib/journal/me";
import { pageMetadata } from "@/lib/metadata";
import { isAuthOutage } from "@/lib/supabase/proxy";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { CONSENT_NOTICE_CLASS } from "@/lib/legalVersions";
import { wholeNames } from "@/lib/wholeNames";
import { offeredLocales } from "@/i18n/routing";
import { savedLanguageRoute } from "@/lib/savedLanguage";
import { languageGateCopy } from "@/lib/savedLanguageGate.server";
import type { SavedLanguageCopy } from "@/lib/savedLanguageCopy";
import { SavedLanguageGate } from "../app/SavedLanguageGate";
import { legalLocale } from "@/lib/legalContent";
import { ConsentForm } from "./ConsentForm";

// Consent (M3): before Create account for new people; for signed-in people
// whose consents aren't current, before anything else. Behind
// web-journal-live.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/[locale]/consent">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "onboarding" });
  return pageMetadata({ locale: locale as Locale, path: "/consent", title: t("consentTitle"), noindex: true });
}

export default async function ConsentPage({ params }: PageProps<"/[locale]/consent">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  if (pageGate("web-journal-live") === "hidden") notFound();

  const supabase = await createSupabaseServerClient();
  const { data, error } = supabase ? await supabase.auth.getUser() : { data: { user: null }, error: null };
  const user = data.user;
  // Auth didn't answer: a signed-in person we can't see right now. The form
  // with the generic error (its Continue answers the same until Auth is
  // back), never the new-account flow's Back to Welcome.
  const outage = !user && isAuthOutage(error);
  // A new account's boxes are on Create account now (1.3 §6).
  if (!user && !outage) redirect({ href: "/sign-up", locale });
  let askAge = false;
  let country: string | null | undefined = null;
  // Their saved language first (row RT4), never a bare link (#401): the gate around the page.
  let move: { target: string; copy: SavedLanguageCopy } | null = null;
  if (supabase && user) {
    const me = await getMe(supabase);
    // Consents already current (the versions this build ships) → nothing to ask.
    if (me && hasCurrentConsents(me)) redirect({ href: "/app", locale });
    const language = savedLanguageRoute(me?.profile?.locale, locale, offeredLocales());
    if (language) move = { target: language, copy: await languageGateCopy(language, locale) };
    askAge = !me || !hasCurrentConsent(me, "age_18");
    country = me?.profile?.country;
  }

  const t = await getTranslations("onboarding");
  const ta = await getTranslations("auth");
  // One tick (1.4.4 A1): the form brings its own notice (OneTickConsent).
  const oneTick = pageGate("one-tick-live") !== "hidden";
  const page = (
    <PageShell title={t("consentTitle")} capTitle>
      {user && <SignedInMark />}
      {outage && (
        <p role="alert" data-testid="consent-outage" className="font-medium text-accent">
          {ta("errGeneric")}
        </p>
      )}
      {/* Help first (UX): it's never behind a consent, new or asked again. The card and its
          words only come to this page, which the root layout doesn't send them to. */}
      <NextIntlClientProvider messages={helpCardMessages(await getMessages())}>
        <div className="[font-size:min(1rem,max(10vw,32px))] [&_a]:min-h-[44px] [&_button]:min-h-[44px]">
          <GetHelpNow country={country} testId="consent-get-help" counted neutral />
        </div>
      </NextIntlClientProvider>
      {/* Who keeps what, above the boxes and never collapsed, so nobody consents with it off screen
          (decisions 224, 226). Small print: CONSENT_NOTICE_CLASS. */}
      {!oneTick && (
        <p data-testid="consent-notice" data-hyphenate className={CONSENT_NOTICE_CLASS}>
          {wholeNames(t("consentNotice"))}
        </p>
      )}
      <ConsentForm askAge={askAge} showBack={!user && !outage} legalInEnglish={legalLocale(locale, "privacy") !== locale || legalLocale(locale, "terms") !== locale} oneTick={oneTick} />
    </PageShell>
  );
  return move ? (
    <SavedLanguageGate target={move.target} here={locale} copy={move.copy} country={country} standalone helpMessages={helpCardMessages(await getMessages())}>
      {page}
    </SavedLanguageGate>
  ) : (
    page
  );
}
