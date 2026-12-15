// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { exportFileName } from "@/lib/journal/account";
import { POLICY_VERSIONS } from "@/lib/legalVersions";

// Me's Your data actions with a mocked Supabase client.
const rpc = vi.fn();
const getUser = vi.fn();
const signOut = vi.fn();
const updateUser = vi.fn();
// No client at all: a build without the Supabase env (fails closed).
let noClient = false;
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => (noClient ? null : { rpc, auth: { updateUser, getUser, signOut } }) }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
// Bo's row, Bo's button and Insights are read again after the AI switch.
const changed = vi.fn();
vi.mock("@/lib/journal/gateChanged", () => ({ gateChanged: () => changed() }));
const setCookie = vi.fn();
vi.mock("next/headers", () => ({ cookies: async () => ({ set: setCookie }) }));
class Redirect {
  constructor(public args: { href: string; locale: string }) {}
}
vi.mock("@/i18n/navigation", () => ({
  redirect: (args: Redirect["args"]) => {
    throw new Redirect(args);
  },
}));
const { exportMyData, deleteMyAccount, saveReminder, setAiEnabled, recordAiWithdrawal, saveTone, saveFocusAreas, saveRegion, signOut: signOutAction } = await import("./actions");

const UID = "0b5f2c1e-7d3a-4e8b-9c41-2a6f8e1d3b70";
const confirm = (word: string) => {
  const f = new FormData();
  f.set("confirm", word);
  return f;
};
const idle = { status: "idle" } as const;

beforeEach(() => {
  noClient = false;
  changed.mockReset();
  rpc.mockReset();
  getUser.mockReset();
  signOut.mockReset();
  setCookie.mockReset();
  getUser.mockResolvedValue({ data: { user: { id: UID } }, error: null });
  signOut.mockResolvedValue({ error: null });
});

