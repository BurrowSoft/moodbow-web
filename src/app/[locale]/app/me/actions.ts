"use server";

import { cookies } from "next/headers";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { deleteWordTyped, localDay } from "@/lib/journal/account";
import { aiShown, isFocusArea, isTone } from "@/lib/journal/ai";
import { EXTRA_REMINDERS, extraReminderError, parseExtraTimes, toHHMM, type ExtraReminderError } from "@/lib/journal/extraReminders";
import { recordAiConsentAndTurnOn } from "@/lib/journal/aiConsentWrite";
import { gateChanged } from "@/lib/journal/gateChanged";
import { getMe, hasCurrentConsent } from "@/lib/journal/me";
import { consentItem, POLICY_VERSIONS, withLanguage } from "@/lib/legalVersions";
import { cancelStripeBeforeDelete } from "@/lib/plus/cancelOnDelete";
import { isCountry, isTimeZoneName } from "@/lib/region/countries";
import { dataLocale, offeredLocales } from "@/i18n/routing";
import { WIPE_COOKIE, WIPE_COOKIE_OPTIONS } from "@/lib/supabase/proxy";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PICTURES } from "@/lib/journal/pictures";

// Me → Sign out: this browser only (the app stays signed in).
export async function signOut(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  if (supabase) await supabase.auth.signOut({ scope: "local" });
  redirect({ href: "/sign-in", locale: await getLocale() });
}

export type ExportResult = { status: "ok"; json: string; date: string } | { status: "error" };

// Me → Export my data: export_my_data() (migration 004), everything the
// user created as one JSON document, handed to the browser to save as a
// file. Nothing is stored on the way: the file is made in the browser.
export async function exportMyData(): Promise<ExportResult> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { status: "error" };
  const { data, error } = await supabase.rpc("export_my_data");
  if (error || !data) {
    if (error?.message.includes("not_authenticated")) return redirect({ href: "/sign-in", locale: await getLocale() });
    return { status: "error" };
  }
  const exportedAt = String((data as { exported_at?: unknown }).exported_at ?? "");
  // No indent: the whole journal travels in this one response (Vercel caps
  // it at 4.5 MB), so every byte counts. A streamed export is a follow-up.
  // The file names carry the export day in the person's own time zone (the
  // profile's; decision 107: "yesterday's date" in the morning looks like a
  // bug). The text's "Exported: … UTC" line stays UTC.
  const zone = (data as { profile?: { time_zone?: unknown } }).profile?.time_zone;
  return { status: "ok", json: JSON.stringify(data), date: localDay(exportedAt, typeof zone === "string" ? zone : "UTC") };
}

export type ExportPicture = { entry_id: string; id: string; url: string };
export type ExportPicturesResult = { status: "ok"; pictures: ExportPicture[] } | { status: "error" };

// Export my data, the pictures (035): every confirmed picture of the person's (RLS), each with a
// fresh signed URL of 5 minutes for the browser to fetch and zip. Never a path in the zip's names
// (pictures/<entry_id>/<picture_id>.jpg) and never stored anywhere on the way.
// Whatever pictures-live says (the Reviewer, #322): a switch turned off must never leave someone's
// own photos out of their export. Called only when the export's JSON lists pictures.
export async function exportPictureUrls(): Promise<ExportPicturesResult> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { status: "error" };
  const { data, error } = await supabase.from("entry_pictures").select("id, entry_id, path").order("created_at");
  if (error || !Array.isArray(data)) return { status: "error" };
  const rows = data as { id: string; entry_id: string; path: string }[];
  const out: ExportPicture[] = [];
  for (let i = 0; i < rows.length; i += 100) {
    const batch = rows.slice(i, i + 100);
    const signed = await supabase.storage.from(PICTURES.bucket).createSignedUrls(batch.map((r) => r.path), PICTURES.signedSeconds);
    if (signed.error || !signed.data) return { status: "error" };
    const url = new Map(signed.data.filter((s) => s.path && s.signedUrl).map((s) => [s.path as string, s.signedUrl]));
    for (const r of batch) {
      const u = url.get(r.path);
      if (!u) return { status: "error" };
      out.push({ entry_id: r.entry_id, id: r.id, url: u });
    }
  }
  return { status: "ok", pictures: out };
}

export type DeleteAccountState = { status: "idle" } | { status: "error"; error: "confirm" | "generic" | "plus_cancelled" };

