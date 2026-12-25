"use client";

import { useSyncExternalStore } from "react";

const noSubscribe = () => () => {};

export type Device = "ios" | "android" | "other";

// The visitor's phone, from the browser's user agent (iPadOS reports as a Mac with touch).
export function deviceFrom(ua: string, touchMac = false): Device {
  if (/\b(iPhone|iPad|iPod)\b/.test(ua) || touchMac) return "ios";
  if (/\bAndroid\b/.test(ua)) return "android";
  return "other";
}

export const clientDevice = (): Device =>
  deviceFrom(navigator.userAgent, /\bMacintosh\b/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

// Hides its children on the given device: Google Play's badge and the words about the Android app, on an
// iPhone or iPad (UX, 12 and 25 Dec). The server renders everything (no device known there: crawlers,
// no-JS and computers see it); the browser then takes it out. On an iPhone or iPad the stylesheet hides it
// before any script runs, so it doesn't show for a moment: only browsers there know -webkit-touch-callout.
// Everywhere else the box around it has no layout of its own (contents).
export function DeviceOnly({ hideOn, children }: { hideOn: Device; children: React.ReactNode }) {
  const device = useSyncExternalStore(noSubscribe, clientDevice, () => "other" as Device);
  if (device === hideOn) return null;
  return hideOn === "ios" ? <div className="contents supports-[-webkit-touch-callout:none]:hidden">{children}</div> : <>{children}</>;
}
