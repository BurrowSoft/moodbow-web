"use client";

import { useSyncExternalStore } from "react";
import { Link } from "@/i18n/navigation";
import { APP_STORE_URL, type LiveStores } from "@/lib/stores";
import { clientDevice, type Device } from "./DeviceOnly";
import { PlayStoreLink } from "./PlayStoreLink";

const noSubscribe = () => () => {};

// The home's "Start your journal" (Vitor, 12 Dec): on a phone whose store is live, it opens that
// store (the App Store on an iPhone; Google Play on Android, with the visit's campaign as Play's
// referrer); on anything else, the web journal's sign-up. The server renders the sign-up link
// (no device known there); the browser swaps it on a phone.
export function StartLink({ stores, className, children }: { stores: LiveStores; className: string; children: React.ReactNode }) {
  const device = useSyncExternalStore(noSubscribe, clientDevice, () => "other" as Device);
  if (device === "ios" && stores.appStore && APP_STORE_URL) {
    return (
      <a href={APP_STORE_URL} data-testid="home-start" data-count="cta_store_appstore" className={className}>
        {children}
      </a>
    );
  }
  if (device === "android" && stores.play) {
    return (
      <PlayStoreLink testId="home-start" count="cta_store_play" className={className}>
        {children}
      </PlayStoreLink>
    );
  }
  return (
    <Link href="/sign-up" data-testid="home-start" data-count="cta_home_start" className={className}>
      {children}
    </Link>
  );
}
