import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en.json";
import deMessages from "@/messages/de.json";
import esMessages from "@/messages/es.json";
import frMessages from "@/messages/fr.json";
import itMessages from "@/messages/it.json";
import ptBrMessages from "@/messages/pt-br.json";
import thMessages from "@/messages/th.json";
import type { CheckIn } from "@/lib/journal/checkIn";
import { localKey } from "@/lib/localData";

// A2, 1.4.5 (first-run-live): someone who has never checked in meets "How was your day?" with the mood
// row only. A tap selects; one always-enabled Save saves the mood alone; Save with no mood says what's
// missing under the row, puts focus on the row and saves nothing. "Add a few words" opens Write, and
// "Skip for now" shows the usual card for this browser session.
const saveCheckIn = vi.fn();
vi.mock("./actions", () => ({ saveCheckIn: (...args: unknown[]) => saveCheckIn(...args) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, prefetch, ...rest }: { href: string; prefetch?: boolean; children: React.ReactNode }) => (
    <a href={href} data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  ),
}));
const { CheckInCard, firstRunSkipKey } = await import("./CheckInCard");

const DAY = "2026-12-04";
const t = messages.today;
const row = (mood: number): CheckIn => ({ local_date: DAY, mood, sleep_hours: null, sleep_quality: null, exercise_minutes: null, stress: null, updated_at: "2026-12-04T10:00:00Z" });
const show = (firstRun: boolean, initial: CheckIn | null = null) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <CheckInCard initial={initial} uid="u1" date={DAY} dateLocaleTag="en-US" firstRun={firstRun} />
    </NextIntlClientProvider>,
  );
const title = () => screen.getByRole("heading", { level: 2 });
const save = async () => {
  await act(async () => {
    fireEvent.click(screen.getByTestId("checkin-save"));
  });
};
const setOnline = (online: boolean) => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => online });

beforeEach(() => {
  saveCheckIn.mockReset();
  window.localStorage.clear();
  window.sessionStorage.clear();
  setOnline(true);
});
afterEach(cleanup);

