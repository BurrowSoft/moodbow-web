import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import getHelpLabel from "../../../../../content/contracts/get-help-label.json";
import messages from "@/messages/en.json";
import aiPlan from "../../../../../content/contracts/ai-plan.json";
import { parsePlanState } from "@/lib/journal/aiPlan";
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, prefetch, children, ...rest }: { href: string; prefetch?: boolean; children: React.ReactNode }) => (
    <a href={href} data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  ),
}));

const reflectOnEntry = vi.fn();
const deleteReflection = vi.fn();
vi.mock("./reflectActions", () => ({
  reflectOnEntry: (...a: unknown[]) => reflectOnEntry(...a),
  deleteReflection: (...a: unknown[]) => deleteReflection(...a),
}));
const { ReflectPanel } = await import("./ReflectPanel");
const m = messages.ai;

const ENTRY = "3d6f1a2b-4c5d-4e6f-8a9b-0c1d2e3f4a5b";
const reflection = (over: object = {}) => ({ id: "0b5f2c1e-7d3a-4e8b-9c41-2a6f8e1d3b70", body: "A long day.\nWhat helped?", tier: "full" as const, created_at: "2026-10-19T09:00:00Z", ...over });
const ok = (over: object = {}, balance: number | null = 600) => ({ status: "ok", reflection: reflection(over), balance });
const renderIt = (initial: ReturnType<typeof reflection> | null = null, balance = 600) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <ReflectPanel entryId={ENTRY} initial={initial} balance={balance} />
    </NextIntlClientProvider>,
  );
const keys = () => reflectOnEntry.mock.calls.map((c) => c[1] as string);
// Let the pending promises settle.
const settle = () => act(async () => {});

