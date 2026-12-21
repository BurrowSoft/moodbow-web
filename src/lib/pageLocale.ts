// The language a page's address is in: its first segment when that's a language this build serves, else the
// default (English, unprefixed). app/not-found.tsx renders outside [locale] and can't see the address, so the
// proxy puts this on the request (PAGE_LOCALE_HEADER) for it: a Thai visitor's 404 is in Thai, with links that
// keep /th (the Web Tester, 21 Dec).
export const PAGE_LOCALE_HEADER = "x-moodbow-page-locale";

export function addressLocale(pathname: string, locales: readonly string[], defaultLocale: string): string {
  const first = pathname.split("/")[1]?.toLowerCase() ?? "";
  return locales.find((l) => l.toLowerCase() === first) ?? defaultLocale;
}

// A path in that language: English unprefixed, the others under /<locale> ("/" is "/th", "/support" "/th/support").
export function localePath(locale: string, path: string, defaultLocale: string): string {
  if (locale === defaultLocale) return path;
  return path === "/" ? `/${locale}` : `/${locale}${path}`;
}