describe("CheckInCard: the first check-in (A2)", () => {
  it("never checked in: the first-run title, the mood row, Add a few words, Skip for now, and Save enabled with no mood", () => {
    show(true);
    expect(title()).toHaveTextContent(t.firstOpenTitle);
    expect(screen.getByTestId("first-run-title")).toBe(title());
    // Word boundaries only (F9: fr "Commen / t s'est" at 320 px / 300 %).
    expect(title()).toHaveClass("[overflow-wrap:normal]");
    expect(screen.getAllByRole("radio")).toHaveLength(5);
    expect(screen.getByTestId("first-run-add-words")).toHaveAttribute("href", "/app/write");
    expect(screen.getByTestId("first-run-add-words")).toHaveTextContent(t.firstOpenAddWords);
    expect(screen.getByTestId("first-run-skip")).toHaveTextContent(t.firstOpenSkip);
    expect(screen.getByTestId("checkin-save")).toBeEnabled();
    expect(screen.getByTestId("checkin-save")).toHaveTextContent(t.checkinSave);
    expect(screen.queryByTestId("first-run-pick-mood")).toBeNull();
  });

  it("a mood tap selects it and shows nothing else: no sleep, movement, stress, tags or routine", () => {
    show(true);
    fireEvent.click(screen.getByTestId("checkin-mood-4"));
    expect(screen.getByTestId("checkin-mood-4")).toHaveAttribute("aria-checked", "true");
    expect(screen.queryAllByRole("group")).toHaveLength(0);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(saveCheckIn).not.toHaveBeenCalled();
  });

  it("arrow keys move the choice but never save (no one-tap save)", () => {
    show(true);
    const group = screen.getByRole("radiogroup");
    fireEvent.keyDown(group, { key: "ArrowRight" });
    fireEvent.keyDown(group, { key: "ArrowRight" });
    expect(screen.getByTestId("checkin-mood-3")).toHaveAttribute("aria-checked", "true");
    expect(saveCheckIn).not.toHaveBeenCalled();
  });

  it("Save with no mood: the line under the row, focus on the row, nothing saved; a pick clears the line", async () => {
    show(true);
    await save();
    const line = screen.getByTestId("first-run-pick-mood");
    expect(line).toHaveTextContent(t.firstOpenMoodMissing);
    expect(line).toHaveAttribute("role", "alert");
    const group = screen.getByRole("radiogroup");
    expect(group).toHaveAttribute("aria-invalid", "true");
    expect(group).toHaveAttribute("aria-describedby", line.id);
    expect(document.activeElement).toBe(screen.getByTestId("checkin-mood-1"));
    expect(saveCheckIn).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("checkin-mood-2"));
    expect(screen.queryByTestId("first-run-pick-mood")).toBeNull();
    expect(group).not.toHaveAttribute("aria-invalid");
  });

  it("Save with a mood saves the mood alone as today's check-in, then the usual summary with Edit", async () => {
    saveCheckIn.mockResolvedValue({ status: "saved", checkIn: row(4) });
    show(true);
    fireEvent.click(screen.getByTestId("checkin-mood-4"));
    await save();
    expect(saveCheckIn).toHaveBeenCalledTimes(1);
    const form = saveCheckIn.mock.calls[0][1] as FormData;
    expect(form.get("mood")).toBe("4");
    expect(form.get("local_date")).toBe(DAY);
    for (const field of ["sleep_hours", "sleep_quality", "exercise_minutes", "stress"]) expect(form.get(field), field).toBe("");
    expect(form.has("tags")).toBe(false);
    expect(form.has("routine")).toBe(false);
    await screen.findByTestId("checkin-summary");
    expect(screen.getByTestId("checkin-summary")).toHaveTextContent(t.mood4);
    expect(screen.getByTestId("checkin-edit")).toBeInTheDocument();
    expect(screen.queryByTestId("first-run-title")).toBeNull();
  });

  it("Skip for now: the usual card, focus in the mood row, and the skip lasts for this browser session", () => {
    const first = show(true);
    fireEvent.click(screen.getByTestId("first-run-skip"));
    expect(title()).toHaveTextContent(t.checkinTitle);
    expect(screen.queryByTestId("first-run-skip")).toBeNull();
    expect(screen.getByTestId("checkin-save")).toBeDisabled();
    expect(window.sessionStorage.getItem(firstRunSkipKey("u1"))).toBe("1");
    first.unmount();
    // A new page in the same session: the usual card.
    show(true);
    expect(title()).toHaveTextContent(t.checkinTitle);
    // Another account in the same tab still gets its first check-in.
    cleanup();
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <CheckInCard initial={null} uid="u2" date={DAY} dateLocaleTag="en-US" firstRun />
      </NextIntlClientProvider>,
    );
    expect(title()).toHaveTextContent(t.firstOpenTitle);
  });

  it("the skip mark holds no journal data and is keyed per user", () => {
    expect(firstRunSkipKey("u1")).toBe("mb:first-run-skipped:u1");
  });

  it("the usual card: not a first run, a row already there, or a copy kept offline on an earlier visit", () => {
    show(false);
    expect(title()).toHaveTextContent(t.checkinTitle);
    expect(screen.queryByTestId("first-run-skip")).toBeNull();
    cleanup();
    show(true, row(3));
    expect(screen.getByTestId("checkin-summary")).toHaveTextContent(t.mood3);
    expect(screen.queryByTestId("first-run-title")).toBeNull();
    cleanup();
    setOnline(false);
    window.localStorage.setItem(localKey("pending-checkin", "u1", "2026-12-03"), JSON.stringify({ fields: { mood: 3, sleepHours: "", sleepQuality: "", exercise: "", stress: "" }, expected: "", date: "2026-12-03" }));
    show(true);
    expect(screen.queryByTestId("first-run-title")).toBeNull();
  });
});

describe("the first-run strings (A2)", () => {
  const all = { en: messages, fr: frMessages, es: esMessages, "pt-br": ptBrMessages, de: deMessages, it: itMessages, th: thMessages };

  // The spec: the name quoted in the no-mood line is that language's "Skip for now", byte for byte
  // (fr's « » carry no-break spaces inside, which aren't part of the name).
  it("the no-mood line quotes Skip for now exactly, in every language", () => {
    for (const [locale, m] of Object.entries(all)) {
      const quoted = m.today.firstOpenMoodMissing.match(/[“«„] ?(.+?) ?[”»“]/);
      expect(quoted?.[1], locale).toBe(m.today.firstOpenSkip);
    }
  });

  // The app's own words (moodbow-app's ARB firstOpenTitle and firstOpenSkip): the same screen in both.
  it("the title and Skip for now are the app's, word for word", () => {
    const app: Record<string, [string, string]> = {
      en: ["How was your day?", "Skip for now"],
      // fr: a no-break space before "?", as in the ARB (the 1.4.3 fr spacing rule).
      fr: ["Comment s'est passée votre journée ?", "Passer pour l'instant"],
      es: ["¿Qué tal tu día?", "Omitir por ahora"],
      "pt-br": ["Como foi o seu dia?", "Pular por enquanto"],
      de: ["Wie war dein Tag?", "Jetzt nicht"],
      it: ["Com'è andata la giornata?", "Salta per ora"],
      th: ["วันนี้เป็นอย่างไรบ้าง", "ข้ามไปก่อน"],
    };
    for (const [locale, m] of Object.entries(all)) {
      expect([m.today.firstOpenTitle, m.today.firstOpenSkip], locale).toEqual(app[locale]);
    }
  });
});
