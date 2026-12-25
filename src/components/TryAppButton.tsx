"use client";

import { useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import type { LiveStores } from "@/lib/stores";
import { PlayStoreLink } from "./PlayStoreLink";

// As the primary button, without its 200 px minimum: at 200% zoom on a phone
// the page is 160 px wide, and the button wraps instead of scrolling sideways.
const BUTTON =
  "mb-2 inline-flex min-h-12 max-w-full items-center justify-center rounded-full bg-accent px-[24px] py-3 text-center text-base font-medium text-on-accent [overflow-wrap:anywhere] hover:bg-accent-hover sm:hidden";

const noSubscribe = () => () => {};
const isAndroid = () => /Android/i.test(navigator.userAgent);

// Already in, or mid sign-up, sign-in or a reset, where it's a link away from
// what the person is doing (UX & PM, Reviewer #192).
const MID_FLOW = ["/welcome", "/consent", "/sign-up", "/sign-in", "/forgot-password", "/email-confirmed", "/setup"];
const staysHidden = (path: string) => MID_FLOW.includes(path) || path === "/app" || path.startsWith("/app/") || path.startsWith("/auth/");

// "Try the app" in the footer, on phone widths only (UX & PM, 2026-11-06).
// Google Play on an Android phone once the listing is public; the web journal's
// start on any other, an iPhone included. journal: the start exists here, so the
// button can't lead to a 404 if the journal is ever off. The server renders the
// journal's link; the browser swaps in Google Play.
export function TryAppButton({ journal, stores }: { journal: boolean; stores: LiveStores }) {
  const t = useTranslations("common");
  const path = usePathname();
  const android = useSyncExternalStore(noSubscribe, isAndroid, () => false);
  if (staysHidden(path)) return null;
  const className = BUTTON;
  if (android && stores.play) {
    return (
      <PlayStoreLink className={className} testId="try-app" count="cta_try_app">
        {t("tryApp")}
      </PlayStoreLink>
    );
  }
  if (!journal) return null;
  return (
    <Link href="/welcome" data-testid="try-app" data-count="cta_try_app" className={className}>
      {t("tryApp")}
    </Link>
  );
}
