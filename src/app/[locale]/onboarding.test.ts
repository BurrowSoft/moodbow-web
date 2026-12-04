// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { withLanguage } from "@/lib/legalVersions";
import { CONSENT_COOKIE, grantedAtConsent } from "@/lib/onboardingConsent";
import { onboardingStep } from "@/lib/journal/me";
import { CONSENT_TEXT, oneTickItems, POLICY_VERSIONS } from "@/lib/legalVersions";

// W0 part 2: the onboarding actions with mocked Supabase, cookies and
// next-intl redirects.
const auth = { getUser: vi.fn(), signUp: vi.fn(), signInWithPassword: vi.fn(), resend: vi.fn() };
const rpc = vi.fn();
let configured = true;
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => (configured ? { auth, rpc } : null) }));

const jar = new Map<string, { value: string; options?: Record<string, unknown> }>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)!.value } : undefined),
    set: (name: string, value: string, options?: Record<string, unknown>) => jar.set(name, { value, options }),
    delete: (name: string) => jar.delete(name),
  }),
}));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
const revalidatePath = vi.fn();
vi.mock("next/cache", () => ({ revalidatePath }));
class Redirect {
  constructor(public args: { href: unknown; locale: string }) {}
}
vi.mock("@/i18n/navigation", () => ({
  redirect: (args: Redirect["args"]) => {
    throw new Redirect(args);
  },
}));

// Whatever "ai-live" says, Consent and Create account never grant AI (it's asked only in Me → AI).
let aiGate: "live" | "draft" | "hidden" = "hidden";
// The one tick (1.4.4 A1): off unless a test turns it on, so the three-box path stays tested until the cleanup PR.
let oneTickGate: "live" | "draft" | "hidden" = "hidden";
vi.mock("@/lib/conditions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/conditions")>()),
  pageGate: (id: string) => (id === "ai-live" ? aiGate : id === "one-tick-live" ? oneTickGate : "live"),
}));

const { giveConsent } = await import("./consent/actions");
const { signUpFlow } = await import("./sign-up/actions");
const { completeSetup } = await import("./setup/actions");

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const redirected = async (p: Promise<unknown>) => {
  try {
    return { state: await p };
  } catch (e) {
    if (e instanceof Redirect) return { redirect: e.args.href };
    throw e;
  }
};
const idle = { status: "idle" } as const;
const signedOut = () => auth.getUser.mockResolvedValue({ data: { user: null } });
const signedIn = () => auth.getUser.mockResolvedValue({ data: { user: { id: "u" } } });
const me = (consents: Record<string, unknown>, has = false, onboarded: string | null = null) =>
  rpc.mockImplementation(async (name: string) =>
    name === "get_me" ? { data: { consents, has_required_consents: has, profile: { onboarded_at: onboarded }, today: "2026-10-02" }, error: null } : { data: {}, error: null },
  );

beforeEach(() => {
  configured = true;
  jar.clear();
  rpc.mockReset();
  aiGate = "hidden";
  oneTickGate = "hidden";
  for (const fn of Object.values(auth)) fn.mockReset();
});

describe("grantedAtConsent", () => {
  it("the required three, never AI (asked only in Me → AI; UX, 23 Nov, the AI go-live)", () => {
    expect(grantedAtConsent().map((i) => i.kind)).toEqual(["privacy", "terms", "health_data"]);
    expect(grantedAtConsent().every((i) => i.version === POLICY_VERSIONS[i.kind] && i.granted)).toBe(true);
  });
});

