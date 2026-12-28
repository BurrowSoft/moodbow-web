import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { MAIL_HEADING, MAIL_TEXT } from "@/components/mailCard";
import { MailPage } from "@/components/MailPage";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { NewsOffView } from "./NewsOffView";

export async function generateMetadata({ params }: PageProps<"/[locale]/news">): Promise<Metadata> {
  const { locale } = await params;
  const meta = await getTranslations({ locale, namespace: "meta" });
  const t = await getTranslations({ locale, namespace: "newsOff" });
  return { title: meta("pageTitle", { title: t("f2") }), robots: { index: false, follow: false }, referrer: "no-referrer" };
}

// The page behind "Unsubscribe" in an e-mail with news: /<language>/news#<token>. As /gift: nothing about the person in
// this HTML, no visit counted, and the same headers. Without scripts the button can't work, so it says so and names
// the way to us.
export default async function NewsPage({ params }: PageProps<"/[locale]/news">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("newsOff");
  const gift = await getTranslations("gift");
  const common = await getTranslations("common");
  return (
    <MailPage
      noScript={
        <>
          <h1 className={MAIL_HEADING}>{t("f2")}</h1>
          <p className={`mt-[10px] ${MAIL_TEXT}`}>{gift("pgError")}</p>
          <Link href="/support" className="mt-[12px] inline-flex min-h-12 items-center px-[12px] font-medium text-accent underline underline-offset-4">
            {common("support")}
          </Link>
        </>
      }
    >
      <NewsOffView strings={{ heading: t("f2"), note: t("f4"), button: t("f2"), done: t("unDone"), error: gift("pgError") }} />
    </MailPage>
  );
}
