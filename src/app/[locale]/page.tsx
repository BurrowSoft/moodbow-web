import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { ArcLights, LogoHat, Snowflakes } from "@/components/Christmas";
import { Logo } from "@/components/Logo";
import { MeetBo } from "@/components/MeetBo";
import { MoodbowArc } from "@/components/MoodbowArc";
import { isChristmas } from "@/lib/christmas";
import { conditionMet } from "@/lib/conditions";
import { pageMetadata } from "@/lib/metadata";
import { notifyMailto } from "@/lib/site";
import { APP_STORE_URL, liveStores } from "@/lib/stores";
import { PlayStoreLink } from "@/components/PlayStoreLink";
import { StartLink } from "@/components/StartLink";
import { HERO_SCALE, StoreBadges } from "@/components/StoreBadges";
import { hasSecurityUpdate } from "@/lib/securityUpdate";
import { jsonLdText, softwareApplication } from "@/lib/jsonLd";

export async function generateMetadata({ params }: PageProps<"/[locale]">): Promise<Metadata> {
  const { locale } = await params;
  return pageMetadata({ locale: locale as Locale, path: "/" });
}

// The home page in the store frames' look (UX, launch readiness): the
// moodbow arc, "Your month, as a rainbow", three feature blocks (the frames'
// titles and lines), then Private by design. Before the web journal is live:
// "Coming soon" and Get notified (a mailto: nothing is stored); after it:
// Start your journal and I already have an account. Store badges are text
// only until the real listings exist. Block 2 claims AI replies only once AI
// is live. Icons in the accent: colour means mood (decision 150); the arc is
// the brand motif, as on the store frames.
export default async function HomePage({ params }: PageProps<"/[locale]">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("home");
  const tc = await getTranslations("common");
  const to = await getTranslations("onboarding");
  const live = conditionMet("web-journal-live");
  const stores = liveStores();
  const storeLink = "font-medium text-accent underline underline-offset-4";
  const ai = conditionMet("ai-live");
  // The Christmas look, never beside a security notice.
  const christmas = isChristmas() && !hasSecurityUpdate();
  // Moodbow 2.0's line under the store badges (UX, 14 Dec): only once 2.0 is in both stores and AI is on, since it's
  // about Bo, the AI. Either one off: the page as before.
  const bo2 = conditionMet("app-bo-two") && ai;
  // Moodbow 2.2 adds 12 pets (UX, 21 Dec; Juni 22 Dec): Meet Bo shows all 26 with the body that counts them, once 2.2 is out.
  const twoTwo = conditionMet("app-two-two");
  // Moodbow 2.3: the same line names your pet's Room in place of 2.0's words, once the Room is out (app-pet-room).
  const room = conditionMet("app-pet-room");
  // schema.org SoftwareApplication, once a platform is live (launch SEO).
  // A JSON data block isn't executed, so the CSP doesn't apply to it.
  const tm = await getTranslations("meta");
  const ld = softwareApplication({ web: live, play: stores.play, appStore: stores.appStore }, { name: tm("siteName"), description: tm("descriptionLaunch") });

  const features = [
    { key: "checkIn", title: t("featureCheckInTitle"), body: t("featureCheckInBody"), icon: <FaceIcon /> },
    ai
      ? { key: "write", title: t("featureWriteTitle"), body: t("featureWriteBody"), icon: <PenIcon /> }
      : { key: "write", title: t("featureWriteNoAiTitle"), body: t("featureWriteNoAiBody"), icon: <PenIcon /> },
    { key: "insights", title: t("featureInsightsTitle"), body: t("featureInsightsBody"), icon: <ChartIcon /> },
  ];

  return (
    // Type stops growing at about 200 % on narrow screens (decision 231); the same sizes at normal size.
    <main id="main" className="relative isolate flex flex-1 flex-col items-center px-[16px] [overflow-wrap:anywhere] min-[360px]:px-[24px] sm:px-[32px]">
      {ld && <script type="application/ld+json" data-testid="home-jsonld" dangerouslySetInnerHTML={{ __html: jsonLdText(ld) }} />}
      {christmas && <Snowflakes />}
      <section className="flex w-full max-w-[37.5rem] flex-col items-center pb-12 pt-8 text-center sm:pb-16 sm:pt-12">
        <div className="relative w-[104px] sm:w-[128px]">
          <Logo variant="stacked" width={128} alt={tc("logoAlt")} priority />
          {christmas && <LogoHat />}
        </div>
        {hasSecurityUpdate() && (
          <p className="mt-6 max-w-full rounded-2xl border border-border bg-surface p-[16px] text-center text-text [font-size:min(1rem,max(10vw,32px))] [overflow-wrap:anywhere]" data-testid="home-security">
            {tc("securityNotice")}{" "}
            <Link href="/security" data-testid="home-security-link" data-count="cta_home_security" className={storeLink}>
              {tc("securityNoticeRead")}
            </Link>
          </p>
        )}
        <div className="relative mt-8 w-full max-w-[360px]">
          <MoodbowArc className="block w-full" />
          {christmas && <ArcLights />}
        </div>
        {!live && (
          <p className="mt-6 rounded-full bg-pill px-[14px] py-1.5 [font-size:min(0.8125rem,max(8.125vw,26px))] font-medium tracking-wide text-accent" data-testid="home-coming-soon">
            {t("comingSoon")}
          </p>
        )}
        <h1 className="mt-5 text-balance [overflow-wrap:anywhere] [font-size:min(1.875rem,max(12vw,32px))] font-medium leading-tight tracking-tight sm:text-[2.75rem]">{t("heroTitle")}</h1>
        <p className="mt-4 max-w-[30rem] [font-size:min(1rem,max(10vw,32px))] leading-relaxed text-muted sm:text-[1.125rem]">{t("heroSub")}</p>
        {/* From the App Store launch, the store badges are the hero's main buttons, big and first (Vitor, 12 Dec:
            ads land here, and the download must be the first thing seen). The web journal follows. */}
        {stores.appStore && (
          <div className="mt-8" data-testid="home-stores">
            <StoreBadges stores={stores} locale={locale as Locale} labels={{ play: t("storeBadgePlay"), appStore: t("storeBadgeAppStore") }} testId="home" scale={HERO_SCALE} perDevice />
            {!stores.play && <p className="mt-1 leading-[1.429] [font-size:min(0.875rem,max(8.75vw,28px))] text-muted">{t("storeSoonPlay")}</p>}
            {bo2 && (
              <p className="mt-1 text-balance leading-[1.429] [font-size:min(0.875rem,max(8.75vw,28px))] text-muted" data-testid="home-new-bo2">
                {t(room ? "newRoom" : "newBo2")}
              </p>
            )}
          </div>
        )}
        {live ? (
          <div className="mt-9 flex w-full flex-col items-center gap-4 sm:w-auto">
            <StartLink stores={stores} className="inline-flex min-h-[52px] w-full items-center justify-center rounded-full text-center sm:w-auto sm:min-w-[220px] bg-accent px-[20px] py-3.5 sm:px-[32px] [font-size:min(1rem,max(10vw,32px))] font-medium text-on-accent transition-opacity hover:bg-accent-hover">
              {t("start")}
            </StartLink>
            <Link href="/sign-in" data-testid="home-sign-in" data-count="cta_home_sign_in" className="min-h-11 content-center leading-[1.429] [font-size:min(0.875rem,max(8.75vw,28px))] font-medium text-accent underline underline-offset-4">
              {to("welcomeHaveAccount")}
            </Link>
          </div>
        ) : (
          <>
            <a
              href={notifyMailto(t("notifySubject"))}
              aria-label={t("notifyAria")}
              data-testid="home-notify"
              data-count="cta_home_notify"
              className="mt-9 inline-flex min-h-[52px] w-full items-center justify-center rounded-full text-center sm:w-auto sm:min-w-[200px] bg-accent px-[20px] py-3.5 sm:px-[32px] [font-size:min(1rem,max(10vw,32px))] font-medium text-on-accent transition-opacity hover:bg-accent-hover"
            >
              {t("notify")}
            </a>
            <p className="mt-3 [font-size:min(0.8125rem,max(8.125vw,26px))] text-muted">{t("notifyNote")}</p>
          </>
        )}
        {/* Decision 274: what it costs, at the button, only where you can start (the web journal or a store is live;
            never in the coming-soon state). Never next to a Plus price: this page shows none (page.test guards it).
            Balanced, so no last word sits alone (vi "mãi." at 390 px / 200 %, the #472 row). */}
        {(live || stores.play || stores.appStore) && (
          <p className="mt-4 text-balance [font-size:min(0.8125rem,max(8.125vw,26px))] text-muted" data-testid="home-free">
            {t("freeNoAds")}
          </p>
        )}
        {/* Per store, once its listing is live (decision 185): neutral text
            links, the other store's "coming soon"; neither live, the joint
            line. From the App Store launch (appstore-live), the official
            badges for both stores (UX & PM, 17 Nov; components/StoreBadges). */}
        {!stores.appStore && (
        <div className="mt-6 leading-[1.429] [font-size:min(0.875rem,max(8.75vw,28px))] text-muted" data-testid="home-stores">
          {stores.play ? (
            <>
              <p>
                {t("storeGetApp")}{" "}
                {stores.play && (
                  <PlayStoreLink testId="home-store-play" className={storeLink}>
                    {t("storeGooglePlay")}
                  </PlayStoreLink>
                )}
                {stores.play && stores.appStore && <span aria-hidden="true"> · </span>}
                {stores.appStore && (
                  <a href={APP_STORE_URL!} data-testid="home-store-appstore" data-count="cta_store_appstore" className={storeLink}>
                    {t("storeAppStore")}
                  </a>
                )}
              </p>
              {!(stores.play && stores.appStore) && <p className="mt-1">{t(stores.play ? "storeSoonAppStore" : "storeSoonPlay")}</p>}
            </>
          ) : (
            <p>{t("storeSoon")}</p>
          )}
        </div>
        )}
      </section>

      {/* Meet Bo (UX, 14 Dec): with 2.0's line under the badges, so on the same gates, for the ad traffic that lands here. */}
      {bo2 && stores.appStore && <MeetBo title={t("meetBoTitle")} body={t(twoTwo ? "meetBoBodyTwoTwo" : "meetBoBody")} alt={t("meetBoAlt")} pause={t("meetBoPause")} play={t("meetBoPlay")} hat={christmas} more={twoTwo} />}

      <ul className="grid w-full max-w-4xl grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-3">
        {features.map(({ key, title, body, icon }) => (
          <li key={key} className="rounded-3xl border border-border bg-surface p-[20px] sm:p-[24px]" data-testid={`home-feature-${key}`}>
            <span className="block h-8 w-8 text-accent" aria-hidden="true">
              {icon}
            </span>
            <h2 className="mt-4 [font-size:min(1.125rem,max(11.25vw,36px))] font-medium leading-snug">{title}</h2>
            <p className="mt-2 [font-size:min(0.9375rem,max(9.375vw,30px))] leading-relaxed text-muted">{body}</p>
          </li>
        ))}
      </ul>

      <section className="my-10 flex w-full max-w-4xl flex-col items-center gap-3 rounded-3xl bg-pill px-[20px] py-10 text-center sm:my-14 sm:px-[24px]" aria-labelledby="home-private" data-testid="home-private">
        <span className="block h-8 w-8 text-accent" aria-hidden="true">
          <LockIcon />
        </span>
        <h2 id="home-private" className="leading-[1.333] [font-size:min(1.5rem,max(11vw,35px))] font-medium tracking-tight">
          {t("privateTitle")}
        </h2>
        <p className="max-w-[27.5rem] [font-size:min(0.9375rem,max(9.375vw,30px))] leading-relaxed text-text">{t("privateBody")}</p>
      </section>
    </main>
  );
}

function FaceIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 14.5q3.5 3 7 0" />
      <path d="M9 9.5h.01M15 9.5h.01" />
    </svg>
  );
}

function PenIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

function ChartIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 3v18h18" />
      <path d="m7 15 4-4 3 3 5-6" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}