describe("onboardingStep", () => {
  const current = Object.fromEntries(
    (Object.keys(POLICY_VERSIONS) as (keyof typeof POLICY_VERSIONS)[]).map((k) => [k, { version: POLICY_VERSIONS[k], granted: true }]),
  );
  it("consent first, then setup, then the journal", () => {
    expect(onboardingStep({ consents: {}, profile: { onboarded_at: "x" } as never })).toBe("consent");
    expect(onboardingStep({ consents: current, profile: { onboarded_at: null } as never })).toBe("setup");
    expect(onboardingStep({ consents: current, profile: { onboarded_at: "2026-10-02" } as never })).toBe("journal");
  });

  it("an older accepted version (fine for the DB) still sends the web user to Consent", () => {
    const old = { ...current, privacy: { version: "2025-01-01", granted: true } };
    expect(onboardingStep({ consents: old, profile: { onboarded_at: "x" } as never })).toBe("consent");
    const withdrawn = { ...current, health_data: { version: POLICY_VERSIONS.health_data, granted: false } };
    expect(onboardingStep({ consents: withdrawn, profile: { onboarded_at: "x" } as never })).toBe("consent");
    // AI is optional: missing AI consent doesn't block.
    const { ai: _ai, ...noAi } = current;
    expect(onboardingStep({ consents: noAi, profile: { onboarded_at: "x" } as never })).toBe("journal");
  });
});

describe("giveConsent: no AI consent here (UX, 23 Nov, the AI go-live: only in Me → AI, as the app)", () => {
  it("signed in, AI shown, an AI field posted: the required consents only, never an AI grant", async () => {
    signedIn();
    aiGate = "live";
    me({ age_18: { version: "1", granted: true } });
    await redirected(giveConsent(idle, form({ privacy: "on", health: "on", ai: "on" })));
    expect(rpc).toHaveBeenCalledWith("record_consents", { p_items: withLanguage(grantedAtConsent(), "en") });
    const items = rpc.mock.calls.find((c) => c[0] === "record_consents")![1].p_items;
    expect(items.map((i: { kind: string }) => i.kind)).not.toContain("ai");
  });
});

