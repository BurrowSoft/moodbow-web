import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { MAIL_CARD } from "./mailCard";

const HIDE_SCRIPTED = "[data-needs-script]{display:none}";

// The page an e-mail's button opens (/gift, /news): the name on top, one card, the site's footer. `children` needs
// scripts; without them `noScript` stands in its place.
export async function MailPage({ children, noScript }: { children: ReactNode; noScript: ReactNode }) {
  const t = await getTranslations("meta");
  return (
    <div className="mx-auto w-full max-w-[472px] px-[16px] pt-[8px]">
      <div className="text-center">
        <Link href="/" data-testid="mail-home" className="inline-flex min-h-12 items-center px-[12px] font-semibold text-accent">
          {t("siteName")}
        </Link>
      </div>
      <main id="main" className="mt-[24px]">
        <div data-needs-script>{children}</div>
        <noscript>
          <style>{HIDE_SCRIPTED}</style>
          <div className={MAIL_CARD}>{noScript}</div>
        </noscript>
      </main>
    </div>
  );
}
