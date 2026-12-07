import type { Metadata, Viewport } from "next";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { pickMessages, PUBLIC_CLIENT_NAMESPACES } from "@/i18n/clientMessages";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { routing } from "@/i18n/routing";
import { fontVariables } from "@/lib/fonts";
import { SITE_URL } from "@/lib/site";
import { Footer } from "@/components/Footer";
import { LocalDataWipe } from "@/components/LocalDataWipe";
import { CampaignLanding } from "@/components/CampaignLanding";
import { VisitCounts } from "@/components/VisitCounts";
import { THEME_PRE_PAINT } from "@/lib/appearance";
import { PALETTE_PRE_PAINT } from "@/lib/plus/palettes";
import { conditionMet, draftsAllowed } from "@/lib/conditions";
import { NONCE_HEADER } from "@/lib/csp";
import { RequestCountryProvider } from "@/components/RequestCountry";
import { usableCountry } from "@/lib/region/requestCountry";
import { APP_STORE_ID, liveStores } from "@/lib/stores";

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: LayoutProps<"/[locale]">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });
  return {
    metadataBase: new URL(SITE_URL),
    applicationName: t("siteName"),
    appleWebApp: { title: t("siteName") },
    icons: ICONS,
    // iOS Safari's smart app banner, once the App Store listing is live (decision 185).
    ...(liveStores().appStore ? { itunes: { appId: APP_STORE_ID! } } : {}),
  };
}

// /favicon.ico comes from src/app/favicon.ico, which Next links itself.
const ICONS: Metadata["icons"] = {
  icon: [
    { url: "/favicon.svg", type: "image/svg+xml" },
    { url: "/favicon-32.png", type: "image/png", sizes: "32x32" },
  ],
  apple: "/apple-touch-icon.png",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FBF6F1" },
    { media: "(prefers-color-scheme: dark)", color: "#2B2438" },
  ],
  colorScheme: "light dark",
};

export default async function LocaleLayout({ children, params }: LayoutProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "common" });
  // The CSP nonce for this request (proxy.ts): the pre-paint script is inline.
  // Reading it renders every page per request, as a nonce requires.
  const requestHeaders = await headers();
  const nonce = requestHeaders.get(NONCE_HEADER) ?? undefined;
  // For the help card with no profile country (components/RequestCountry.tsx): display only.
  const requestCountry = usableCountry(requestHeaders.get("x-vercel-ip-country"));

  return (
    // data-theme is set by the pre-paint script before React runs, so the
    // server HTML can't know it (suppressHydrationWarning, <html> only).
    <html lang={locale} className={fontVariables} suppressHydrationWarning>
      <head>
        {/* Me → Appearance on this device (decision 133), before first paint. */}
        {/* Plus's palette too, only until the date Plus runs to (lib/plus/palettes). */}
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: `${THEME_PRE_PAINT}${PALETTE_PRE_PAINT}` }} />
      </head>
      <body className="flex min-h-dvh flex-col font-sans">
        {/* The padding only while focused: beside sr-only it overrode sr-only's padding 0, so the hidden link was a
            33 px box that could reach past a 320 px page (#391, de at 200 %). Focused, it looks as before. Its width
            keeps left-4's margin on the right too, at any text size (it touched x=320 at 320 px / 200 %, the Web
            Tester, #450): a longer label wraps instead. */}
        <a
          href="#main"
          className="sr-only rounded-full bg-accent text-on-accent focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:max-w-[calc(100%-2rem)] focus:px-[16px] focus:py-2"
        >
          {t("skipToContent")}
        </a>
        {/* Only the namespaces client components use outside the journal reach
            the browser here (perf fix 3); /app's layout adds the rest. */}
        <RequestCountryProvider country={requestCountry}>
          <NextIntlClientProvider messages={pickMessages(await getMessages(), PUBLIC_CLIENT_NAMESPACES)}>
            <LocalDataWipe />
            <CampaignLanding />
            <div className="flex flex-1 flex-col">
              {children}
              <Footer />
            </div>
          </NextIntlClientProvider>
        </RequestCountryProvider>
        {/* Cookie-free usage counts (decision 79, specs/analytics.md): only
            once the privacy policy says so, in the same deploy
            ("web-analytics"), and only on production. A test build (a
            Preview, CI) has a draft counter for tester rows, off unless the
            tab opts in with ?analytics-draft=1; production never has it. */}
        {conditionMet("web-analytics") && process.env.VERCEL_ENV === "production" ? <VisitCounts /> : draftsAllowed() ? <VisitCounts draft /> : null}
      </body>
    </html>
  );
}