beforeEach(() => {
  reflectOnEntry.mockReset();
  deleteReflection.mockReset().mockResolvedValue({ ok: true });
  refresh.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("ReflectPanel", () => {
  it("tap: loading with the button disabled, then the reflection as plain text with its line breaks (decision 120)", async () => {
    let answer!: (v: unknown) => void;
    reflectOnEntry.mockReturnValueOnce(new Promise((r) => (answer = r)));
    renderIt();
    const button = screen.getByTestId("reflect-button");
    fireEvent.click(button);
    // Paused, but still focusable (a11y pass).
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toBeEnabled();
    expect(screen.getByTestId("reflect-status")).toHaveTextContent(m.reflectLoading);
    fireEvent.click(button);
    expect(reflectOnEntry).toHaveBeenCalledTimes(1);
    await act(async () => answer(ok({ body: "A long day.\n\nWhat helped? <b>x</b>" })));
    const body = screen.getByTestId("reflect-body");
    expect(body.textContent).toBe("A long day.\n\nWhat helped? <b>x</b>");
    expect(body.querySelector("b")).toBeNull();
    expect(body).toHaveClass("whitespace-pre-line");
    // One-shot (UX): no Reflect once there's a reflection.
    expect(screen.queryByTestId("reflect-button")).toBeNull();
    expect(reflectOnEntry).toHaveBeenCalledWith(ENTRY, expect.stringMatching(/^[0-9a-f-]{36}$/));
  });

  it("in_progress: the same client_key again every 2 s until it answers", async () => {
    vi.useFakeTimers();
    reflectOnEntry.mockResolvedValueOnce({ status: "in_progress" }).mockResolvedValueOnce({ status: "in_progress" }).mockResolvedValueOnce(ok());
    renderIt();
    fireEvent.click(screen.getByTestId("reflect-button"));
    await settle();
    await act(async () => vi.advanceTimersByTimeAsync(2000));
    await act(async () => vi.advanceTimersByTimeAsync(2000));
    expect(screen.getByTestId("reflect-body")).toBeInTheDocument();
    expect(keys()).toHaveLength(3);
    expect(new Set(keys()).size).toBe(1);
  });

  it("still in_progress after ~30 s: stop asking, errOffline; Try again resends the same key (reviewer #34)", async () => {
    vi.useFakeTimers();
    reflectOnEntry.mockResolvedValue({ status: "in_progress" });
    renderIt();
    fireEvent.click(screen.getByTestId("reflect-button"));
    await act(async () => vi.advanceTimersByTimeAsync(31_000));
    expect(screen.getByTestId("reflect-error")).toHaveTextContent(m.errOffline);
    const first = keys()[0];
    const asked = keys().length;
    reflectOnEntry.mockResolvedValueOnce(ok());
    fireEvent.click(screen.getByTestId("reflect-retry"));
    await settle();
    expect(keys()).toHaveLength(asked + 1);
    expect(new Set(keys())).toEqual(new Set([first]));
    expect(screen.getByTestId("reflect-body")).toBeInTheDocument();
  });

  it("a call that never answers: after 55 s, errOffline; Try again resends the same key (Web Tester, #35)", async () => {
    vi.useFakeTimers();
    reflectOnEntry.mockReturnValueOnce(new Promise(() => {})).mockResolvedValueOnce(ok());
    renderIt();
    fireEvent.click(screen.getByTestId("reflect-button"));
    await act(async () => vi.advanceTimersByTimeAsync(54_999));
    expect(screen.getByTestId("reflect-status")).toHaveTextContent(m.reflectLoading);
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(screen.getByTestId("reflect-error")).toHaveTextContent(m.errOffline);
    expect(screen.getByTestId("reflect-button")).toHaveAttribute("aria-disabled", "false");
    fireEvent.click(screen.getByTestId("reflect-retry"));
    await settle();
    expect(keys()).toHaveLength(2);
    expect(keys()[1]).toBe(keys()[0]);
    expect(screen.getByTestId("reflect-body")).toBeInTheDocument();
  });

  it("no answer from the function (no_answer): errOffline and the same key on Try again; a final error after it means a new key next tap", async () => {
    reflectOnEntry.mockResolvedValueOnce({ status: "no_answer" }).mockResolvedValueOnce({ status: "error", message: "reflectError" }).mockResolvedValueOnce(ok());
    renderIt();
    fireEvent.click(screen.getByTestId("reflect-button"));
    await settle();
    expect(screen.getByTestId("reflect-error")).toHaveTextContent(m.errOffline);
    fireEvent.click(screen.getByTestId("reflect-retry"));
    await settle();
    expect(keys()[1]).toBe(keys()[0]);
    expect(screen.getByTestId("reflect-error")).toHaveTextContent(m.reflectError);
    fireEvent.click(screen.getByTestId("reflect-button"));
    await settle();
    expect(keys()[2]).not.toBe(keys()[0]);
  });

  it("no answer reached the browser: errOffline; Try again resends the same key", async () => {
    reflectOnEntry.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce(ok());
    renderIt();
    fireEvent.click(screen.getByTestId("reflect-button"));
    await settle();
    expect(screen.getByTestId("reflect-error")).toHaveTextContent(m.errOffline);
    fireEvent.click(screen.getByTestId("reflect-retry"));
    await settle();
    expect(screen.getByTestId("reflect-body")).toBeInTheDocument();
    expect(keys()[0]).toBe(keys()[1]);
  });

  it("the contract's errors show their copy; ai_disabled hides Reflect", async () => {
    for (const message of ["dailyLimit", "errRateLimited", "meAiOffHint", "reflectError"] as const) {
      reflectOnEntry.mockResolvedValueOnce({ status: "error", message });
      const view = renderIt();
      fireEvent.click(screen.getByTestId("reflect-button"));
      await settle();
      expect(screen.getByTestId("reflect-error")).toHaveTextContent(m[message]);
      view.unmount();
    }
    reflectOnEntry.mockResolvedValueOnce({ status: "hidden" });
    renderIt();
    fireEvent.click(screen.getByTestId("reflect-button"));
    await settle();
    expect(screen.queryByTestId("reflect-panel")).toBeNull();
  });

  it("one-shot: no Reflect while a reflection exists (UX); a Lite reply has no badge (2.2); creditsOut once, when they run out", async () => {
    renderIt(reflection({ body: "Old one." }));
    expect(screen.getByTestId("reflect-body")).toHaveTextContent("Old one.");
    expect(screen.queryByTestId("reflect-lite")).toBeNull();
    expect(screen.queryByTestId("reflect-button")).toBeNull();
    expect(screen.getByTestId("reflect-delete")).toBeInTheDocument();
    cleanup();
    renderIt(null, 1);
    reflectOnEntry.mockResolvedValueOnce(ok({ body: "New one.", tier: "lite" }, 0));
    fireEvent.click(screen.getByTestId("reflect-button"));
    await settle();
    expect(screen.getByTestId("reflect-body")).toHaveTextContent("New one.");
    expect(screen.queryByTestId("reflect-lite")).toBeNull();
    expect(screen.queryByText("Lite")).toBeNull();
    expect(screen.getByTestId("reflect-credits-out")).toHaveTextContent(m.creditsOut);
    expect(screen.queryByTestId("reflect-button")).toBeNull();
  });

  it("a reflection that names the help button ('Want to talk to someone?', decision 153) shows it, opening the safety card (decision 124)", () => {
    const view = renderIt(reflection({ body: `Please reach out to someone today.\nThe "${messages.me.meGetHelpNow}" button in Moodbow has numbers you can call.` }));
    fireEvent.click(screen.getByTestId("reflect-get-help"));
    expect(screen.getByTestId("safety-card")).toBeInTheDocument();
    view.unmount();
    // The label in another shipped language (an entry written in Thai, the
    // UI in English) counts too (reviewer #35).
    const thai = renderIt(reflection({ body: "ลองคุยกับใครสักคนวันนี้ ปุ่ม \"อยากคุยกับใครสักคนไหม?\" ใน Moodbow มีเบอร์ให้โทร" }));
    expect(screen.getByTestId("reflect-get-help")).toBeInTheDocument();
    thai.unmount();
    renderIt(reflection({ body: "A calm day. What made it calm?" }));
    expect(screen.queryByTestId("reflect-get-help")).toBeNull();
  });

  it("a delete lands under the help card opened from the reflection: both stay until they close the card (UX, 25 Dec)", async () => {
    let answer!: (r: object) => void;
    deleteReflection.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    renderIt(reflection({ body: `"${messages.me.meGetHelpNow}" has numbers you can call.` }));
    fireEvent.click(screen.getByTestId("reflect-delete"));
    fireEvent.click(screen.getByTestId("reflect-delete-confirm"));
    fireEvent.click(screen.getByTestId("reflect-get-help"));
    const help = screen.getByTestId("safety-card");
    await act(async () => answer({ ok: true }));
    expect(screen.getByTestId("safety-card")).toBe(help);
    await act(async () => fireEvent.click(screen.getByTestId("safety-close")));
    expect(screen.queryByTestId("safety-card")).toBeNull();
    expect(screen.queryByTestId("reflect-result")).toBeNull();
    expect(screen.getByTestId("reflect-status")).toHaveTextContent(m.reflectDeleted);
  });

  it("delete asks first (decision 122); cancel keeps it; confirm removes it; a failure says so", async () => {
    renderIt(reflection());
    fireEvent.click(screen.getByTestId("reflect-delete"));
    const dialog = screen.getByTestId("reflect-delete-dialog");
    expect(dialog).toHaveTextContent(m.reflectDeleteConfirmTitle);
    expect(dialog).toHaveTextContent(m.reflectDeleteConfirmBody);
    fireEvent.click(screen.getByTestId("reflect-delete-cancel"));
    expect(screen.getByTestId("reflect-body")).toBeInTheDocument();
    expect(deleteReflection).not.toHaveBeenCalled();

    deleteReflection.mockResolvedValueOnce({ ok: false });
    fireEvent.click(screen.getByTestId("reflect-delete"));
    fireEvent.click(screen.getByTestId("reflect-delete-confirm"));
    await settle();
    expect(screen.getByTestId("reflect-delete-error")).toHaveTextContent(messages.today.errGeneric);
    expect(screen.getByTestId("reflect-body")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("reflect-delete"));
    fireEvent.click(screen.getByTestId("reflect-delete-confirm"));
    await settle();
    expect(deleteReflection).toHaveBeenLastCalledWith(reflection().id);
    expect(screen.queryByTestId("reflect-result")).toBeNull();
    expect(screen.getByTestId("reflect-button")).toHaveAttribute("aria-disabled", "false");
  });
});

describe("ReflectPanel: what screen readers hear (a11y pass)", () => {
  it("after Reading your entry…: Your reflection is ready", async () => {
    reflectOnEntry.mockResolvedValueOnce(ok());
    renderIt();
    fireEvent.click(screen.getByTestId("reflect-button"));
    await settle();
    expect(screen.getByTestId("reflect-status")).toHaveTextContent(m.reflectReady);
  });

  it("after a delete: Reflection deleted, and focus on Reflect", async () => {
    vi.useFakeTimers();
    renderIt(reflection());
    fireEvent.click(screen.getByTestId("reflect-delete"));
    fireEvent.click(screen.getByTestId("reflect-delete-confirm"));
    await act(async () => vi.runAllTimersAsync());
    expect(screen.getByTestId("reflect-status")).toHaveTextContent(m.reflectDeleted);
    expect(screen.getByTestId("reflect-button")).toHaveFocus();
  });
});

describe("ReflectPanel: Write your answer (decision 151)", () => {
  it("only where the page offers it, with the reflection's closing question", () => {
    renderIt(reflection());
    expect(screen.queryByTestId("reflect-answer")).toBeNull();
    cleanup();
    const onAnswer = vi.fn();
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ReflectPanel entryId={ENTRY} initial={reflection()} balance={600} onAnswer={onAnswer} />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: m.reflectAnswer }));
    expect(onAnswer).toHaveBeenCalledWith("What helped?");
  });
});

