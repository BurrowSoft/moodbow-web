import { conditionMet } from "@/lib/conditions";

// The app's store listing (runbook 0.9, decision 185): Google Play, shown on
// the web once its condition is met (play-live). The website offers no iPhone
// app, so there's no App Store here and no condition for it (UX, 25 Dec 2026;
// noAppStore.test.ts).
export const PLAY_PACKAGE = "com.burrowsoft.moodbow";
export const PLAY_URL = `https://play.google.com/store/apps/details?id=${PLAY_PACKAGE}`;

// The app's backup screen, from a browser on Android (decision 216; the
// Mobile Dev's contract for app PR C): moodbow://app/me/backup as an intent
// link, so Chrome opens the app if it can and `fallback` if it can't (no app,
// or a build without the link). The staging app has its own package; a
// Preview opens that one.
export const STAGING_PACKAGE = `${PLAY_PACKAGE}.staging`;
export function openAppIntent(production: boolean, fallback: string): string {
  const pkg = production ? PLAY_PACKAGE : STAGING_PACKAGE;
  return `intent://app/me/backup#Intent;scheme=moodbow;package=${pkg};S.browser_fallback_url=${encodeURIComponent(fallback)};end`;
}

// Where a missing app falls back (UX, after #138 on prod): the Play listing
// only once it's public (play-live); before that it's "item not found" for
// anyone outside the closed test, so the confirmed page itself, without the
// button (?app=missing). pageUrl: this page's absolute URL, no query.
export function openAppFallback(playLive: boolean, pageUrl: string): string {
  return playLive ? PLAY_URL : `${pageUrl}?result=email_changed&app=missing`;
}

export type LiveStores = { play: boolean };

export function liveStores(met: (id: "play-live") => boolean = conditionMet): LiveStores {
  return { play: met("play-live") };
}
