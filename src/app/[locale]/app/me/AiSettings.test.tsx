import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en.json";
import aiPlan from "../../../../../content/contracts/ai-plan.json";
import { forgetAiOff } from "@/lib/journal/aiOff";
import { parsePlanState } from "@/lib/journal/aiPlan";
import { helpCardOpened, takeHelpCardMark } from "@/lib/safety/helpCardShown";

const setAiEnabled = vi.fn();
const saveTone = vi.fn();
const saveFocusAreas = vi.fn();
vi.mock("./actions", () => ({
  setAiEnabled: (...a: unknown[]) => setAiEnabled(...a),
  saveTone: (...a: unknown[]) => saveTone(...a),
  saveFocusAreas: (...a: unknown[]) => saveFocusAreas(...a),
}));
const { AiSettings } = await import("./AiSettings");
const { POLICY_VERSIONS } = await import("@/lib/legalVersions");
const m = messages.ai;

// Off goes as a request of its own (api/ai-off), never through Next's queue of server actions.
const fetchMock = vi.fn();
const answered = (body: unknown) => ({ json: async () => body });
const sent = () => fetchMock.mock.calls.map(([url, init]) => [url, JSON.parse((init as { body: string }).body)]);
const OFF = ["/api/ai-off", { locale: "en", withdrawalOnly: false }];
const WITHDRAWAL = ["/api/ai-off", { locale: "en", withdrawalOnly: true }];
// The next off stays out until it's answered here. Every one is, inside its test: what's out is kept for the whole tab.
const hold = () => {
  let finish!: (answer: unknown) => void;
  fetchMock.mockReturnValueOnce(new Promise((r) => (finish = r)));
  return (body: unknown) => act(async () => finish(answered(body)));
};

// consented: the account's AI consent is current (by default, exactly when AI is on).
const renderIt = (on = false, balance = 700, consented = on, locale = "en", uid = "u1") =>
  render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <AiSettings uid={uid} initial={{ on, tone: "warm", focus: ["sleep"] }} consented={consented} credits={{ balance }} />
    </NextIntlClientProvider>,
  );
const sheet = () => screen.queryByRole("dialog", { name: m.aiConfirmTitle });
const ready = () => waitFor(() => expect(screen.getByTestId("me-ai-on")).not.toHaveAttribute("aria-disabled", "true"));