describe("ReflectPanel: a crisis reply (r1)", () => {
  it("names Get help: that button is its only action, no Write your answer", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ReflectPanel entryId={ENTRY} initial={reflection({ body: `That sounds really heavy. ${messages.me.meGetHelpNow}` })} balance={600} onAnswer={vi.fn()} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByTestId("reflect-get-help")).toBeInTheDocument();
    expect(screen.queryByTestId("reflect-answer")).toBeNull();
  });

  // The contract's French label has a no-break space before "?" (safety check, must-fix).
  it.each([["a plain space", " "], ["a no-break space", "\u00A0"], ["a narrow no-break space", "\u202F"]])("French's label with %s still shows the button", (_, space) => {
    expect(getHelpLabel.labels.fr).toContain("\u00A0?");
    const body = `C'est lourd à porter. ${getHelpLabel.labels.fr.replace("\u00A0?", `${space}?`)}`;
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ReflectPanel entryId={ENTRY} initial={reflection({ body })} balance={600} onAnswer={vi.fn()} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByTestId("reflect-get-help")).toBeInTheDocument();
  });

  it.each([
    ["a curly apostrophe", "Envie de parler à quelqu’un ?"],
    ["no question mark", "Envie de parler à quelqu'un"],
    ["another case", "ENVIE DE PARLER À QUELQU'UN ?"],
    ["no opening ¿", "Quieres hablar con alguien?"],
  ])("a label with %s still shows the button", (_, label) => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ReflectPanel entryId={ENTRY} initial={reflection({ body: `Ça a l'air lourd. ${label}` })} balance={600} onAnswer={vi.fn()} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByTestId("reflect-get-help")).toBeInTheDocument();
  });

  it("part of a label doesn't count", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ReflectPanel entryId={ENTRY} initial={reflection({ body: "Envie de parler de votre journée ?" })} balance={600} onAnswer={vi.fn()} />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByTestId("reflect-get-help")).toBeNull();
  });
});

