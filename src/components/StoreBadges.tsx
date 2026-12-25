import type { Locale } from "@/i18n/routing";
import { PlayStoreLink } from "./PlayStoreLink";

// Google Play's official badge (UX & PM, 17 Nov), once the listing is public (play-live). The website offers no iPhone
// app (UX, 25 Dec 2026), so there's no App Store badge.
//
// Google Play's badge guidelines: the art unmodified, from Google's own downloads, in the page's language
// (public/badges/). Never recoloured, cropped or animated.
export const BADGE_LOCALES = ["en", "fr", "es", "pt-br", "de", "it", "th", "vi", "id"] as const satisfies readonly Locale[];

// Google's PNGs are 646 × 250, but not cropped alike (the Web Tester, #355):
// the English one carries a 41 px margin on every side (its badge is rows
// 41–208), the localized ones are tight (columns 0–645, rows 29–220). Each is
// sized so its visible badge is 40 px, and padded so it has a quarter of that
// (10 px) of clear space on every side.
export const GOOGLE_PNG = { width: 646, height: 250 } as const;
export const GOOGLE_ART: Record<(typeof BADGE_LOCALES)[number], { top: number; bottom: number; left: number; right: number }> = {
  en: { top: 41, bottom: 208, left: 41, right: 604 },
  fr: { top: 29, bottom: 220, left: 0, right: 645 },
  es: { top: 29, bottom: 220, left: 0, right: 645 },
  "pt-br": { top: 29, bottom: 220, left: 0, right: 645 },
  de: { top: 29, bottom: 220, left: 0, right: 645 },
  it: { top: 29, bottom: 220, left: 0, right: 645 },
  th: { top: 29, bottom: 220, left: 0, right: 645 },
  vi: { top: 29, bottom: 220, left: 0, right: 645 },
  id: { top: 29, bottom: 220, left: 0, right: 645 },
};
// Rendered height and padding (px) per crop: the English art at 60 px is 40.3
// px with 9.8 px of its own margin; the tight art at 52 px is 39.9 px, so the
// link adds 10 px at the sides and 4 px top and bottom (with the PNG's 6 px).
export const GOOGLE_SIZE = {
  margin: { height: 60, padX: 0, padY: 0, className: "" },
  tight: { height: 52, padX: 10, padY: 4, className: "px-[10px] py-[4px]" },
} as const;
// A language without Google's own art shows the English badge, and its home.storeBadgePlay label must then be the
// English words too, so the link's name still contains what it shows. Every site language has its own art now (vi and
// id added 7 Dec, UX).
export const badgeLocale = (locale: Locale): (typeof BADGE_LOCALES)[number] =>
  (BADGE_LOCALES as readonly Locale[]).includes(locale) ? (locale as (typeof BADGE_LOCALES)[number]) : "en";
export const googleSize = (locale: Locale) => (GOOGLE_ART[badgeLocale(locale)].left === 0 ? GOOGLE_SIZE.tight : GOOGLE_SIZE.margin);

export const googlePlayBadge = (locale: Locale) => `/badges/google-play-${badgeLocale(locale)}.png`;

// scale: 1 is the badge at 40 px; the home hero uses HERO_SCALE so the badge is the page's
// main button (UX, 12 Dec). Every size and clear space grows by the same factor, so the art stays
// unmodified and in proportion (Google sets only a minimum size); on a screen narrower than the
// badge, it shrinks to fit (200 % zoom), never below the page's width.
export const HERO_SCALE = 2;

// label: the badge's own printed words in the page's language (home.storeBadgePlay),
// so the link's name contains what it shows (WCAG 2.5.3, the Web Tester + UX).
export function StoreBadges({ locale, label, testId, scale = 1 }: { locale: Locale; label: string; testId: string; scale?: number }) {
  const google = googleSize(locale);
  const gH = Math.round(google.height * scale);
  return (
    <div className="flex flex-wrap items-center justify-center" data-testid={`${testId}-badges`}>
      <PlayStoreLink testId={`${testId}-store-play`} className={scale === 1 ? `inline-flex shrink-0 ${google.className}` : "inline-flex max-w-full"} style={scale === 1 ? undefined : { padding: `${google.padY * scale}px ${google.padX * scale}px` }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- the brand's art as it is, no resizing pipeline */}
        <img
          src={googlePlayBadge(locale)}
          alt={label}
          width={Math.round((GOOGLE_PNG.width / GOOGLE_PNG.height) * gH)}
          height={gH}
          style={scale === 1 ? { height: gH } : { width: Math.round((GOOGLE_PNG.width / GOOGLE_PNG.height) * gH), maxWidth: "100%", height: "auto" }}
          className="block w-auto"
        />
      </PlayStoreLink>
    </div>
  );
}