// Me → Delete account: delete_my_account() removes the auth user and,
// with it, every row, right away (M7). Then this browser forgets the
// session and the user's local copies (pending check-ins, drafts:
// decision 85), and sign-in says it's done.
export async function deleteMyAccount(_prev: DeleteAccountState, form: FormData): Promise<DeleteAccountState> {
  const locale = await getLocale();
  if (!deleteWordTyped(String(form.get("confirm") ?? ""), locale)) return { status: "error", error: "confirm" };
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { status: "error", error: "generic" };
  const { data, error: userError } = await supabase.auth.getUser();
  const uid = data.user?.id;
  if (!uid) return userError?.name === "AuthRetryableFetchError" ? { status: "error", error: "generic" } : redirect({ href: "/sign-in", locale });

  // Plus bought on the web stops being charged first (never blocks the delete).
  const plus = await cancelStripeBeforeDelete(supabase, uid);
  const { error } = await supabase.rpc("delete_my_account");
  // Cancelled, but the account is still there: the message says both (UX, #270).
  if (error) return { status: "error", error: plus === "cancelled" ? "plus_cancelled" : "generic" };

  // The account is gone: the session's cookies go too (Auth may refuse the
  // sign-out itself now that the user doesn't exist; local scope clears the
  // cookies either way).
  await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  (await cookies()).set(WIPE_COOKIE, uid, WIPE_COOKIE_OPTIONS);
  return redirect({ href: "/sign-in?signed_out=deleted", locale });
}

// extra: the more reminders (Plus) the account has after the save, from the row
// update_settings returns (a new main time drops any within an hour of it); null when the
// row doesn't carry them (before migration 031).
export type ReminderState = { status: "idle" } | { status: "saved"; on: boolean; time: string; extra?: string[] | null } | { status: "error"; on: boolean; time: string };

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

// Me → Daily reminder: update_settings(p_reminder_on, p_reminder_time). The
// reminder itself is a phone notification; the web only stores the setting
// (webReminderNote says so).
export async function saveReminder(_prev: ReminderState, form: FormData): Promise<ReminderState> {
  const on = form.get("reminder_on") === "true";
  const time = String(form.get("reminder_time") ?? "");
  if (!TIME.test(time)) return { status: "error", on, time };
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { status: "error", on, time };
  const { data, error } = await supabase.rpc("update_settings", { p_reminder_on: on, p_reminder_time: time });
  if (error) {
    if (error.message.includes("not_authenticated")) return redirect({ href: "/sign-in", locale: await getLocale() });
    return { status: "error", on, time };
  }
  const row = (Array.isArray(data) ? data[0] : data) as { extra_reminder_times?: unknown } | null;
  return { status: "saved", on, time, ...(row && typeof row === "object" && "extra_reminder_times" in row ? { extra: parseExtraTimes(row.extra_reminder_times) } : {}) };
}

export type ExtraRemindersResult = { ok: true; times: string[] } | { ok: false; error: ExtraReminderError | "generic" };

// Me → Daily reminder, more times (Plus, specs/plus-more-reminders.md):
// update_extra_reminders(p_times) stores the whole list and returns it. The server checks
// Plus (has_plus), the count and the hour's gap; removing is always allowed. The form checks
// the same first. Errors are codes, never messages.
export async function saveExtraReminders(times: string[]): Promise<ExtraRemindersResult> {
  if (!Array.isArray(times)) return { ok: false, error: "invalid" };
  const list = times.map(toHHMM);
  if (list.some((t) => t === null)) return { ok: false, error: "invalid" };
  if (new Set(list).size > EXTRA_REMINDERS.maxExtra) return { ok: false, error: "too_many" };
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, error: "generic" };
  const { data, error } = await supabase.rpc("update_extra_reminders", { p_times: list });
  if (error) {
    if (error.message.includes("not_authenticated")) return redirect({ href: "/sign-in", locale: await getLocale() });
    return { ok: false, error: extraReminderError(error.message) };
  }
  return { ok: true, times: parseExtraTimes(data) };
}

// Me → AI (M9; reflect.md, "Me → AI"). Each returns whether the account now
// has the value; the control reverts to the saved one when it doesn't
// (decision 111). Errors are codes, never messages.
export type AiSaveResult = { ok: true } | { ok: false };

const settingsFailed = async (message: string | undefined): Promise<AiSaveResult> => {
  if (message?.includes("not_authenticated")) return redirect({ href: "/sign-in", locale: await getLocale() });
  return { ok: false };
};

// The AI switch reports what the account has after a failure (it takes two
// steps), and whether the withdrawal is still to be recorded.
export type AiSwitchResult = { ok: true } | { ok: false; aiEnabled: boolean; pending?: "withdrawal" };