beforeEach(() => {
  // A saved off is kept for the whole tab for a minute.
  forgetAiOff();
  for (const fn of [setAiEnabled, saveTone, saveFocusAreas]) fn.mockReset().mockResolvedValue({ ok: true });
  fetchMock.mockReset().mockImplementation(async () => answered({ ok: true }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Me → AI", () => {
  it("off: the switch, the consent text and the off hint; no tone or focus", () => {
    renderIt(false);
    expect(screen.getByTestId("me-ai-on")).not.toBeChecked();
    expect(screen.getByTestId("me-ai-consent")).toHaveTextContent(m.consentAiBody);
    expect(screen.getByTestId("me-ai-off")).toHaveTextContent(m.meAiOffHint);
    expect(screen.queryByTestId("me-ai-tone-warm")).toBeNull();
    // No credits product (14 Nov): no balance anywhere.
    expect(screen.queryByTestId("me-ai-credits")).toBeNull();
    expect(screen.getByTestId("me-ai-on").closest("section")?.textContent ?? "").not.toMatch(/credit/i);
  });

  it("turning it on without a current consent opens the sheet first (UX, 23 Nov, the AI go-live): its title names it, the consent text word for word describes it, focus starts on Not now; nothing is saved yet", () => {
    renderIt(false);
    fireEvent.click(screen.getByTestId("me-ai-on"));
    const dialog = sheet()!;
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveAccessibleDescription(m.consentAiBody);
    expect(screen.getByTestId("me-ai-sheet-not-now")).toHaveFocus();
    expect(screen.getByTestId("me-ai-sheet-not-now")).toHaveTextContent(m.aiConfirmNotNow);
    expect(screen.getByTestId("me-ai-sheet-turn-on")).toHaveTextContent(m.aiConfirmTurnOn);
    expect(setAiEnabled).not.toHaveBeenCalled();
    expect(screen.getByTestId("me-ai-on")).not.toBeChecked();
  });

  it("Not now, Escape or a tap outside: nothing saved, AI stays off, the sheet closes", () => {
    for (const close of [
      () => fireEvent.click(screen.getByTestId("me-ai-sheet-not-now")),
      () => fireEvent.keyDown(document, { key: "Escape" }),
      () => fireEvent.click(screen.getByTestId("me-ai-sheet-backdrop")),
    ]) {
      renderIt(false);
      fireEvent.click(screen.getByTestId("me-ai-on"));
      expect(sheet()).toBeInTheDocument();
      close();
      expect(sheet()).toBeNull();
      expect(screen.getByTestId("me-ai-on")).not.toBeChecked();
      cleanup();
    }
    expect(setAiEnabled).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a tap inside the sheet doesn't close it", () => {
    renderIt(false);
    fireEvent.click(screen.getByTestId("me-ai-on"));
    fireEvent.click(sheet()!);
    expect(sheet()).toBeInTheDocument();
  });

  it("with a consent already current (an Off whose withdrawal didn't go through): no sheet, On saves at once, with no confirm", async () => {
    renderIt(false, 700, true);
    fireEvent.click(screen.getByTestId("me-ai-on"));
    expect(sheet()).toBeNull();
    expect(setAiEnabled).toHaveBeenCalledWith(true);
    expect(setAiEnabled.mock.calls[0]).toHaveLength(1);
    expect(await screen.findByTestId("me-ai-tone-warm")).toBeChecked();
  });

  it("Turn on AI is the one control that saves, with the confirm at this build's version, and shows tone and focus", async () => {
    renderIt(false);
    fireEvent.click(screen.getByTestId("me-ai-on"));
    fireEvent.click(screen.getByTestId("me-ai-sheet-turn-on"));
    expect(sheet()).toBeNull();
    expect(setAiEnabled).toHaveBeenCalledWith(true, { version: POLICY_VERSIONS.ai });
    expect(await screen.findByTestId("me-ai-tone-warm")).toBeChecked();
    // Named by the tone, described by its hint (not one run-together name).
    expect(screen.getByTestId("me-ai-tone-warm")).toHaveAccessibleName(messages.ai.toneWarm);
    expect(screen.getByTestId("me-ai-tone-warm")).toHaveAccessibleDescription(messages.ai.toneWarmHint);
    expect(screen.getByTestId("me-ai-focus-sleep")).toHaveAttribute("aria-pressed", "true");
  });

  it("a failed switch goes back to what the account has; Try again resends it, with the sheet's confirm (decision 111)", async () => {
    setAiEnabled.mockResolvedValueOnce({ ok: false });
    renderIt(false);
    fireEvent.click(screen.getByTestId("me-ai-on"));
    fireEvent.click(screen.getByTestId("me-ai-sheet-turn-on"));
    expect(await screen.findByTestId("me-ai-error")).toHaveTextContent(messages.today.errGeneric);
    expect(screen.getByTestId("me-ai-on")).not.toBeChecked();
    fireEvent.click(screen.getByTestId("me-ai-retry"));
    await waitFor(() => expect(screen.getByTestId("me-ai-on")).toBeChecked());
    expect(setAiEnabled.mock.calls).toEqual([
      [true, { version: POLICY_VERSIONS.ai }],
      [true, { version: POLICY_VERSIONS.ai }],
    ]);
    expect(screen.queryByTestId("me-ai-error")).toBeNull();
  });

  it("a failed Turn on AI, then the sheet again and Not now (or Escape, or a tap outside): Try again is gone, nothing more is sent (UX, 25 Nov)", async () => {
    for (const close of [
      () => fireEvent.click(screen.getByTestId("me-ai-sheet-not-now")),
      () => fireEvent.keyDown(document, { key: "Escape" }),
      () => fireEvent.click(screen.getByTestId("me-ai-sheet-backdrop")),
    ]) {
      setAiEnabled.mockReset().mockResolvedValueOnce({ ok: false, aiEnabled: false }).mockResolvedValue({ ok: true });
      renderIt(false);
      fireEvent.click(screen.getByTestId("me-ai-on"));
      fireEvent.click(screen.getByTestId("me-ai-sheet-turn-on"));
      expect(await screen.findByTestId("me-ai-retry")).toBeInTheDocument();
      // The switch again: no consent yet, so the sheet, and this time no.
      fireEvent.click(screen.getByTestId("me-ai-on"));
      expect(sheet()).toBeInTheDocument();
      close();
      expect(sheet()).toBeNull();
      expect(screen.queryByTestId("me-ai-retry")).toBeNull();
      expect(screen.queryByTestId("me-ai-error")).toBeNull();
      expect(screen.getByTestId("me-ai-on")).not.toBeChecked();
      await act(async () => {});
      expect(setAiEnabled.mock.calls).toEqual([[true, { version: POLICY_VERSIONS.ai }]]);
      cleanup();
    }
  });

  it("a failed Turn on AI, then the sheet's Turn on AI again: one more call with the confirm, and the error is gone", async () => {
    setAiEnabled.mockResolvedValueOnce({ ok: false, aiEnabled: false });
    renderIt(false);
    fireEvent.click(screen.getByTestId("me-ai-on"));
    fireEvent.click(screen.getByTestId("me-ai-sheet-turn-on"));
    expect(await screen.findByTestId("me-ai-retry")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("me-ai-on"));
    fireEvent.click(screen.getByTestId("me-ai-sheet-turn-on"));
    await waitFor(() => expect(screen.getByTestId("me-ai-on")).toBeChecked());
    expect(setAiEnabled.mock.calls).toEqual([
      [true, { version: POLICY_VERSIONS.ai }],
      [true, { version: POLICY_VERSIONS.ai }],
    ]);
    expect(screen.queryByTestId("me-ai-retry")).toBeNull();
  });

  it("Off goes to api/ai-off with keepalive, so closing the tab doesn't lose it, and never as a server action; the next On asks again (the consent is no longer current)", async () => {
    renderIt(true);
    fireEvent.click(screen.getByTestId("me-ai-on"));
    expect(screen.getByTestId("me-ai-on")).not.toBeChecked();
    expect(sent()).toEqual([OFF]);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: "POST", keepalive: true });
    await ready();
    expect(screen.queryByTestId("me-ai-error")).toBeNull();
    fireEvent.click(screen.getByTestId("me-ai-on"));
    expect(sheet()).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(setAiEnabled).not.toHaveBeenCalled();
  });

  it("Off says the page's language, for the withdrawal's record", async () => {
    renderIt(true, 700, true, "pt-br");
    fireEvent.click(screen.getByTestId("me-ai-on"));
    expect(sent()).toEqual([["/api/ai-off", { locale: "pt-br", withdrawalOnly: false }]]);
    await ready();
  });

  it("off, and only the withdrawal failed: the switch stays off (the account is off); Try again records just the withdrawal (reviewer #33)", async () => {
    fetchMock.mockResolvedValueOnce(answered({ ok: false, aiEnabled: false, pending: "withdrawal" }));
    renderIt(true);
    fireEvent.click(screen.getByTestId("me-ai-on"));
    expect(await screen.findByTestId("me-ai-error")).toBeInTheDocument();
    expect(screen.getByTestId("me-ai-on")).not.toBeChecked();
    expect(screen.getByTestId("me-ai-off")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("me-ai-retry"));
    expect(sent()).toEqual([OFF, WITHDRAWAL]);
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: "POST", keepalive: true });
    await ready();
    expect(screen.queryByTestId("me-ai-error")).toBeNull();
    expect(screen.getByTestId("me-ai-on")).not.toBeChecked();
    expect(setAiEnabled).not.toHaveBeenCalled();
    // Recorded now: the next On asks.
    fireEvent.click(screen.getByTestId("me-ai-on"));
    expect(sheet()).toBeInTheDocument();
  });

  it("off, and switching off itself failed: back on (the account is still on); Try again sends off again", async () => {
    fetchMock.mockResolvedValueOnce(answered({ ok: false, aiEnabled: true }));
    renderIt(true);
    fireEvent.click(screen.getByTestId("me-ai-on"));
    expect(await screen.findByTestId("me-ai-error")).toBeInTheDocument();
    expect(screen.getByTestId("me-ai-on")).toBeChecked();
    fireEvent.click(screen.getByTestId("me-ai-retry"));
    expect(sent()).toEqual([OFF, OFF]);
    await ready();
    expect(screen.queryByTestId("me-ai-error")).toBeNull();
    expect(screen.getByTestId("me-ai-on")).not.toBeChecked();
  });

  it("off, and no answer that can be read (a dropped connection, a page instead of JSON, a refusal): back on, with the error", async () => {
    for (const fail of [
      () => fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch")),
      () => fetchMock.mockResolvedValueOnce({ json: async () => JSON.parse("<html>") }),
      () => fetchMock.mockResolvedValueOnce(answered({ ok: false })),
    ]) {
      fail();
      renderIt(true);
      fireEvent.click(screen.getByTestId("me-ai-on"));
      expect(await screen.findByTestId("me-ai-error")).toHaveTextContent(messages.today.errGeneric);
      expect(screen.getByTestId("me-ai-on")).toBeChecked();
      expect(screen.getByTestId("me-ai-retry")).toBeInTheDocument();
      cleanup();
    }
  });

  it("off, on, off pressed quickly: one at a time, so they can't reach the server in the wrong order; the switch keeps focus", async () => {
    const answer = hold();
    renderIt(true);
    const toggle = screen.getByTestId("me-ai-on");
    toggle.focus();
    for (let press = 0; press < 3; press++) fireEvent.click(toggle);
    expect(sent()).toEqual([OFF]);
    expect(setAiEnabled).not.toHaveBeenCalled();
    expect(sheet()).toBeNull();
    expect(toggle).not.toBeChecked();
    expect(toggle).toHaveAttribute("aria-disabled", "true");
    expect(toggle).toBeEnabled();
    expect(toggle).toHaveFocus();
    // Answered: now an on, through its sheet, and only after it the next off.
    await answer({ ok: true });
    fireEvent.click(toggle);
    fireEvent.click(screen.getByTestId("me-ai-sheet-turn-on"));
    fireEvent.click(toggle);
    expect(sent()).toEqual([OFF]);
    await ready();
    fireEvent.click(toggle);
    expect(sent()).toEqual([OFF, OFF]);
    expect(setAiEnabled.mock.calls).toEqual([[true, { version: POLICY_VERSIONS.ai }]]);
    const [on] = setAiEnabled.mock.invocationCallOrder;
    const [first, second] = fetchMock.mock.invocationCallOrder;
    expect(first).toBeLessThan(on);
    expect(on).toBeLessThan(second);
    await ready();
  });

  it("leaving Me doesn't stop an off that's out; back on Me, the switch says off and waits for its answer", async () => {
    for (const [body, on] of [[{ ok: true }, false], [{ ok: false, aiEnabled: true }, true]] as const) {
      forgetAiOff();
      fetchMock.mockClear();
      const answer = hold();
      renderIt(true);
      fireEvent.click(screen.getByTestId("me-ai-on"));
      cleanup();
      expect((fetchMock.mock.calls[0][1] as RequestInit).signal?.aborted).toBe(false);
      // Me read the account again before the off was saved: still on there.
      renderIt(true);
      const toggle = screen.getByTestId<HTMLInputElement>("me-ai-on");
      expect(toggle).not.toBeChecked();
      expect(toggle).toHaveAttribute("aria-disabled", "true");
      fireEvent.click(toggle);
      expect(sent()).toEqual([OFF]);
      await answer(body);
      expect(toggle.checked).toBe(on);
      expect(toggle).not.toHaveAttribute("aria-disabled", "true");
      expect(screen.queryAllByTestId("me-ai-error")).toHaveLength(on ? 1 : 0);
      expect(setAiEnabled).not.toHaveBeenCalled();
      cleanup();
    }
  });

  it("off, and the session is over: the switch goes back with the error and the page goes to sign-in, once an open help card is closed", async () => {
    const replace = vi.fn();
    vi.stubGlobal("location", { replace });
    fetchMock.mockResolvedValueOnce(answered({ ok: false, code: "signed_out" }));
    const close = helpCardOpened();
    renderIt(true, 700, true, "pt-br");
    fireEvent.click(screen.getByTestId("me-ai-on"));
    expect(await screen.findByTestId("me-ai-error")).toBeInTheDocument();
    expect(screen.getByTestId("me-ai-on")).toBeChecked();
    expect(replace).not.toHaveBeenCalled();
    await act(async () => close());
    expect(replace.mock.calls).toEqual([["/pt-br/sign-in?signed_out=session"]]);
  });

  it("the session is over with a help card open, and they leave Me before closing it: that page stays", async () => {
    const replace = vi.fn();
    vi.stubGlobal("location", { replace });
    fetchMock.mockResolvedValueOnce(answered({ ok: false, code: "signed_out" }));
    const close = helpCardOpened();
    renderIt(true);
    fireEvent.click(screen.getByTestId("me-ai-on"));
    expect(await screen.findByTestId("me-ai-error")).toBeInTheDocument();
    cleanup();
    await act(async () => close());
    expect(replace).not.toHaveBeenCalled();
  });

  it.each([
    { body: { ok: true }, asks: true },
    { body: { ok: false, aiEnabled: false, pending: "withdrawal" }, asks: false },
  ])("an off answered while they were away: a Me read before it still says off ($body)", async ({ body, asks }) => {
    const answer = hold();
    renderIt(true);
    fireEvent.click(screen.getByTestId("me-ai-on"));
    cleanup();
    await answer(body);
    renderIt(true);
    const toggle = screen.getByTestId("me-ai-on");
    expect(toggle).not.toBeChecked();
    expect(toggle).not.toHaveAttribute("aria-disabled", "true");
    // Withdrawn: the next on asks. Not withdrawn: the consent is still current.
    fireEvent.click(toggle);
    expect(sheet() !== null).toBe(asks);
    await ready();
  });

  it("someone else signs in on this tab: their Me shows what their account has, whether the off before it is still out or saved", async () => {
    const answer = hold();
    renderIt(true);
    fireEvent.click(screen.getByTestId("me-ai-on"));
    cleanup();
    renderIt(true, 700, true, "en", "u2");
    expect(screen.getByTestId("me-ai-on")).toBeChecked();
    await answer({ ok: true });
    expect(screen.getByTestId("me-ai-on")).toBeChecked();
    cleanup();
    renderIt(true, 700, true, "en", "u2");
    expect(screen.getByTestId("me-ai-on")).toBeChecked();
    await ready();
  });

  it("the session is over, but they've left Me: that page stays, as it may hold unsaved words", async () => {
    const replace = vi.fn();
    vi.stubGlobal("location", { replace });
    const answer = hold();
    renderIt(true);
    fireEvent.click(screen.getByTestId("me-ai-on"));
    cleanup();
    await answer({ ok: false, code: "signed_out" });
    expect(replace).not.toHaveBeenCalled();
  });

  it("a server action's save that finds the session over: an open help card goes on at sign-in (keepHelpCard)", async () => {
    // The redirect is rethrown for Next: here it ends in React's own report.
    const report = vi.spyOn(console, "error").mockImplementation(() => {});
    const swallow = (e: Event) => e.preventDefault();
    window.addEventListener("error", swallow);
    const close = helpCardOpened();
    saveTone.mockRejectedValueOnce(Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/sign-in?signed_out=session;307;" }));
    renderIt(true);
    fireEvent.click(screen.getByTestId("me-ai-tone-brief"));
    await waitFor(() => expect(screen.queryByTestId("me-ai-on")).toBeNull());
    expect(window.sessionStorage.getItem("moodbow.help-open")).toBe("1");
    close();
    takeHelpCardMark();
    window.removeEventListener("error", swallow);
    report.mockRestore();
  });

  it("a thrown save (network off) also reverts", async () => {
    saveTone.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    renderIt(true);
    fireEvent.click(screen.getByTestId("me-ai-tone-brief"));
    expect(await screen.findByTestId("me-ai-retry")).toBeInTheDocument();
    expect(screen.getByTestId("me-ai-tone-warm")).toBeChecked();
  });

  it("tone saves on change; focus chips save the whole set in a fixed order", async () => {
    renderIt(true);
    // Input is ignored while a save is in flight: wait until it's done.
    const click = async (id: string) => {
      const el = screen.getByTestId(id);
      await waitFor(() => expect(el).not.toHaveAttribute("aria-disabled", "true"));
      fireEvent.click(el);
    };
    await click("me-ai-tone-direct");
    await waitFor(() => expect(saveTone).toHaveBeenCalledWith("direct"));
    await click("me-ai-focus-self_esteem");
    await waitFor(() => expect(saveFocusAreas).toHaveBeenLastCalledWith(["sleep", "self_esteem"]));
    await click("me-ai-focus-stress");
    await waitFor(() => expect(saveFocusAreas).toHaveBeenLastCalledWith(["sleep", "stress", "self_esteem"]));
    await click("me-ai-focus-sleep");
    await waitFor(() => expect(saveFocusAreas).toHaveBeenLastCalledWith(["stress", "self_esteem"]));
  });

  it("at 0 credits, the steady Lite state (creditsLiteNow), never creditsOut (decision 122)", () => {
    renderIt(true, 0);
    expect(screen.getByTestId("me-ai-lite")).toHaveTextContent(m.creditsLiteNow);
    expect(screen.getByTestId("me-ai-lite")).not.toHaveTextContent(m.creditsOut);
  });
});

