import Link from "next/link";
import { headers } from "next/headers";
import { connection } from "next/server";
import { getTranslations } from "next-intl/server";
import { routing } from "@/i18n/routing";
import { LocalDataWipe } from "@/components/LocalDataWipe";
import { Logo } from "@/components/Logo";
import { fontVariables } from "@/lib/fonts";
import { localePath, PAGE_LOCALE_HEADER } from "@/lib/pageLocale";

// Every 404: unmatched URLs, and hidden gated pages (the proxy rewrites
// those here). Rendered outside [locale], so it can't see the address: the
// proxy passes on the address's language (lib/pageLocale.ts), and the text,
// lang and links follow it (/th/… gets Thai and links to /th, /th/support).
// The <title> is hoisted into <head> by React.
export default async function RootNotFound() {
  // Rendered per request, not prerendered: its scripts need this request's
  // CSP nonce (Next stamps it from the request header; reviewer + tester #69).
  await connection();
  // Only a language this build serves; anything else (no header, a draft language on Production) is English.
  const fromProxy = (await headers()).get(PAGE_LOCALE_HEADER) ?? "";
  const locale = (routing.locales as readonly string[]).includes(fromProxy) ? fromProxy : routing.defaultLocale;
  const href = (path: string) => localePath(locale, path, routing.defaultLocale);
  const t = await getTranslations({ locale, namespace: "notFound" });
  const tc = await getTranslations({ locale, namespace: "common" });
  const tm = await getTranslations({ locale, namespace: "meta" });
  const link = "font-medium text-accent underline underline-offset-4";
  return (
    <html lang={locale} className={fontVariables}>
      <body className="flex min-h-dvh flex-col font-sans">
        <title>{tm("pageTitle", { title: t("title") })}</title>
        {/* As in [locale]/layout, which this page is outside of: what one page load leaves for the next goes here too. */}
        <LocalDataWipe />
        <header className="px-6 pt-6">
          <div className="mx-auto max-w-2xl">
            <Link href={href("/")} aria-label={tc("homeAria")} className="inline-block rounded-md">
              <Logo variant="horizontal" width={140} alt="" />
            </Link>
          </div>
        </header>
        <main id="main" className="flex-1 px-6 py-10">
          <article className="mx-auto max-w-2xl">
            <h1 className="text-balance font-medium leading-[1.2] tracking-tight [font-size:min(1.875rem,max(12vw,32px))] sm:text-4xl sm:leading-[2.5rem]">{t("title")}</h1>
            <div className="mt-6 space-y-5 [font-size:min(1rem,max(10vw,32px))] leading-relaxed text-muted sm:text-[1.0625rem]">
              <p>{t("body")}</p>
              <p className="flex flex-wrap gap-x-6 gap-y-2">
                <Link href={href("/")} className={link}>
                  {t("home")}
                </Link>
                <Link href={href("/support")} className={link}>
                  {tc("support")}
                </Link>
              </p>
            </div>
          </article>
        </main>
      </body>
    </html>
  );
}
