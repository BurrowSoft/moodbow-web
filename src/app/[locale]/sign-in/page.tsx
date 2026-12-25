import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { redirect } from "@/i18n/navigation";
import { PageShell } from "@/components/PageShell";
import { SignedOutHelp } from "@/components/SignedOutHelp";
import { pageGate } from "@/lib/conditions";
import { pageMetadata } from "@/lib/metadata";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SignInForm } from "./SignInForm";
import { NoSessionTracesClear } from "@/components/NoSessionTracesClear";

// Behind web-journal-live (the proxy 404s it on Production until then).
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/[locale]/sign-in">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "auth" });
  return pageMetadata({ locale: locale as Locale, path: "/sign-in", title: t("signinSubmit"), noindex: true });
}

export default async function SignInPage({ params, searchParams }: PageProps<"/[locale]/sign-in">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  if (pageGate("web-journal-live") === "hidden") notFound();

  // Already signed in → straight to the journal.
  const supabase = await createSupabaseServerClient();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (user) redirect({ href: "/app", locale });

  const t = await getTranslations("auth");
  const tm = await getTranslations("me");
  // Set by the proxy when Supabase ended the session (the stale cookies are
  // already cleared): the account is gone (decision 68), or the session was
  // revoked while the account still exists (decision 70). "deleted": the
  // user just deleted their account here (Me → Delete account).
  const reason = (await searchParams).signed_out;
  const notice =
    reason === "deleted" ? tm("deleteDone") : reason === "account" ? t("accountGoneNotice") : reason === "session" ? t("sessionEndedNotice") : null;
  return (
    <PageShell title={t("signinTitle")}>
      {notice && (
        <p role="status" data-testid="signed-out-notice" className="rounded-2xl border border-border bg-surface px-5 py-4 font-medium text-text">
          {notice}
        </p>
      )}
      {/* Someone who started in the app without an email (decision 216):
          the web has no anonymous sessions, so they back up there first. */}
      {pageGate("anon-start-live") !== "hidden" && (
        <p data-testid="auth-started-in-app" className="text-muted">
          {t("startedInApp")}
        </p>
      )}
      <SignInForm />
      {/* A help card that was open when the session ended opens again here, over this page, until they close it. */}
      <SignedOutHelp testId="sign-in-get-help" reopen />
      {/* A session the server ended (or any visit with nobody signed in): the traces go. */}
      <NoSessionTracesClear />
    </PageShell>
  );
}
