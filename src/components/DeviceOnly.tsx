"use client";

import { useSyncExternalStore } from "react";

const noSubscribe = () => () => {};

export type Device = "ios" | "android" | "other";
type HideOn = Device | "none";

// The visitor's phone, from the browser's user agent (iPadOS reports as a Mac with touch).
export function deviceFrom(ua: string, touchMac = false): Device {
  if (/\b(iPhone|iPad|iPod)\b/.test(ua) || touchMac) return "ios";
  if (/\bAndroid\b/.test(ua)) return "android";
  return "other";
}

export const clientDevice = (): Device =>
  deviceFrom(navigator.userAgent, /\bMacintosh\b/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

// Hides its children on the given device, so a phone sees only its own store (Vitor, 12 Dec).
// The server renders everything (no device known there: crawlers, no-JS and computers see both
// stores); the browser then hides the other phone's store.
export function DeviceOnly({ hideOn, children }: { hideOn: HideOn; children: React.ReactNode }) {
  const device = useSyncExternalStore(noSubscribe, clientDevice, () => "other" as Device);
  return device === hideOn ? null : <>{children}</>;
}
