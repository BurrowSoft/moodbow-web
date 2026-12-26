import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SAVE_WAIT_MS } from "@/lib/ui/withTimeout";
import { forgetAiOff } from "./aiOff";
import messages from "@/messages/en.json";

// Every place that asks the AI, or turns it on, against Me's AI off that hasn't been answered yet.
const setAiEnabled = vi.fn();
vi.mock("@/app/[locale]/app/me/actions", () => ({ setAiEnabled: (...a: unknown[]) => setAiEnabled(...a), saveTone: vi.fn(), saveFocusAreas: vi.fn() }));
const reflectOnEntry = vi.fn();
vi.mock("@/app/[locale]/app/entries/reflectActions", () => ({ reflectOnEntry: (...a: unknown[]) => reflectOnEntry(...a), deleteReflection: vi.fn() }));
const requestWeeklyReport = vi.fn();
vi.mock("@/app/[locale]/app/insights/reportActions", () => ({ requestWeeklyReport: (...a: unknown[]) => requestWeeklyReport(...a), deleteWeeklyReport: vi.fn() }));
const giveBoConsent = vi.fn();
vi.mock("@/app/[locale]/app/bo/actions", () => ({ giveBoConsent: () => giveBoConsent(), reportBoReply: vi.fn(), clearBoConversation: vi.fn() }));
vi.mock("@/lib/journal/boPicture", () => ({ BO_PICTURE_ACCEPT: "image/jpeg", preparePicture: vi.fn() }));
vi.mock("@/lib/ui/keyboardOpen", () => ({ useKeyboardOpen: () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => ({ refresh: vi.fn() }),
}));
const { AiSettings } = await import("@/app/[locale]/app/me/AiSettings");
const { ReflectPanel } = await import("@/app/[locale]/app/entries/ReflectPanel");
const { WeeklyReport } = await import("@/app/[locale]/app/insights/WeeklyReport");
const { AiInvite } = await import("@/app/[locale]/app/insights/AiInvite");
const { BoConversation } = await import("@/app/[locale]/app/bo/BoConversation");
const { BoConsent } = await import("@/app/[locale]/app/bo/BoConsent");

const STATUS = { status: "ok", available: true, pictures: false, maxChars: 2000 };
const REPLY = { status: "ok", reply: "A reply", showHelp: false, openCard: false, showNotice: false, conversationFull: false };
const answered = (body: unknown) => ({ json: async () => body });
const fetchMock = vi.fn();
const offs = () => fetchMock.mock.calls.filter(([url]) => url === "/api/ai-off");
// What was sent to Bo.
let toBo: unknown[];
// The off stays out until a test answers it. Every one does: what's out is kept for the whole tab.
let finishOff: (answer: unknown) => void;
const answerOff = (body: unknown) => act(async () => finishOff(answered(body)));

