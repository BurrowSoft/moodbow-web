import { PLAY_URL } from "@/lib/stores";
import { campaignQuery, playLink } from "@/lib/campaign";

// The smart link for promo videos and ads (UX, 12 Dec 2026): one address per
// video, /api/get?c=en-portrait, that sends everyone but an iPhone or iPad to
// Google Play with the video's label as Play's install referrer
// (utm_source=youtube unless ?s= says otherwise), so Play Console counts
// installs per video. An iPhone or iPad goes to the home page, in the label's
// language if it has one, with the same label as the visit's campaign
// (lib/campaign): Moodbow is on the web there (UX, 25 Dec 2026). An iPad that
// says it's a Mac can't be told from one here, so it goes to Google Play, as
// before. Outside the locale and session proxy (its matcher skips /api).
// Nothing read but the query and the User-Agent header; nothing stored, logged
// or set by this code (no cookie); Vercel's own logs still record the request.
// Labels follow lib/campaign's rule (letters, digits, . _ - , at most 64):
// anything else is dropped, never echoed.
const LABEL = /^[A-Za-z0-9._-]{1,64}$/;
const LANGS = ["en", "th", "vi", "id", "fr", "es", "pt-BR", "de"] as const;
const IOS = /\b(iPhone|iPad|iPod)\b/;

export function GET(req: Request): Response {
  const query = new URL(req.url).searchParams;
  const c = query.get("c");
  const s = query.get("s");
  const campaign = c !== null && LABEL.test(c) ? c : null;
  const source = s !== null && LABEL.test(s) ? s : "youtube";

  const lang = campaign ? LANGS.find((l) => campaign === l || campaign.startsWith(`${l}-`)) : undefined;
  const labels = campaign ? { utm_source: source, utm_campaign: campaign } : null;
  // /en, not /: the proxy sends /en on to / and remembers English, where / alone would follow the browser's language.
  const target = IOS.test(req.headers.get("user-agent") ?? "")
    ? `/${lang ? lang.toLowerCase() : ""}${labels ? `?${campaignQuery(labels)}` : ""}`
    : playLink(lang ? `${PLAY_URL}&hl=${lang}` : PLAY_URL, labels);
  return new Response(null, { status: 302, headers: { Location: target, "Cache-Control": "no-store" } });
}
