// The two pages an e-mail's buttons open: /gift and /news. Both ask the `news` function straight from the browser, with
// the token from the link in the body and nothing else: no cookie, no address of the page, no account. The answer is
// one word. null: no answer (offline, too many calls, the server's trouble), so the page stays as it is.
const GIFT_STATES = ["open", "done", "newyear", "soon", "over", "unknown"] as const;
export type GiftState = (typeof GIFT_STATES)[number];
const OUT_STATES = ["on", "off", "unknown"] as const;
export type OutState = (typeof OUT_STATES)[number];

// A look can be asked again, so it gives up sooner than a tap.
const LOOK_MS = 8_000;
const TAP_MS = 20_000;

async function ask<T extends string>(what: string, token: string, words: readonly T[], wait: number): Promise<T | null> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), wait);
  try {
    const res = await fetch(new URL("/functions/v1/news", process.env.NEXT_PUBLIC_SUPABASE_URL), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ do: what, token }),
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      signal: stop.signal,
    });
    if (!res.ok) return null;
    const answer = (await res.json()) as { state?: unknown } | null;
    return words.find((w) => w === answer?.state) ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Only a look: it books nothing (mail programs open links to check them).
export const giftState = (token: string) => ask("gift_state", token, GIFT_STATES, LOOK_MS);
// The button. A second tap or a second phone gets "done" again, never a second booking.
export const giftClaim = (token: string) => ask("gift_claim", token, GIFT_STATES, TAP_MS);
// No more news by e-mail. As often as you like: it stays off.
export const newsOff = (token: string) => ask("out", token, OUT_STATES, TAP_MS);
