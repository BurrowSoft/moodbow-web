import { hasLocale } from "next-intl";
import { routing } from "@/i18n/routing";
import { sameOrigin } from "@/lib/http/sameOrigin";
import { turnAiOff, type AiSwitchResult } from "@/lib/journal/aiOffWrite";
import { isAuthOutage } from "@/lib/supabase/proxy";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// Me → AI, off, and its withdrawal alone (Try again): a plain request rather than a server action. Next runs server
// actions one at a time, so off waited behind whatever else was out, and closing the tab lost it (lib/journal/aiOff
// sends it with keepalive). Always JSON, never a redirect: the page goes to sign-in itself on "signed_out". On stays a
// server action (setAiEnabled), with the consent sheet. Same-origin only (lib/http/sameOrigin).

// Without aiEnabled, nothing was changed and what the account has isn't known here: the switch keeps what it last knew.
export type AiOffAnswer = AiSwitchResult | { ok: false; code?: "signed_out" };
const answer = (body: AiOffAnswer, status = 200) => Response.json(body, { status });

export async function POST(req: Request): Promise<Response> {
  if (!sameOrigin(req)) return answer({ ok: false }, 403);
  const input = (await req.json().catch(() => null)) as { locale?: unknown; withdrawalOnly?: unknown } | null;
  if (typeof input !== "object" || input === null) return answer({ ok: false }, 400);
  // The page's language, recorded with the withdrawal. A route has no getLocale(), so the page says it. One that isn't
  // served falls back, as i18n/request.ts does: an off is never refused over its language.
  const locale = typeof input.locale === "string" && hasLocale(routing.locales, input.locale) ? input.locale : routing.defaultLocale;
  try {
    const supabase = await createSupabaseServerClient();
    if (!supabase) return answer({ ok: false }, 503);
    // With no session the database answers a permission error, not not_authenticated, so it's asked first (as api/bo).
    // Auth not answering isn't an ended session.
    const { data, error } = await supabase.auth.getSession();
    if (!data.session) return isAuthOutage(error) ? answer({ ok: false }, 503) : answer({ ok: false, code: "signed_out" }, 401);
    const failed = await turnAiOff(supabase, locale, input.withdrawalOnly === true);
    if (failed?.message.includes("not_authenticated")) return answer({ ok: false, code: "signed_out" }, 401);
    return answer(failed ? failed.result : { ok: true });
  } catch {
    return answer({ ok: false });
  }
}