// On: record the AI consent, then switch AI on; a failure in either leaves
// AI off. Off: switch AI off, then record the withdrawal (a consent row
// with granted false). If only the withdrawal failed, AI IS off: say so,
// and the retry records just the withdrawal (reviewer #33).
// The consent is recorded only from Me → AI's sheet (UX, 23 Nov, the AI go-live; the Reviewer's
// conditions), checked again here whatever the call carries: only where AI is shown for this account
// (aiShown, read again), and only with the sheet's confirm at the version this build asks for. Without
// it, On only switches AI back on for an account whose consent is already current, and records
// nothing; otherwise it changes nothing.
export async function setAiEnabled(on: boolean, confirm?: { version?: unknown } | null): Promise<AiSwitchResult> {
  if (typeof on !== "boolean") return { ok: false, aiEnabled: !on };
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, aiEnabled: !on };
  const failed = async (message: string, result: AiSwitchResult) => ((await settingsFailed(message)), result);
  if (on) {
    const me = await getMe(supabase);
    if (!me || !aiShown(me)) return { ok: false, aiEnabled: false };
    const confirmed = typeof confirm === "object" && confirm !== null && confirm.version === POLICY_VERSIONS.ai;
    if (!confirmed && !hasCurrentConsent(me, "ai")) return { ok: false, aiEnabled: false };
    if (confirmed) {
      const error = await recordAiConsentAndTurnOn(supabase);
      if (error) return failed(error.message, { ok: false, aiEnabled: false });
      gateChanged();
      return { ok: true };
    }
    const setting = await supabase.rpc("update_settings", { p_ai_enabled: true });
    if (setting.error) return failed(setting.error.message, { ok: false, aiEnabled: false });
    gateChanged();
    return { ok: true };
  }
  const setting = await supabase.rpc("update_settings", { p_ai_enabled: false });
  if (setting.error) return failed(setting.error.message, { ok: false, aiEnabled: true });
  // Off is what counts for Bo's row and button, also if the withdrawal below has to be tried again.
  gateChanged();
  return recordAiWithdrawal();
}

// The AI consent withdrawal alone (Try again after it failed; AI is
// already off).
export async function recordAiWithdrawal(): Promise<AiSwitchResult> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, aiEnabled: false, pending: "withdrawal" };
  const { error } = await supabase.rpc("record_consents", { p_items: withLanguage([consentItem("ai", false)], dataLocale(await getLocale())) });
  if (error) {
    await settingsFailed(error.message);
    return { ok: false, aiEnabled: false, pending: "withdrawal" };
  }
  return { ok: true };
}

export async function saveTone(tone: string): Promise<AiSaveResult> {
  if (!isTone(tone)) return { ok: false };
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false };
  const { error } = await supabase.rpc("update_settings", { p_tone: tone });
  return error ? settingsFailed(error.message) : { ok: true };
}

export async function saveFocusAreas(areas: string[]): Promise<AiSaveResult> {
  if (!Array.isArray(areas) || !areas.every(isFocusArea)) return { ok: false };
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false };
  const { error } = await supabase.rpc("update_settings", { p_focus_areas: areas });
  return error ? settingsFailed(error.message) : { ok: true };
}

// Me → Language & region (M7): one field at a time through
// update_profile(p_locale | p_country | p_time_zone) (migration 004, which
// checks each again). Country "" clears it (the safety card's default).
export type RegionField = "locale" | "country" | "time_zone";

export async function saveRegion(field: RegionField, value: string): Promise<AiSaveResult> {
  const valid =
    // Only an offered language (its offered condition): a draft never saves its code.
    field === "locale" ? (offeredLocales() as readonly string[]).includes(value) : field === "country" ? value === "" || isCountry(value) : field === "time_zone" ? isTimeZoneName(value) : false;
  if (!valid) return { ok: false };
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false };
  const param = field === "locale" ? "p_locale" : field === "country" ? "p_country" : "p_time_zone";
  // The language as the data knows it (/pt-br is "pt", routing.dataLocale).
  const stored = field === "locale" ? dataLocale(value) : value;
  const { error } = await supabase.rpc("update_profile", { [param]: stored });
  if (error) return settingsFailed(error.message);
  // send-email picks its text from user_metadata.locale, as in the app. Best
  // effort: the profile holds the choice either way.
  if (field === "locale") {
    try {
      await supabase.auth.updateUser({ data: { locale: stored } });
    } catch {
      // the language is saved; only the next email's language is at stake
    }
  }
  return { ok: true };
}
