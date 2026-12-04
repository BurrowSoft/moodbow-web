import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { redirect } from "@/i18n/navigation";
import { PageShell } from "@/components/PageShell";
import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import { helpCardMessages } from "@/i18n/clientMessages";
import { GetHelpNow } from "@/components/SafetyCard";
import { conditionMet, pageGate } from "@/lib/conditions";
import { pageMetadata } from "@/lib/metadata";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { legalLocale } from "@/lib/legalContent";
import { wholeNames } from "@/lib/wholeNames";
import { SignUpForm } from "./SignUpForm";

// Create account (M3, after Consent). Behind web-journal-live.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/[locale]/sign-up">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "onboarding" });
  return pageMetadata({ locale: locale as Locale, path: "/sign-up", title: t("signupTitle"), noindex: true });
}

export default async function SignUpPage({ params }: PageProps<"/[locale]/sign-up">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  if (pageGate("web-journal-live") === "hidden") notFound();

  const supabase = await createSupabaseServerClient();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (user) redirect({ href: "/app", locale });
  // The consent boxes are on this form now (1.3 §6): separate, unticked, each with its link, and
  // checked again by the action. /consent stays for signed-in accounts that owe a consent.

  const t = await getTranslations("onboarding");
  const ta = await getTranslations("auth");
  return (
    <PageShell title={t("signupTitle")}>
      {/* Someone who started in the app without an email (decision 216):
          the web has no anonymous sessions, so they back up there first. */}
      {pageGate("anon-start-live") !== "hidden" && (
        <p data-testid="auth-started-in-app" data-hyphenate className="text-muted">
          {wholeNames(ta("startedInApp"))}
        </p>
      )}
      {/* Help first, as on Consent (UX, 19 Nov): someone who needs help never has to get past a form.
          Its card and words come only to this page. */}
      <NextIntlClientProvider messages={helpCardMessages(await getMessages())}>
        <div className="[font-size:min(1rem,max(10vw,32px))] [&_a]:min-h-[44px] [&_button]:min-h-[44px]">
          <GetHelpNow country={null} testId="signup-get-help" counted neutral />
        </div>
      </NextIntlClientProvider>
      <SignUpForm
        healthLink={conditionMet("consumer-health-data-approved")}
        legalInEnglish={legalLocale(locale, "privacy") !== locale || legalLocale(locale, "terms") !== locale}
        oneTick={pageGate("one-tick-live") !== "hidden"}
      />
    </PageShell>
  );
}