describe("Me → AI: keyboard focus survives a save (a11y pass)", () => {
  it("the control in use stays enabled and focused while saving; input meanwhile is ignored", async () => {
    let finish!: (v: unknown) => void;
    saveTone.mockReturnValueOnce(new Promise((r) => (finish = r)));
    renderIt(true);
    const direct = screen.getByTestId("me-ai-tone-direct");
    direct.focus();
    fireEvent.click(direct);
    await waitFor(() => expect(direct).toHaveAttribute("aria-disabled", "true"));
    expect(direct).toBeEnabled();
    expect(direct).toHaveFocus();
    fireEvent.click(screen.getByTestId("me-ai-tone-brief"));
    expect(saveTone).toHaveBeenCalledTimes(1);
    await act(async () => finish({ ok: true }));
    expect(direct).not.toHaveAttribute("aria-disabled", "true");
    expect(direct).toBeChecked();
  });
});

// AI plans (specs/ai-plans.md §4): the week's counts in place of the Lite line while the plans are on.
describe("Me → AI with AI plans", () => {
  const plan = (name: keyof typeof aiPlan.states) => parsePlanState(aiPlan.states[name])!;
  const renderPlan = (p: ReturnType<typeof plan>) =>
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AiSettings uid="u1" initial={{ on: true, tone: "warm", focus: ["sleep"] }} consented credits={{ balance: 0 }} plan={p} />
      </NextIntlClientProvider>,
    );
  it("the counts, no Lite line; the credits only above 0", () => {
    renderPlan(plan("plus_thoughtful"));
    expect(screen.getByTestId("me-ai-plan-left")).toHaveTextContent(m.planLeft.replace("{left}", "17").replace("{total}", "21"));
    expect(screen.queryByTestId("me-ai-plan-credits")).toBeNull();
    expect(screen.queryByTestId("me-ai-lite")).toBeNull();
    cleanup();
    renderPlan(plan("pool_empty_with_credits"));
    expect(screen.getByTestId("me-ai-plan-credits")).toHaveTextContent(m.planCredits.replace("{balance}", "12"));
  });
  it("Me → AI shows the credits whenever there are some, reflections left or not", () => {
    renderPlan({ ...plan("basic"), credits: { balance: 12 } });
    expect(screen.getByTestId("me-ai-plan-left")).toHaveTextContent(m.planLeft.replace("{left}", "5").replace("{total}", "7"));
    expect(screen.getByTestId("me-ai-plan-credits")).toHaveTextContent(m.planCredits.replace("{balance}", "12"));
  });
});