describe("exportMyData", () => {
  it("returns export_my_data() as pretty JSON with its day", async () => {
    const doc = { format: "moodbow-export", format_version: 1, exported_at: "2026-10-02T09:30:00+00:00", entries: [] };
    rpc.mockResolvedValue({ data: doc, error: null });
    const result = await exportMyData();
    expect(rpc).toHaveBeenCalledWith("export_my_data");
    expect(result).toEqual({ status: "ok", json: JSON.stringify(doc), date: "2026-10-02" });
    expect(exportFileName("2026-10-02")).toBe("moodbow-export-2026-10-02.json");
    expect(exportFileName("")).toBe("moodbow-export.json");
  });

  it("the file names use the export day in the profile's time zone (decision 107)", async () => {
    // 2026-10-02 23:30 UTC = the morning of 2026-10-03 in Bangkok.
    const at = "2026-10-02T23:30:00Z";
    rpc.mockResolvedValue({ data: { format: "moodbow-export", format_version: 1, exported_at: at, profile: { time_zone: "Asia/Bangkok" } }, error: null });
    expect(await exportMyData()).toMatchObject({ status: "ok", date: "2026-10-03" });
    rpc.mockResolvedValue({ data: { format: "moodbow-export", format_version: 1, exported_at: at, profile: { time_zone: "America/Sao_Paulo" } }, error: null });
    expect(await exportMyData()).toMatchObject({ date: "2026-10-02" });
    // No or an unknown zone: UTC.
    rpc.mockResolvedValue({ data: { format: "moodbow-export", format_version: 1, exported_at: at, profile: { time_zone: "Not/AZone" } }, error: null });
    expect(await exportMyData()).toMatchObject({ date: "2026-10-02" });
  });

  it("an error is an error", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await exportMyData()).toEqual({ status: "error" });
  });

  // Coverage pass (UX): the export's other ways out.
  it("a lost session goes to sign-in, never an error file", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "not_authenticated" } });
    const thrown = (await exportMyData().catch((e) => e)) as Redirect;
    expect(thrown.args).toEqual({ href: "/sign-in", locale: "en" });
  });

  it("no data and no error: still an error, never an empty file", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    expect(await exportMyData()).toEqual({ status: "error" });
  });

  it("no Supabase client (a build without the env): an error, nothing asked", async () => {
    noClient = true;
    expect(await exportMyData()).toEqual({ status: "error" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("no exported_at, or a time zone that isn't a string: the JSON still comes back, the day is blank or UTC", async () => {
    rpc.mockResolvedValue({ data: { format: "moodbow-export", format_version: 1 }, error: null });
    expect(await exportMyData()).toMatchObject({ status: "ok", date: "" });
    rpc.mockResolvedValue({ data: { format: "moodbow-export", format_version: 1, exported_at: "2026-10-02T23:30:00Z", profile: { time_zone: 7 } }, error: null });
    expect(await exportMyData()).toMatchObject({ status: "ok", date: "2026-10-02" });
  });
});

describe("signOut (Me → Sign out: this browser only)", () => {
  it("signs out locally and goes to sign-in", async () => {
    const thrown = (await signOutAction().catch((e) => e)) as Redirect;
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(thrown.args).toEqual({ href: "/sign-in", locale: "en" });
  });

  it("no Supabase client: still goes to sign-in", async () => {
    noClient = true;
    const thrown = (await signOutAction().catch((e) => e)) as Redirect;
    expect(signOut).not.toHaveBeenCalled();
    expect(thrown.args.href).toBe("/sign-in");
  });
});

describe("deleteMyAccount", () => {
  it("needs DELETE typed: anything else never reaches the RPC", async () => {
    for (const word of ["", "DELET", "SUPPRIMER"]) expect(await deleteMyAccount(idle, confirm(word))).toEqual({ status: "error", error: "confirm" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("deletes, signs this browser out, wipes this user's local copies (decision 85), and says so on sign-in", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    const thrown = (await deleteMyAccount(idle, confirm(" DELETE ")).catch((e) => e)) as Redirect;
    expect(rpc).toHaveBeenCalledWith("delete_my_account");
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(setCookie).toHaveBeenCalledWith("mb_wipe", UID, expect.objectContaining({ maxAge: 60, httpOnly: false }));
    expect(thrown.args).toEqual({ href: "/sign-in?signed_out=deleted", locale: "en" });
  });

  it("a sign-out refused after the delete still finishes", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    signOut.mockRejectedValue(new Error("user_not_found"));
    const thrown = (await deleteMyAccount(idle, confirm("DELETE")).catch((e) => e)) as Redirect;
    expect(thrown.args.href).toBe("/sign-in?signed_out=deleted");
  });

  it("the RPC fails: nothing is cleared, the generic error", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await deleteMyAccount(idle, confirm("DELETE"))).toEqual({ status: "error", error: "generic" });
    expect(signOut).not.toHaveBeenCalled();
    expect(setCookie).not.toHaveBeenCalled();
  });

  it("an Auth outage is the generic error, never a sign-out", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { name: "AuthRetryableFetchError" } });
    expect(await deleteMyAccount(idle, confirm("DELETE"))).toEqual({ status: "error", error: "generic" });
    expect(rpc).not.toHaveBeenCalled();
  });

  // Coverage pass (UX): nothing is deleted on any of these.
  it("signed out already (no user, not an outage): to sign-in, nothing deleted or wiped", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { name: "AuthSessionMissingError" } });
    const thrown = (await deleteMyAccount(idle, confirm("DELETE")).catch((e) => e)) as Redirect;
    expect(thrown.args).toEqual({ href: "/sign-in", locale: "en" });
    expect(rpc).not.toHaveBeenCalled();
    expect(setCookie).not.toHaveBeenCalled();
  });

  it("no Supabase client: the generic error, nothing deleted", async () => {
    noClient = true;
    expect(await deleteMyAccount(idle, confirm("DELETE"))).toEqual({ status: "error", error: "generic" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("no confirm field at all: the confirm error", async () => {
    expect(await deleteMyAccount(idle, new FormData())).toEqual({ status: "error", error: "confirm" });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("saveReminder", () => {
  const reminder = (on: string, time: string) => {
    const f = new FormData();
    f.set("reminder_on", on);
    f.set("reminder_time", time);
    return f;
  };

  it("saves on/off and the time with update_settings", async () => {
    rpc.mockResolvedValue({ data: {}, error: null });
    expect(await saveReminder(idle, reminder("true", "07:30"))).toEqual({ status: "saved", on: true, time: "07:30" });
    expect(rpc).toHaveBeenCalledWith("update_settings", { p_reminder_on: true, p_reminder_time: "07:30" });
    expect(await saveReminder(idle, reminder("false", "21:00"))).toEqual({ status: "saved", on: false, time: "21:00" });
  });

  it("a malformed time never reaches the RPC; a failure is an error", async () => {
    expect(await saveReminder(idle, reminder("true", "25:00"))).toMatchObject({ status: "error" });
    expect(await saveReminder(idle, reminder("true", "7:30"))).toMatchObject({ status: "error" });
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await saveReminder(idle, reminder("true", "07:30"))).toEqual({ status: "error", on: true, time: "07:30" });
  });
});

describe("Me → AI actions (M9; reflect.md, Me → AI)", () => {
  const AI = { kind: "ai", version: POLICY_VERSIONS.ai, locale: "en" };
  const SHEET = { version: POLICY_VERSIONS.ai };
  // get_me as the server reads it again on On: AI shown or not, and the consent the account has. Always with
  // this build's AI flag (moodbow-app 044: p_client_ai 1; readMe.test has its fallback).
  const account = (me: { ai_available: boolean; consents?: object }) =>
    rpc.mockImplementation(async (name: string) => (name === "get_me" ? { data: { consents: {}, ...me }, error: null } : { data: null, error: null }));

  it("on from the sheet (UX, 23 Nov, the AI go-live): AI shown, the confirm at this build's version → the consent, then the setting", async () => {
    expect(POLICY_VERSIONS.ai).toBe("2026-12-01");
    account({ ai_available: true });
    expect(await setAiEnabled(true, SHEET)).toEqual({ ok: true });
    expect(rpc.mock.calls).toEqual([
      ["get_me", { p_client_ai: 1 }],
      ["record_consents", { p_items: [{ ...AI, granted: true }] }],
      ["update_settings", { p_ai_enabled: true }],
    ]);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("on without the sheet's confirm, or with a stale version, and no current consent: nothing recorded, nothing set", async () => {
    for (const confirm of [undefined, null, {}, { version: "2026-10-02" }, { version: 20261201 }]) {
      rpc.mockReset();
      account({ ai_available: true, consents: { ai: { version: "2026-10-02", granted: true } } });
      expect(await setAiEnabled(true, confirm as never), JSON.stringify(confirm)).toEqual({ ok: false, aiEnabled: false });
      expect(rpc.mock.calls).toEqual([["get_me", { p_client_ai: 1 }]]);
    }
  });

  it("on where AI isn't shown for this account (the global switch off): refused even with the sheet's confirm", async () => {
    account({ ai_available: false });
    expect(await setAiEnabled(true, SHEET)).toEqual({ ok: false, aiEnabled: false });
    expect(rpc.mock.calls).toEqual([["get_me", { p_client_ai: 1 }]]);
    rpc.mockReset();
    rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await setAiEnabled(true, SHEET)).toEqual({ ok: false, aiEnabled: false });
    expect(rpc.mock.calls).toEqual([["get_me", { p_client_ai: 1 }]]);
  });

  it("on with a consent already current (an Off whose withdrawal didn't go through): the setting only, no new consent row", async () => {
    account({ ai_available: true, consents: { ai: { version: POLICY_VERSIONS.ai, granted: true } } });
    expect(await setAiEnabled(true)).toEqual({ ok: true });
    expect(rpc.mock.calls).toEqual([["get_me", { p_client_ai: 1 }], ["update_settings", { p_ai_enabled: true }]]);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("off: the setting first, then the recorded withdrawal", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    expect(await setAiEnabled(false)).toEqual({ ok: true });
    expect(rpc.mock.calls).toEqual([
      ["update_settings", { p_ai_enabled: false }],
      ["record_consents", { p_items: [{ ...AI, granted: false }] }],
    ]);
  });

  it("on: a failed step stops there; AI stays off; a lost session goes to sign-in", async () => {
    rpc.mockResolvedValueOnce({ data: { ai_available: true, consents: {} }, error: null }).mockResolvedValueOnce({ data: null, error: { message: "boom" } });
    expect(await setAiEnabled(true, SHEET)).toEqual({ ok: false, aiEnabled: false });
    expect(rpc.mock.calls.map((c) => c[0])).toEqual(["get_me", "record_consents"]);
    rpc.mockResolvedValueOnce({ data: null, error: { message: "not_authenticated" } });
    await expect(saveTone("brief")).rejects.toBeInstanceOf(Redirect);
  });

  it("off: switching off failed → still on; only the withdrawal failed → off, withdrawal pending; the retry records only it (reviewer #33)", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "boom" } });
    expect(await setAiEnabled(false)).toEqual({ ok: false, aiEnabled: true });
    expect(changed).not.toHaveBeenCalled();
    rpc.mockReset();
    rpc.mockResolvedValueOnce({ data: null, error: null }).mockResolvedValueOnce({ data: null, error: { message: "boom" } });
    expect(await setAiEnabled(false)).toEqual({ ok: false, aiEnabled: false, pending: "withdrawal" });
    // Off already counts for Bo's row and button.
    expect(changed).toHaveBeenCalledTimes(1);
    rpc.mockReset();
    rpc.mockResolvedValue({ data: null, error: null });
    expect(await recordAiWithdrawal()).toEqual({ ok: true });
    expect(rpc.mock.calls).toEqual([["record_consents", { p_items: [{ ...AI, granted: false }] }]]);
  });

  it("tone and focus: only known values reach the database", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    expect(await saveTone("brief")).toEqual({ ok: true });
    expect(rpc).toHaveBeenLastCalledWith("update_settings", { p_tone: "brief" });
    expect(await saveFocusAreas(["sleep", "self_esteem"])).toEqual({ ok: true });
    expect(rpc).toHaveBeenLastCalledWith("update_settings", { p_focus_areas: ["sleep", "self_esteem"] });
    rpc.mockClear();
    expect(await saveTone("shouty")).toEqual({ ok: false });
    expect(await saveFocusAreas(["sleep", "money"])).toEqual({ ok: false });
    expect(await setAiEnabled("yes" as unknown as boolean)).toMatchObject({ ok: false });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("saveRegion (Me → Language & region)", () => {
  it("one field per call through update_profile; only valid values reach the database", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    expect(await saveRegion("country", "TH")).toEqual({ ok: true });
    expect(rpc).toHaveBeenLastCalledWith("update_profile", { p_country: "TH" });
    expect(await saveRegion("country", "")).toEqual({ ok: true });
    expect(rpc).toHaveBeenLastCalledWith("update_profile", { p_country: "" });
    expect(await saveRegion("time_zone", "Asia/Bangkok")).toEqual({ ok: true });
    expect(rpc).toHaveBeenLastCalledWith("update_profile", { p_time_zone: "Asia/Bangkok" });
    expect(await saveRegion("locale", "en")).toEqual({ ok: true });
    expect(rpc).toHaveBeenLastCalledWith("update_profile", { p_locale: "en" });
    // send-email reads this, as in the app.
    expect(updateUser).toHaveBeenLastCalledWith({ data: { locale: "en" } });
    rpc.mockClear();
    // A language that isn't offered: Italian (German is offered from 1.4.0, Vitor 20 Nov).
    for (const [field, value] of [["country", "XX"], ["country", "th"], ["time_zone", "../x"], ["locale", "it"], ["nope", "x"]] as const) {
      expect(await saveRegion(field as "country", value), `${field}=${value}`).toEqual({ ok: false });
    }
    expect(rpc).not.toHaveBeenCalled();
  });

  it("the database says no (invalid_time_zone): the error; a lost session: sign in", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "invalid_time_zone" } });
    expect(await saveRegion("time_zone", "Mars/Olympus")).toEqual({ ok: false });
    rpc.mockResolvedValueOnce({ data: null, error: { message: "not_authenticated" } });
    await expect(saveRegion("country", "TH")).rejects.toBeInstanceOf(Redirect);
  });
});
