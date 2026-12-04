// The policy versions this web build asks people to accept. Each must exist
// in the database's policy_versions table (moodbow-app migration 001+): a
// bump ships the accepting migration FIRST, then this constant (both
// clients send their own versions; the DB keeps every earlier one).
export const POLICY_VERSIONS = {
  privacy: "2026-10-02",
  terms: "2026-10-02",
  health_data: "2026-10-02",
  age_18: "1",
  // The AI go-live (UX, 23 Nov; moodbow-app migration 043): asked again, only in Me → AI's sheet.
  // The server counts only a granted consent at the latest published "ai" version, so a 2026-10-02
  // tick no longer lets AI run.
  ai: "2026-12-01",
} as const;

export type ConsentKind = keyof typeof POLICY_VERSIONS;
// The wording of the consent screen someone saw, recorded with each item (moodbow-app migration 050,
// consents.text_version; the item key is "text"). Only the one-tick UI sends it (1.4.4 A1, decision 269):
// the versions stay as they are, so nobody is asked again. A value 050 doesn't know is stored as NULL,
// and before 050 the key is ignored. A new wording gets a new id in a migration first, then here.
export const CONSENT_TEXT = "one-tick-2026-12";

export type ConsentItem = { kind: ConsentKind; version: string; granted: boolean; locale?: string; text?: typeof CONSENT_TEXT };

// Required before any journal write (the DB's consent_required): privacy,
// terms, 18+ and health data. AI is optional and separate.
export const REQUIRED_KINDS = ["privacy", "terms", "age_18", "health_data"] as const satisfies readonly ConsentKind[];

export function consentItem(kind: ConsentKind, granted = true): ConsentItem {
  return { kind, version: POLICY_VERSIONS[kind], granted };
}

// The one-tick consent (Create account and Consent): privacy, terms and 18+ by the button, health data by
// the tick, all four at today's versions with the screen's wording, as the app records them.
export function oneTickItems(): ConsentItem[] {
  return (["privacy", "terms", "health_data", "age_18"] as const).map((kind) => ({ ...consentItem(kind), text: CONSENT_TEXT }));
}

// The language someone consented in: the UI's, on every kind, as stored (dataLocale, so "pt" for
// /pt-br), on both clients (decision 224, UX). The decisions log has the date Spanish went live,
// so "es" before it means they read the legal pages in English. The database keeps it in
// consents.locale (moodbow-app 020's _record_consent_items reads item ->> 'locale').
export const withLanguage = (items: ConsentItem[], language: string): ConsentItem[] => items.map((item) => ({ ...item, locale: language }));

// The operator notice above the consent boxes (Consent and Create account) is small print (Vitor,
// 19 Nov, as the app's small muted text): 0.6875rem, the floor, in rem so it still grows with
// browser zoom and text size; the muted token keeps AA in both themes.
export const CONSENT_NOTICE_CLASS = "text-[0.6875rem] leading-[1.35] text-muted [overflow-wrap:anywhere]";
