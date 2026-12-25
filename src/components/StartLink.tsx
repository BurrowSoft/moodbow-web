"use client";

import { useSyncExternalStore } from "react";
import { Link } from "@/i18n/navigation";
import type { LiveStores } from "@/lib/stores";
import { clientDevice, type Device } from "./DeviceOnly";
import { PlayStoreLink } from "./PlayStoreLink";

const noSubscribe = () => () => {};

// The home's "Start your journal" (UX, 12 Dec): on an Android phone, once the listing is public, it
// opens Google Play, with the visit's campaign as Play's referrer; on anything else, an iPhone
// included, the web journal's sign-up. The server renders the sign-up link (no device known
// there); the browser swaps it on an Android phone.
export function StartLink({ stores, className, children }: { stores: LiveStores; className: string; children: React.ReactNode }) {
  const device = useSyncExternalStore(noSubscribe, clientDevice, () => "other" as Device);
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
