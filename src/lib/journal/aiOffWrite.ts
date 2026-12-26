import { dataLocale } from "@/i18n/routing";
import { consentItem, withLanguage } from "@/lib/legalVersions";
import type { createSupabaseServerClient } from "@/lib/supabase/server";

type Client = NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>;

// The AI switch reports what the account has after a failure (off takes two
// steps), and whether the withdrawal is still to be recorded.
export type AiSwitchResult = { ok: true } | { ok: false; aiEnabled: boolean; pending?: "withdrawal" };

// AI off, for api/ai-off and setAiEnabled(false): switch AI off, then record the withdrawal (a consent row with
// granted false, in the page's language; locale is the route's). If only the withdrawal failed, AI IS off: say so, and
// the retry records just the withdrawal (withdrawalOnly; reviewer #33).
// What failed, with the database's message; null when it all went through.
export async function turnAiOff(supabase: Client, locale: string, withdrawalOnly = false): Promise<{ message: string; result: AiSwitchResult } | null> {
  if (!withdrawalOnly) {
    const setting = await supabase.rpc("update_settings", { p_ai_enabled: false });
    if (setting.error) return { message: setting.error.message, result: { ok: false, aiEnabled: true } };
  }
  const { error } = await supabase.rpc("record_consents", { p_items: withLanguage([consentItem("ai", false)], dataLocale(locale)) });
  return error ? { message: error.message, result: { ok: false, aiEnabled: false, pending: "withdrawal" } } : null;
}