beforeEach(() => {
  // A saved off is kept for the whole tab for a minute.
  forgetAiOff();
  toBo = [];
  fetchMock.mockReset().mockImplementation(async (url: string, init: { body: string }) => {
    if (url === "/api/ai-off") return new Promise((r) => (finishOff = r));
    const body = JSON.parse(init.body) as { action: string; text?: string };
    if (body.action === "status") return answered(STATUS);
    toBo.push(body.text);
    return answered(REPLY);
  });
  vi.stubGlobal("fetch", fetchMock);
  setAiEnabled.mockReset().mockResolvedValue({ ok: true });
  giveBoConsent.mockReset().mockResolvedValue({ ok: true });
  // Once off is saved, the server says no itself (lib/journal/reflect and report, ai_consent_required).
  for (const ask of [reflectOnEntry, requestWeeklyReport]) ask.mockReset().mockResolvedValue({ status: "error", message: "meAiOffHint" });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const show = (page: ReactNode) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      {page}
    </NextIntlClientProvider>,
  );
const showMe = () => show(<AiSettings uid="u1" initial={{ on: true, tone: "warm", focus: [] }} consented credits={{ balance: 5 }} />);
const turnOffAndLeave = () => {
  showMe();
  fireEvent.click(screen.getByTestId("me-ai-on"));
  expect(offs()).toHaveLength(1);
  cleanup();
};
const idle = () => act(async () => {});

describe("AI off, while it's still being saved: nothing goes to the AI, and nothing turns it on", () => {
  it.each([
    { button: "reflect-button", asked: reflectOnEntry, page: () => <ReflectPanel entryId="3d6f1a2b-4c5d-4e6f-8a9b-0c1d2e3f4a5b" initial={null} balance={5} /> },
    { button: "weekly-report-button", asked: requestWeeklyReport, page: () => <WeeklyReport initial={null} weekStart="2026-10-12" weekLabel="12 – 18 Oct" dateLocaleTag="en-GB" balance={5} /> },
  ])("$button: a press meanwhile sends nothing; answered, it asks again and the server says AI is off", async ({ button, asked, page }) => {
    turnOffAndLeave();
    show(page());
    const ask = screen.getByTestId(button);
    expect(ask).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(ask);
    await idle();
    expect(asked).not.toHaveBeenCalled();
    await answerOff({ ok: true });
    expect(ask).not.toHaveAttribute("aria-disabled", "true");
    fireEvent.click(ask);
    expect(asked).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("alert")).toHaveTextContent(messages.ai.meAiOffHint);
  });

  it("Bo: Send waits and the words stay; answered, they can go", async () => {
    turnOffAndLeave();
    show(<BoConversation uid="u1" initial={[]} country="FR" />);
    await idle();
    const box = screen.getByTestId("bo-text");
    fireEvent.change(box, { target: { value: "Hello" } });
    expect(screen.getByTestId("bo-send")).toBeDisabled();
    fireEvent.submit(box.closest("form")!);
    await idle();
    expect(toBo).toEqual([]);
    await answerOff({ ok: false, aiEnabled: true });
    expect(box).toHaveValue("Hello");
    fireEvent.click(screen.getByTestId("bo-send"));
    await idle();
    expect(toBo).toEqual(["Hello"]);
  });

  it("Insights' invitation and Bo's yes wait too: an on can't reach the server before the off", async () => {
    turnOffAndLeave();
    show(<AiInvite />);
    expect(screen.getByTestId("insights-ai-invite-turn-on")).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(screen.getByTestId("insights-ai-invite-turn-on"));
    expect(screen.queryByRole("dialog")).toBeNull();
    cleanup();
    show(<BoConsent onGiven={() => {}} />);
    const yes = screen.getByTestId("bo-consent-accept");
    expect(yes).toBeDisabled();
    fireEvent.click(yes);
    await idle();
    expect(giveBoConsent).not.toHaveBeenCalled();
    await answerOff({ ok: true });
    fireEvent.click(yes);
    expect(giveBoConsent).toHaveBeenCalledTimes(1);
    await idle();
    expect(setAiEnabled).not.toHaveBeenCalled();
  });

  it("and the other way: Bo's yes still out, Me's off waits for it, so AI can't end up on after an off", async () => {
    let given!: (answer: unknown) => void;
    giveBoConsent.mockReturnValueOnce(new Promise((r) => (given = r)));
    show(<BoConsent onGiven={() => {}} />);
    fireEvent.click(screen.getByTestId("bo-consent-accept"));
    cleanup();
    showMe();
    const toggle = screen.getByTestId("me-ai-on");
    expect(toggle).toBeChecked();
    expect(toggle).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(toggle);
    expect(offs()).toHaveLength(0);
    await act(async () => given({ ok: true }));
    expect(toggle).not.toHaveAttribute("aria-disabled", "true");
    fireEvent.click(toggle);
    expect(offs()).toHaveLength(1);
    await answerOff({ ok: true });
    expect(toggle).not.toBeChecked();
  });

  it("a yes that's never answered holds Me's off for SAVE_WAIT_MS at most", async () => {
    vi.useFakeTimers();
    giveBoConsent.mockReturnValueOnce(new Promise(() => {}));
    show(<BoConsent onGiven={() => {}} />);
    fireEvent.click(screen.getByTestId("bo-consent-accept"));
    cleanup();
    showMe();
    const toggle = screen.getByTestId("me-ai-on");
    fireEvent.click(toggle);
    expect(offs()).toHaveLength(0);
    await act(async () => vi.advanceTimersByTimeAsync(SAVE_WAIT_MS));
    fireEvent.click(toggle);
    expect(offs()).toHaveLength(1);
    await answerOff({ ok: true });
    expect(toggle).not.toBeChecked();
  });
});
