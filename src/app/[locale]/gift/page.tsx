import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { MAIL_BUTTON, MAIL_HEADING, MAIL_TEXT } from "@/components/mailCard";
import { MailPage } from "@/components/MailPage";
import type { Locale } from "@/i18n/routing";
import { PLAY_URL } from "@/lib/stores";
import { GiftView, type GiftStrings } from "./GiftView";

// Not for search engines, no preview picture, no other language's address: the link reaches one person, by e-mail.
export async function generateMetadata({ params }: PageProps<"/[locale]/gift">): Promise<Metadata> {
  const { locale } = await params;
  const meta = await getTranslations({ locale, namespace: "meta" });
  const t = await getTranslations({ locale, namespace: "gift" });
  return { title: meta("pageTitle", { title: t("mailGift") }), robots: { index: false, follow: false }, referrer: "no-referrer" };
}

// The page behind "Open my gift" in the New Year e-mail: /<language>/gift#<token>. Nothing about the person is in this
// HTML; the browser asks for the state itself (GiftView). The headers (no-store, no-referrer, noindex) are in
// next.config, and no visit is counted (lib/analytics).
export default async function GiftPage({ params }: PageProps<"/[locale]/gift">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("gift");
  const common = await getTranslations("common");
  const strings: GiftStrings = {
    gift: t("mailGift"),
    text: t("pgText"),
    get: t("pgBtn"),
    done: t("pgDone"),
    next: t("pgNext"),
    play: t("pgPlay"),
    newYear: t("h1"),
    newGift: t("pgNew"),
    come: t("pgCome"),
    over: t("pgOver"),
    error: t("pgError"),
    contact: common("support"),
  };
  return (
    <MailPage
      noScript={
        <>
          <h1 className={MAIL_HEADING}>{strings.newYear}</h1>
          <p className={`mt-[10px] ${MAIL_TEXT}`}>{strings.come}</p>
          <a href={PLAY_URL} rel="noreferrer" className={`mt-[24px] ${MAIL_BUTTON}`}>
            {strings.play}
          </a>
        </>
      }
    >
      <GiftView strings={strings} playUrl={PLAY_URL} />
    </MailPage>
  );
}
