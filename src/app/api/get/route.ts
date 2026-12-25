import { appStoreUrl, APP_STORE_ID, PLAY_URL } from "@/lib/stores";
import { playLink } from "@/lib/campaign";

// The smart link for promo videos and ads (UX, 12 Dec 2026): one address per
// video, /api/get?c=en-portrait, that sends an iPhone or iPad to the App Store
// and everything else to Google Play with the video's label as Play's install
// referrer (utm_source=youtube unless ?s= says otherwise), so Play Console
// counts installs per video. Outside the locale and session proxy (its matcher
// skips /api). Nothing read but the query and the User-Agent header; nothing
// stored, logged or set by this code (no cookie); Vercel's own logs still
// record the request. Labels follow lib/campaign's rule (letters, digits,
// . _ - , at most 64): anything else is dropped, never echoed.
const LABEL = /^[A-Za-z0-9._-]{1,64}$/;
const LANGS = ["en", "th", "vi", "id", "fr", "es", "pt-BR", "de"] as const;
const IOS = /\b(iPhone|iPad|iPod)\b/;

export function GET(req: Request): Response {
  const query = new URL(req.url).searchParams;
  const c = query.get("c");
  const s = query.get("s");
  const campaign = c !== null && LABEL.test(c) ? c : null;
  const source = s !== null && LABEL.test(s) ? s : "youtube";

  let target: string;
  if (IOS.test(req.headers.get("user-agent") ?? "") && APP_STORE_ID !== null) {
    target = appStoreUrl(APP_STORE_ID);
  } else {
    const lang = campaign ? LANGS.find((l) => campaign === l || campaign.startsWith(`${l}-`)) : undefined;
    const base = lang ? `${PLAY_URL}&hl=${lang}` : PLAY_URL;
    target = playLink(base, campaign ? { utm_source: source, utm_campaign: campaign } : null);
  }
  return new Response(null, { status: 302, headers: { Location: target, "Cache-Control": "no-store" } });
}