describe("ReflectPanel: focus with one-shot Reflect (reviewer #51)", () => {
  it("Reflect goes away with the reflection: focus moves to the reflection, not the page", async () => {
    reflectOnEntry.mockResolvedValueOnce(ok());
    renderIt();
    const button = screen.getByTestId("reflect-button");
    button.focus();
    fireEvent.click(button);
    await settle();
    expect(screen.getByTestId("reflect-result")).toHaveFocus();
  });

  it("focus elsewhere while it ran: it stays there", async () => {
    let answer!: (v: unknown) => void;
    reflectOnEntry.mockReturnValueOnce(new Promise((r) => (answer = r)));
    const view = renderIt();
    fireEvent.click(screen.getByTestId("reflect-button"));
    const other = document.createElement("button");
    view.container.appendChild(other);
    other.focus();
    await act(async () => answer(ok()));
    expect(other).toHaveFocus();
  });
});

describe("ReflectPanel: Moodbow's voice colours (decision 150)", () => {
  it("the reflection sits on the voice surface with the voice rule; nothing follows the mood", () => {
    renderIt(reflection({ tier: "lite" }));
    const card = screen.getByTestId("reflect-result");
    expect(card.className).toMatch(/\bbg-voice-surface\b/);
    expect(card.className).toMatch(/\bborder-voice\b/);
    expect(card.className).not.toMatch(/accent|#[0-9a-f]{6}/i);
  });
});

describe("ReflectPanel: the mockups' voice card (decision 161)", () => {
  it("the reflection says who's speaking, Moodbow, in the voice colour, and nothing else, also for a Lite reply (2.2)", () => {
    renderIt(reflection({ tier: "lite" }));
    const voice = screen.getByTestId("reflect-voice");
    expect(voice).toHaveTextContent(messages.app.appName);
    expect(voice.classList.contains("text-voice")).toBe(true);
    expect(voice).toHaveTextContent(new RegExp(`^${messages.app.appName}$`));
    expect(screen.queryByTestId("reflect-lite")).toBeNull();
  });

  it("while it reads: the voice card with Reading your entry… (visual); the status says it for screen readers", async () => {
    let answer!: (v: unknown) => void;
    reflectOnEntry.mockReturnValueOnce(new Promise((r) => (answer = r)));
    renderIt();
    fireEvent.click(screen.getByTestId("reflect-button"));
    const card = screen.getByTestId("reflect-loading-card");
    expect(card).toHaveAttribute("aria-hidden", "true");
    expect(card).toHaveTextContent(m.reflectLoading);
    expect(screen.getByTestId("reflect-status").querySelector(".sr-only")).toHaveTextContent(m.reflectLoading);
    await act(async () => answer(ok()));
    expect(screen.queryByTestId("reflect-loading-card")).toBeNull();
  });

  it("Write your answer is the filled button", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ReflectPanel entryId={ENTRY} initial={reflection()} balance={600} onAnswer={vi.fn()} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByTestId("reflect-answer").classList.contains("bg-accent")).toBe(true);
  });
});

