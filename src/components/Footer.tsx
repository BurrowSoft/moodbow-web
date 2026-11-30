import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { conditionMet, pageGate } from "@/lib/conditions";
import { BURROWSOFT_URL } from "@/lib/site";
import { liveStores } from "@/lib/stores";
import { wholeNames } from "@/lib/wholeNames";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { TryAppButton } from "./TryAppButton";

// Centred inside too: a long name that wraps (de at 320 px / 200 %: «Nutzungs-bedingungen») keeps its lines
// centred like the one-line links around it (the Web Tester's #391 pass).
const linkClass =
  "inline-flex min-h-12 max-w-full items-center justify-center rounded-full px-[12px] text-center font-medium text-accent underline-offset-4 hover:underline";

export async function Footer() {
  const t = await getTranslations("common");
  // Only pages that are live are linked; drafts are reachable on Preview by
  // URL only (see pageGate).
  const links = [
    { href: "/support", label: t("support"), show: true },
    { href: "/privacy", label: t("privacy"), show: conditionMet("privacy-text-approved") },
    { href: "/terms", label: t("terms"), show: conditionMet("terms-text-approved") },
    // On every page, the journal too (RCW 19.373: any page collecting personal
    // information is a "homepage"). Never hide this footer on a page that asks for any.
    { href: "/consumer-health-data", label: t("consumerHealthData"), show: conditionMet("consumer-health-data-approved") },
    { href: "/account-deletion", label: t("accountDeletion"), show: conditionMet("delete-account-live") },
    { href: "/help/moodbow-plus", label: (await getTranslations("plus"))("label"), show: conditionMet("plus"), testId: "footer-moodbow-plus" },
  ] as const;

  return (
    // Px sides, and long words may break: rem sides triple at 300 % text and leave a
    // narrow column of split words. overflow-wrap and hyphens reach everything inside.
    <footer className="px-[24px] pb-6 pt-10 text-sm text-muted hyphens-auto [overflow-wrap:anywhere] print:hidden">
      <div className="mx-auto flex max-w-3xl flex-col items-center gap-2">
        <TryAppButton journal={pageGate("web-journal-live") !== "hidden"} stores={liveStores()} />
        <nav aria-label={t("siteLinks")} className="flex max-w-full flex-wrap items-center justify-center gap-x-1">
          {links
            .filter((l) => l.show)
            .map((l) => (
              <Link key={l.href} href={l.href} data-testid={"testId" in l ? l.testId : undefined} className={linkClass}>
                {l.label}
              </Link>
            ))}
        </nav>
        <LanguageSwitcher />
        <p className="flex max-w-full flex-wrap items-center justify-center gap-x-1">
          <a href={BURROWSOFT_URL} aria-label={t("burrowsoftAria")} className={linkClass}>
            <span className="min-w-0">{wholeNames(t("burrowsoftProduct"))}</span>
          </a>
          <span aria-hidden="true" className="hidden sm:inline">·</span>
          <span className="max-w-full px-[12px] text-center">{wholeNames(t("copyright"))}</span>
        </p>
      </div>
    </footer>
  );
}