describe("giveConsent", () => {
  it("both required boxes, checked again on the server", async () => {
    signedOut();
    expect(await giveConsent(idle, form({ privacy: "on" }))).toMatchObject({ status: "error", error: "required" });
    expect(await giveConsent(idle, form({ health: "on" }))).toMatchObject({ status: "error", error: "required" });
    expect(jar.size).toBe(0);
  });

  it("signed out: straight to Create account, where the boxes are now (1.3 §6); no cookie, nothing recorded", async () => {
    signedOut();
    aiGate = "draft";
    expect(await redirected(giveConsent(idle, form({ privacy: "on", health: "on", ai: "on" })))).toEqual({ redirect: "/sign-up" });
    expect(jar.size).toBe(0);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("Auth didn't answer: the generic error, never the new-account cookie + sign-up (reviewer #18 sweep)", async () => {
    auth.getUser.mockResolvedValue({ data: { user: null }, error: { name: "AuthRetryableFetchError", status: 0 } });
    expect(await giveConsent(idle, form({ privacy: "on", health: "on" }))).toEqual({ status: "error", error: "generic" });
    expect(jar.size).toBe(0);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("works without Supabase config for the signed-out path", async () => {
    configured = false;
    expect(await redirected(giveConsent(idle, form({ privacy: "on", health: "on" })))).toEqual({ redirect: "/sign-up" });
  });

  it("signed in: record_consents (adds 18+ only when missing), then /app", async () => {
    signedIn();
    me({ age_18: { version: "1", granted: true } });
    expect(await redirected(giveConsent(idle, form({ privacy: "on", health: "on" })))).toEqual({ redirect: "/app" });
    expect(rpc).toHaveBeenCalledWith("record_consents", { p_items: withLanguage(grantedAtConsent(), "en") });

    rpc.mockReset();
    me({});
    expect(await giveConsent(idle, form({ privacy: "on", health: "on" }))).toMatchObject({ status: "error", error: "age" });
    expect(await redirected(giveConsent(idle, form({ privacy: "on", health: "on", age: "on" })))).toEqual({ redirect: "/app" });
    const items = rpc.mock.calls.find((c) => c[0] === "record_consents")![1].p_items;
    expect(items.map((i: { kind: string }) => i.kind)).toEqual(["privacy", "terms", "health_data", "age_18"]);
  });
});

// 1.4.4 A1 (decision 269), behind one-tick-live: one box (health data), and the button agrees to the Terms, the Privacy
// Policy and 18+. All four recorded at the unchanged versions (nobody is asked again), each with "text" (050).
describe("the one tick (one-tick-live)", () => {
  const oneTick = (kinds: string[]) => oneTickItems().filter((i) => kinds.includes(i.kind));
  const all = withLanguage(oneTick(["privacy", "terms", "health_data", "age_18"]), "en");

  it("the items: the four kinds at today's versions, each with the screen's wording, never AI", () => {
    expect(CONSENT_TEXT).toBe("one-tick-2026-12");
    expect(oneTickItems()).toEqual(
      (["privacy", "terms", "health_data", "age_18"] as const).map((kind) => ({ kind, version: POLICY_VERSIONS[kind], granted: true, text: "one-tick-2026-12" })),
    );
  });

  for (const gate of ["live", "draft"] as const) {
    it(`Create account (${gate}): only the health box is required; all four recorded with "text"`, async () => {
      oneTickGate = gate;
      auth.signUp.mockResolvedValue({ data: { user: { identities: [{}] }, session: null }, error: null });
      const valid = { email: "new@example.invalid", password: "secret-123", time_zone: "Asia/Bangkok", intent: "signup" };
      expect(await signUpFlow(idle, form(valid))).toMatchObject({ status: "error", error: "consentRequired", email: "new@example.invalid" });
      // The old boxes don't stand in for the tick.
      expect(await signUpFlow(idle, form({ ...valid, privacy: "on", age: "on" }))).toMatchObject({ status: "error", error: "consentRequired" });
      expect(auth.signUp).not.toHaveBeenCalled();
      expect(await signUpFlow(idle, form({ ...valid, health: "on", ai: "on" }))).toEqual({ status: "checkEmail", email: "new@example.invalid" });
      expect(auth.signUp.mock.calls[0][0].options.data.consents).toEqual(all);
    });

    it(`Consent (${gate}), signed in: only the health box; all four with "text", 18+ too, as the app's screen`, async () => {
      oneTickGate = gate;
      signedIn();
      me({ age_18: { version: "1", granted: true } });
      expect(await giveConsent(idle, form({ privacy: "on", age: "on" }))).toEqual({ status: "error", error: "required" });
      expect(rpc).not.toHaveBeenCalled();
      expect(await redirected(giveConsent(idle, form({ health: "on", ai: "on" })))).toEqual({ redirect: "/app" });
      expect(rpc).toHaveBeenCalledWith("record_consents", { p_items: all });
      expect(rpc.mock.calls.map((c) => c[0])).toEqual(["record_consents"]);
    });
  }

  it("Consent: a server error is the generic error (Continue stays, to try again)", async () => {
    oneTickGate = "draft";
    signedIn();
    rpc.mockResolvedValue({ data: null, error: { message: "x" } });
    expect(await giveConsent(idle, form({ health: "on" }))).toEqual({ status: "error", error: "generic" });
  });

  it("off (hidden): no \"text\" anywhere, as before", async () => {
    auth.signUp.mockResolvedValue({ data: { user: { identities: [{}] }, session: null }, error: null });
    await signUpFlow(idle, form({ email: "new@example.invalid", password: "secret-123", privacy: "on", health: "on", age: "on", intent: "signup" }));
    expect(auth.signUp.mock.calls[0][0].options.data.consents.some((c: object) => "text" in c)).toBe(false);
    signedIn();
    me({});
    await redirected(giveConsent(idle, form({ privacy: "on", health: "on", age: "on" })));
    const items = rpc.mock.calls.find((c) => c[0] === "record_consents")![1].p_items;
    expect(items.some((c: object) => "text" in c)).toBe(false);
  });
});

describe("signUpFlow", () => {
  const withConsent = () => jar.set(CONSENT_COOKIE, { value: "leftover" });
  const valid = { email: " New@Example.invalid ", password: "secret-123", privacy: "on", health: "on", age: "on", time_zone: "Asia/Bangkok", intent: "signup" };

  it("validates email, password length and 18+", async () => {
    withConsent();
    expect(await signUpFlow(idle, form({ ...valid, email: "x" }))).toMatchObject({ status: "error", error: "emailInvalid" });
    expect(await signUpFlow(idle, form({ ...valid, password: "1234567" }))).toMatchObject({ status: "error", error: "passwordShort" });
    const { age: _age, ...noAge } = valid;
    expect(await signUpFlow(idle, form(noAge))).toMatchObject({ status: "error", error: "ageRequired" });
    expect(auth.signUp).not.toHaveBeenCalled();
  });

  it("the consent boxes, each checked on the server whatever the browser sent: no account without them", async () => {
    const { privacy: _p, ...noPrivacy } = valid;
    const { health: _h, ...noHealth } = valid;
    expect(await signUpFlow(idle, form(noPrivacy))).toMatchObject({ status: "error", error: "consentRequired" });
    expect(await signUpFlow(idle, form(noHealth))).toMatchObject({ status: "error", error: "consentRequired" });
    expect(auth.signUp).not.toHaveBeenCalled();
  });

  it("no AI box any more: an AI field in the POST grants nothing, whatever this build shows (UX, 23 Nov, the AI go-live)", async () => {
    auth.signUp.mockResolvedValue({ data: { user: { identities: [{}] }, session: null }, error: null });
    for (const gate of ["live", "draft", "hidden"] as const) {
      aiGate = gate;
      await signUpFlow(idle, form({ ...valid, ai: "on" }));
    }
    for (const call of auth.signUp.mock.calls) expect(call[0].options.data.consents.map((c: { kind: string }) => c.kind)).toEqual(["privacy", "terms", "health_data", "age_18"]);
    expect(auth.signUp).toHaveBeenCalledTimes(3);
  });

  it("signs up with the consents (+ 18+), locale and time zone in metadata, then Check email", async () => {
    withConsent();
    auth.signUp.mockResolvedValue({ data: { user: { identities: [{}] }, session: null }, error: null });
    expect(await signUpFlow(idle, form(valid))).toEqual({ status: "checkEmail", email: "new@example.invalid" });
    const arg = auth.signUp.mock.calls[0][0];
    expect(arg.email).toBe("new@example.invalid");
    expect(arg.options.data.locale).toBe("en");
    expect(arg.options.data.time_zone).toBe("Asia/Bangkok");
    expect(arg.options.data.consents.map((c: { kind: string }) => c.kind)).toEqual(["privacy", "terms", "health_data", "age_18"]);
    expect(arg.options.data).not.toHaveProperty("country");
    // Each with this build's version, as Consent records them (POLICY_VERSIONS), and the language
    // they were given in (locale, stored by the app's 020 in consents.locale).
    expect(arg.options.data.consents.slice(0, 3)).toEqual(withLanguage(grantedAtConsent(), "en"));
    expect(arg.options.data.consents.every((c: { locale?: string }) => c.locale === "en")).toBe(true);
  });

  it("a bad time zone is sent as null (the DB falls back to UTC)", async () => {
    withConsent();
    auth.signUp.mockResolvedValue({ data: { user: { identities: [{}] }, session: null }, error: null });
    await signUpFlow(idle, form({ ...valid, time_zone: "<script>" }));
    expect(auth.signUp.mock.calls[0][0].options.data.time_zone).toBeNull();
  });

  it("an existing address: Supabase's empty-identities answer and error codes → emailTaken", async () => {
    withConsent();
    auth.signUp.mockResolvedValue({ data: { user: { identities: [] }, session: null }, error: null });
    expect(await signUpFlow(idle, form(valid))).toMatchObject({ status: "error", error: "emailTaken" });
    auth.signUp.mockResolvedValue({ data: {}, error: { code: "user_already_exists" } });
    expect(await signUpFlow(idle, form(valid))).toMatchObject({ status: "error", error: "emailTaken" });
    auth.signUp.mockResolvedValue({ data: {}, error: { code: "weak_password" } });
    expect(await signUpFlow(idle, form(valid))).toMatchObject({ status: "error", error: "passwordShort" });
  });

  it("I've confirmed my email: signs in with the in-memory password → Today (Setup after first use; an old cookie cleared), or says not confirmed yet", async () => {
    jar.set(CONSENT_COOKIE, { value: "leftover" });
    const check = { status: "checkEmail", email: "new@example.invalid" } as const;
    auth.signInWithPassword.mockResolvedValue({ error: { code: "email_not_confirmed" } });
    expect(await signUpFlow(check, form({ intent: "confirmed", password: "secret-123" }))).toEqual({ ...check, notice: "notConfirmed" });
    expect(jar.has(CONSENT_COOKIE)).toBe(true);
    auth.signInWithPassword.mockResolvedValue({ error: null });
    expect(await redirected(signUpFlow(check, form({ intent: "confirmed", password: "secret-123" })))).toEqual({ redirect: "/app" });
    expect(auth.signInWithPassword).toHaveBeenLastCalledWith({ email: "new@example.invalid", password: "secret-123" });
    expect(jar.has(CONSENT_COOKIE)).toBe(false);
  });

  it("Send it again: resent, or the rate-limit copy", async () => {
    const check = { status: "checkEmail", email: "new@example.invalid" } as const;
    auth.resend.mockResolvedValue({ error: null });
    expect(await signUpFlow(check, form({ intent: "resend" }))).toEqual({ ...check, notice: "resent" });
    auth.resend.mockResolvedValue({ error: { code: "over_email_send_rate_limit", status: 429 } });
    expect(await signUpFlow(check, form({ intent: "resend" }))).toEqual({ ...check, notice: "rateLimited" });
  });
});

// Coverage pass (UX): the rest of Supabase's answers, and each step without
// Supabase or out of order.
describe("signUpFlow: every other answer", () => {
  const withConsent = () => jar.set(CONSENT_COOKIE, { value: "leftover" });
  const valid = { email: "new@example.invalid", password: "secret-123", privacy: "on", health: "on", age: "on", time_zone: "Asia/Bangkok", intent: "signup" };
  const check = { status: "checkEmail", email: "new@example.invalid" } as const;

  it("Supabase's codes: email_exists → emailTaken, email_address_invalid → emailInvalid, anything else → generic (the email and 18+ kept)", async () => {
    withConsent();
    auth.signUp.mockResolvedValue({ data: {}, error: { code: "email_exists" } });
    expect(await signUpFlow(idle, form(valid))).toMatchObject({ status: "error", error: "emailTaken" });
    auth.signUp.mockResolvedValue({ data: {}, error: { code: "email_address_invalid" } });
    expect(await signUpFlow(idle, form(valid))).toMatchObject({ status: "error", error: "emailInvalid" });
    auth.signUp.mockResolvedValue({ data: {}, error: { code: "unexpected_failure", status: 500 } });
    expect(await signUpFlow(idle, form(valid))).toEqual({ status: "error", error: "generic", email: "new@example.invalid", age: true });
  });

  it("too many tries (429, or an over_* code): rateLimited, as Send it again says it (UX), the email and 18+ kept", async () => {
    withConsent();
    for (const error of [{ code: "over_request_rate_limit", status: 429 }, { code: "over_email_send_rate_limit" }, { status: 429 }]) {
      auth.signUp.mockResolvedValue({ data: {}, error });
      expect(await signUpFlow(idle, form(valid))).toEqual({ status: "error", error: "rateLimited", email: "new@example.invalid", age: true });
    }
  });

  it("no confirmation needed on the project (a session at once): an old consent cookie goes and it's Today", async () => {
    withConsent();
    auth.signUp.mockResolvedValue({ data: { user: { identities: [{}] }, session: { access_token: "x" } }, error: null });
    expect(await redirected(signUpFlow(idle, form(valid)))).toEqual({ redirect: "/app" });
    expect(jar.has(CONSENT_COOKIE)).toBe(false);
  });

  it("the password's length counts characters as people see them, not UTF-16 units", async () => {
    withConsent();
    // 4 emoji are 8 UTF-16 units but 4 characters: too short.
    expect(await signUpFlow(idle, form({ ...valid, password: "😀😀😀😀" }))).toMatchObject({ error: "passwordShort" });
    expect(auth.signUp).not.toHaveBeenCalled();
  });

  it("no Supabase client: the generic error for sign-up, a generic notice for confirm and resend; nothing sent", async () => {
    withConsent();
    configured = false;
    expect(await signUpFlow(idle, form(valid))).toMatchObject({ status: "error", error: "generic" });
    expect(await signUpFlow(check, form({ intent: "confirmed", password: "secret-123" }))).toEqual({ ...check, notice: "generic" });
    expect(await signUpFlow(check, form({ intent: "resend" }))).toEqual({ ...check, notice: "generic" });
    expect(auth.signUp).not.toHaveBeenCalled();
  });

  it("confirm or resend before there's a Check email step: nothing happens, the state is unchanged", async () => {
    const error = { status: "error", error: "generic" } as const;
    expect(await signUpFlow(idle, form({ intent: "confirmed", password: "x" }))).toBe(idle);
    expect(await signUpFlow(error, form({ intent: "resend" }))).toBe(error);
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
    expect(auth.resend).not.toHaveBeenCalled();
  });

  it("confirm with another sign-in error, or a resend that fails another way: the generic notice", async () => {
    auth.signInWithPassword.mockResolvedValue({ error: { code: "invalid_credentials" } });
    expect(await signUpFlow(check, form({ intent: "confirmed", password: "wrong" }))).toEqual({ ...check, notice: "generic" });
    auth.resend.mockResolvedValue({ error: { code: "unexpected_failure", status: 500 } });
    expect(await signUpFlow(check, form({ intent: "resend" }))).toEqual({ ...check, notice: "generic" });
  });
});

describe("completeSetup", () => {
  it("makes the router forget where /app went, only when onboarding really finished", async () => {
    revalidatePath.mockClear();
    rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await completeSetup({ status: "idle" }, form({}))).toEqual({ status: "error" });
    expect(revalidatePath).not.toHaveBeenCalled();
    rpc.mockResolvedValue({ data: {}, error: null });
    await redirected(completeSetup({ status: "idle" }, form({})));
    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
  });

  it("saves the reminder and finishes onboarding → /app", async () => {
    rpc.mockResolvedValue({ data: {}, error: null });
    expect(await redirected(completeSetup({ status: "idle" }, form({ reminder_time: "07:30" })))).toEqual({ redirect: "/app" });
    expect(rpc).toHaveBeenCalledWith("complete_onboarding", { p_reminder_on: true, p_reminder_time: "07:30" });
    await redirected(completeSetup({ status: "idle" }, form({ reminder_off: "on", reminder_time: "bogus" })));
    expect(rpc).toHaveBeenLastCalledWith("complete_onboarding", { p_reminder_on: false, p_reminder_time: "21:00" });
  });

  it("with AI on: the tone and the chosen focus areas, known values only, each once", async () => {
    rpc.mockResolvedValue({ data: {}, error: null });
    const f = form({ tone: "direct", focus_shown: "1", reminder_time: "21:00" });
    for (const area of ["sleep", "work", "sleep", "bogus"]) f.append("focus", area);
    await redirected(completeSetup({ status: "idle" }, f));
    expect(rpc).toHaveBeenLastCalledWith("complete_onboarding", { p_tone: "direct", p_focus_areas: ["sleep", "work"], p_reminder_on: true, p_reminder_time: "21:00" });
    // The focus row shown with nothing chosen: saved as none.
    await redirected(completeSetup({ status: "idle" }, form({ tone: "brief", focus_shown: "1" })));
    expect(rpc).toHaveBeenLastCalledWith("complete_onboarding", { p_tone: "brief", p_focus_areas: [], p_reminder_on: true, p_reminder_time: "21:00" });
    // An unknown tone isn't sent (the RPC's default, Warm).
    await redirected(completeSetup({ status: "idle" }, form({ tone: "shouty" })));
    expect(rpc).toHaveBeenLastCalledWith("complete_onboarding", { p_reminder_on: true, p_reminder_time: "21:00" });
  });

  it("stale consents → Consent; other errors → the generic error", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "consent_required" } });
    expect(await redirected(completeSetup({ status: "idle" }, form({})))).toEqual({ redirect: "/consent" });
    rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await completeSetup({ status: "idle" }, form({}))).toEqual({ status: "error" });
  });
});

describe("errors keep what was typed (React resets the form after an action)", () => {
  it("sign-up echoes the email and the 18+ choice, never the password", async () => {
    jar.set(CONSENT_COOKIE, { value: "leftover" });
    const state = await signUpFlow(idle, form({ intent: "signup", email: "a@b.co", password: "short", age: "on" }));
    expect(state).toEqual({ status: "error", error: "passwordShort", email: "a@b.co", age: true });
    expect(JSON.stringify(state)).not.toContain("short\"");
  });
});