// AI plans (specs/ai-plans.md §4, ai-plan.json): the counts under Reflect, the out sheet, the quiet refresh.
describe("ReflectPanel with AI plans", () => {
  const state = (name: keyof typeof aiPlan.states) => parsePlanState(aiPlan.states[name])!;
  const renderPlan = (plan: ReturnType<typeof state> | null, plusOn = true, initial: ReturnType<typeof reflection> | null = null) =>
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ReflectPanel entryId={ENTRY} initial={initial} balance={0} plan={plan} plusOn={plusOn} />
      </NextIntlClientProvider>,
    );
  const say = (key: string, v: Record<string, number>) => Object.entries(v).reduce((t, [k, n]) => t.replace(`{${k}}`, String(n)), (m as Record<string, string>)[key]!);

  it("plans off: nothing of the plans", () => {
    renderPlan(null);
    expect(screen.queryByTestId("reflect-plan")).toBeNull();
  });

  it("the counts under Reflect; the credits line only above 0", () => {
    renderPlan(state("basic"));
    expect(screen.getByTestId("reflect-plan-left")).toHaveTextContent(say("planLeft", { left: 5, total: 7 }));
    expect(screen.queryByTestId("reflect-plan-credits")).toBeNull();
    cleanup();
    renderPlan(state("pool_empty_with_credits"));
    expect(screen.getByTestId("reflect-plan-left")).toHaveTextContent(say("planLeft", { left: 0, total: 7 }));
    expect(screen.getByTestId("reflect-plan-credits")).toHaveTextContent(say("planCredits", { balance: 12 }));
  });

  it("under Reflect, credits only once none are left: reflections left and credits too shows just the count", () => {
    renderPlan({ ...state("basic"), credits: { balance: 12 } });
    expect(screen.getByTestId("reflect-plan-left")).toHaveTextContent(say("planLeft", { left: 5, total: 7 }));
    expect(screen.queryByTestId("reflect-plan-credits")).toBeNull();
  });

  it("no counts while a reflection is shown (the line is the button's)", () => {
    renderPlan(state("basic"), true, reflection());
    expect(screen.queryByTestId("reflect-plan")).toBeNull();
  });

  it("a reply's plan updates the counts (seen again after deleting it)", async () => {
    reflectOnEntry.mockResolvedValueOnce({ ...ok(), plan: parsePlanState(aiPlan.reflect_200_plan.example) });
    renderPlan(state("basic"));
    fireEvent.click(screen.getByTestId("reflect-button"));
    await settle();
    fireEvent.click(screen.getByTestId("reflect-delete"));
    fireEvent.click(screen.getByTestId("reflect-delete-confirm"));
    await settle();
    expect(screen.getByTestId("reflect-plan-left")).toHaveTextContent(say("planLeft", { left: 4, total: 7 }));
  });

  it("pool_empty: the out sheet; Basic gets the Plus line to the table, OK closes it, no error", async () => {
    reflectOnEntry.mockResolvedValueOnce({ status: "pool_empty" });
    renderPlan(state("pool_empty_no_credits"));
    fireEvent.click(screen.getByTestId("reflect-button"));
    await settle();
    const sheet = screen.getByTestId("reflect-plan-out");
    expect(sheet).toHaveTextContent(m.planOutTitle);
    expect(sheet).toHaveTextContent(m.planOutBody);
    expect(screen.getByTestId("reflect-plan-plus")).toHaveAttribute("href", "/app/me/plus");
    expect(screen.getByTestId("reflect-plan-plus")).toHaveTextContent(m.planPlusLine);
    expect(screen.queryByTestId("reflect-error")).toBeNull();
    fireEvent.click(screen.getByTestId("reflect-plan-out-ok"));
    expect(screen.queryByTestId("reflect-plan-out")).toBeNull();
    expect(screen.getByTestId("reflect-button")).toBeInTheDocument();
  });

  it("the out sheet has no Plus line for Plus, nor where the table doesn't exist", async () => {
    for (const [plan, plusOn] of [[{ ...state("plus_thoughtful"), pool: { ...state("plus_thoughtful").pool, used: 21, left: 0 } }, true], [state("pool_empty_no_credits"), false]] as const) {
      reflectOnEntry.mockResolvedValueOnce({ status: "pool_empty" });
      renderPlan(plan, plusOn);
      fireEvent.click(screen.getByTestId("reflect-button"));
      await settle();
      expect(screen.getByTestId("reflect-plan-out")).toBeInTheDocument();
      expect(screen.queryByTestId("reflect-plan-plus")).toBeNull();
      cleanup();
    }
  });

  it("nothing_new: the page reads again, with no copy", async () => {
    reflectOnEntry.mockResolvedValueOnce({ status: "nothing_new" });
    renderPlan(state("basic"));
    fireEvent.click(screen.getByTestId("reflect-button"));
    await settle();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("reflect-error")).toBeNull();
    expect(screen.queryByTestId("reflect-plan-out")).toBeNull();
  });

  // Safety (the Reviewer): the page never decides from its own count. A crisis entry is free on the server and never
  // counted, so with 0 left and no credits Reflect still asks the server, and only a server pool_empty opens the sheet.
  it("0 left and no credits: Reflect stays on and asks the server; a crisis reply shows, no out sheet", async () => {
    const crisisBody = `That sounds really hard. ${getHelpLabel.labels.en}`;
    reflectOnEntry.mockResolvedValueOnce({ ...ok({ body: crisisBody }), plan: state("pool_empty_no_credits") });
    renderPlan(state("pool_empty_no_credits"));
    const button = screen.getByTestId("reflect-button");
    expect(button).toHaveAttribute("aria-disabled", "false");
    expect(screen.queryByTestId("reflect-plan-out")).toBeNull();
    fireEvent.click(button);
    await settle();
    expect(reflectOnEntry).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("reflect-body")).toHaveTextContent(crisisBody);
    expect(screen.getByTestId("reflect-get-help")).toBeInTheDocument();
    expect(screen.queryByTestId("reflect-plan-out")).toBeNull();
  });
});
