import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en.json";
import { CRISIS_KEYWORDS } from "@/lib/safety/keywords";
import { helpCardOpened, takeHelpCardMark } from "@/lib/safety/helpCardShown";

// The import flow (1.1 K): choose → preview → Import → done. The file is
// read here only; the server actions are mocked (importActions.test.ts).
const importCheckIns = vi.fn();
const importEntries = vi.fn();
const existingNoteCounts = vi.fn();
vi.mock("./importActions", () => ({
  importCheckIns: (...a: unknown[]) => importCheckIns(...a),
  importEntries: (...a: unknown[]) => importEntries(...a),
  existingNoteCounts: (...a: unknown[]) => existingNoteCounts(...a),
}));
// The note key as plain "date|text" here (jsdom has no WebCrypto digest;
// the real hashing is tested in noteDedupe.test, in Node).
vi.mock("@/lib/import/noteDedupe", async () => {
  const real = await vi.importActual<typeof import("@/lib/import/noteDedupe")>("@/lib/import/noteDedupe");
  const key = (date: string, body: string) => `${date}|${real.normalizeNote(body)}`;
  return {
    ...real,
    noteKey: async (date: string, body: string) => key(date, body),
    dropExistingNotes: async (entries: { date: string; body: string }[], existing: Map<string, number>) => {
      const seen = new Map<string, number>();
      const keep: typeof entries = [];
      const dropped: typeof entries = [];
      for (const e of entries) {
        const k = key(e.date, e.body);
        const i = seen.get(k) ?? 0;
        seen.set(k, i + 1);
        (i < (existing.get(k) ?? 0) ? dropped : keep).push(e);
      }
      return { keep, dropped };
    },
  };
});
let idCount = 0;
vi.mock("@/lib/import/uuidv5", () => ({ importEntryId: async () => `0b5f2c1e-7d3a-5e8b-9c41-2a6f8e1d3b${String(++idCount).padStart(2, "0")}` }));
vi.mock("@/components/SafetyCard", () => ({ GetHelpNow: ({ testId }: { testId: string }) => <button type="button" data-testid={testId} /> }));
// The batch wait, shortened (60 s in the app; withTimeout.test pins it).
vi.mock("@/lib/ui/withTimeout", async (orig) => ({ ...(await orig<typeof import("@/lib/ui/withTimeout")>()), IMPORT_BATCH_WAIT_MS: 300 }));
const { ImportData } = await import("./ImportData");
const m = messages.me;

const renderIt = (uid = "u1") =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <ImportData uid={uid} today="2026-10-20" dateLocaleTag="en-GB" />
    </NextIntlClientProvider>,
  );
const choose = async (text: string | Uint8Array) => {
  const file = new File([text as BlobPart], "export.csv", { type: "text/csv" });
  await act(async () => {
    fireEvent.change(screen.getByTestId("import-file"), { target: { files: [file] } });
  });
};
const settle = () => act(async () => {});

beforeEach(() => {
  idCount = 0;
  importCheckIns.mockReset().mockImplementation(async (days: { date: string }[]) => ({ status: "ok", written: days.map((d) => d.date), skipped: 0 }));
  importEntries.mockReset().mockImplementation(async (entries: { id: string }[]) => ({ status: "ok", written: entries.map((e) => e.id), skipped: 0 }));
  existingNoteCounts.mockReset().mockResolvedValue({ status: "ok", counts: [] });
});
afterEach(cleanup);

describe("ImportData: the help line, wherever they are when the import ends (UX, 25 Dec)", () => {
  const phrase = CRISIS_KEYWORDS?.languages.en.phrases[0] as string;
  // Starts an import of one note and gives back how its batch is answered: ok, with the note written.
  const start = async (note = phrase) => {
    let answer!: (r: object) => void;
    importEntries.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    renderIt();
    await choose(`date,mood,note\n2026-10-01,,"${note}"\n`);
    fireEvent.click(screen.getByTestId("import-confirm"));
    await waitFor(() => expect(importEntries).toHaveBeenCalled());
    const written = (importEntries.mock.calls[0][0] as { id: string }[]).map((e) => e.id);
    return () => act(async () => answer({ status: "ok", written, skipped: 0 }));
  };
  const line = () => screen.queryByTestId("import-crisis");

  it("they left Me: the quiet line waits for them there, once, and nothing is stored", async () => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    const end = await start();
    cleanup();
    await end();
    renderIt();
    expect(line()).toHaveTextContent(m.importCrisisLine);
    expect(screen.getByTestId("import-get-help")).toBeInTheDocument();
    expect(window.localStorage.length + window.sessionStorage.length).toBe(0);
    cleanup();
    renderIt();
    expect(line()).toBeNull();
  });

  it("back in Me before it ends: the line comes when it does; choosing another file clears it", async () => {
    const end = await start();
    cleanup();
    renderIt();
    expect(line()).toBeNull();
    await end();
    expect(line()).toHaveTextContent(m.importCrisisLine);
    await choose("date,mood\n2026-10-02,4\n");
    expect(line()).toBeNull();
  });

  it("someone else opens Me next: not theirs, and gone", async () => {
    const end = await start();
    cleanup();
    await end();
    renderIt("u2");
    expect(line()).toBeNull();
    cleanup();
    renderIt();
    expect(line()).toBeNull();
  });

  it("an ordinary note: no line waits", async () => {
    const end = await start("A walk");
    cleanup();
    await end();
    renderIt();
    expect(line()).toBeNull();
  });

  it.each([
    ["refused", async () => ({ status: "error" })],
    ["never answered", () => new Promise(() => {})],
  ])("the notes' batch %s: they may be there all the same, so the line shows", async (_, batch) => {
    importEntries.mockImplementationOnce(batch);
    renderIt();
    await choose(`date,mood,note\n2026-10-01,,"${phrase}"\n`);
    fireEvent.click(screen.getByTestId("import-confirm"));
    expect(await screen.findByTestId("import-failed", {}, { timeout: 2000 })).toBeInTheDocument();
    expect(line()).toHaveTextContent(m.importCrisisLine);
  });

  it("with a help card open the browser doesn't ask about leaving, so a tap on a number calls; closed, it asks again", async () => {
    const end = await start("A walk");
    const asks = () => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const close = helpCardOpened();
    expect(asks()).toBe(false);
    close();
    expect(asks()).toBe(true);
    await end();
  });

  it("the session has ended, and that answer comes after the wait, under an open help card: the card goes on at sign-in", async () => {
    let refuse!: (e: unknown) => void;
    importEntries.mockImplementationOnce(() => new Promise((_, reject) => (refuse = reject)));
    renderIt();
    await choose('date,mood,note\n2026-10-01,,"A walk"\n');
    fireEvent.click(screen.getByTestId("import-confirm"));
    expect(await screen.findByTestId("import-failed", {}, { timeout: 2000 })).toBeInTheDocument();
    const close = helpCardOpened();
    await act(async () => refuse(Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/sign-in?signed_out=session;307;" })));
    expect(window.sessionStorage.getItem("moodbow.help-open")).toBe("1");
    close();
    takeHelpCardMark();
  });
});

describe("ImportData", () => {
  it("the title, the privacy line and a labelled file picker; nothing sent on choosing", async () => {
    renderIt();
    expect(screen.getByRole("heading", { name: m.importTitle })).toBeInTheDocument();
    expect(screen.getByText(m.importBody)).toBeInTheDocument();
    expect(screen.getByLabelText(m.importChooseFile)).toHaveAttribute("type", "file");
    await choose("date,mood,note\n2026-10-01,4,A walk\n2026-10-02,3,\n");
    expect(importCheckIns).not.toHaveBeenCalled();
    expect(importEntries).not.toHaveBeenCalled();
  });

  it("preview: days, notes and the range; Import writes check-ins then entries; Done with the count", async () => {
    renderIt();
    await choose("date,mood,note\n2026-10-01,4,A walk\n2026-10-02,3,\n");
    expect(screen.getByTestId("import-summary")).toHaveTextContent("2 days and 1 note found, from 1 Oct 2026 to 2 Oct 2026.");
    fireEvent.click(screen.getByTestId("import-confirm"));
    await settle();
    expect(importCheckIns).toHaveBeenCalledWith([
      { date: "2026-10-01", mood: 4 },
      { date: "2026-10-02", mood: 3 },
    ]);
    expect(importEntries).toHaveBeenCalledWith([{ id: expect.any(String), date: "2026-10-01", body: "A walk" }]);
    expect(screen.getByTestId("import-done")).toHaveTextContent("Done. 2 days are in your Timeline.");
  });

  it("while importing, and only then: large files take a while, keep the page open, no duplicates", async () => {
    let finish = () => {};
    importCheckIns.mockImplementationOnce(
      (days: { date: string }[]) => new Promise((resolve) => (finish = () => resolve({ status: "ok", written: days.map((d) => d.date), skipped: 0 }))),
    );
    renderIt();
    await choose("date,mood\n2026-10-01,4\n");
    expect(screen.queryByTestId("import-large")).toBeNull();
    fireEvent.click(screen.getByTestId("import-confirm"));
    expect(await screen.findByTestId("import-large")).toHaveTextContent(m.importLarge);
    // Not in the status region: it would be read again with every count.
    expect(screen.getByTestId("import-status")).not.toContainElement(screen.getByTestId("import-large"));
    finish();
    await waitFor(() => expect(screen.queryByTestId("import-large")).toBeNull());
  });

  it("days already in Moodbow are reported as skipped, and only that (no kept line: nothing new on them; decision 214)", async () => {
    importCheckIns.mockResolvedValueOnce({ status: "ok", written: ["2026-10-01"], skipped: 1 });
    renderIt();
    await choose("date,mood\n2026-10-01,4\n2026-10-02,3\n");
    fireEvent.click(screen.getByTestId("import-confirm"));
    await settle();
    expect(screen.getByTestId("import-skipped")).toHaveTextContent("1 day skipped (already in Moodbow).");
    expect(screen.queryByTestId("import-kept-existing")).toBeNull();
  });

  it("a day whose check-in was kept but whose note was imported: counted, and one line says why its mood is the old one (C4, UX)", async () => {
    importCheckIns.mockResolvedValueOnce({ status: "ok", written: ["2026-10-01"], skipped: 1 });
    renderIt();
    await choose("date,mood,note\n2026-10-01,4,\n2026-10-02,3,A new note\n");
    fireEvent.click(screen.getByTestId("import-confirm"));
    await settle();
    expect(screen.getByTestId("import-done")).toHaveTextContent("Done. 2 days are in your Timeline.");
    expect(screen.queryByTestId("import-skipped")).toBeNull();
    expect(screen.getByTestId("import-kept-existing")).toHaveTextContent(messages.me.importKeptExisting);
  });

  it("no such line when every check-in was new", async () => {
    renderIt();
    await choose("date,mood\n2026-10-01,4\n");
    fireEvent.click(screen.getByTestId("import-confirm"));
    await settle();
    expect(screen.queryByTestId("import-kept-existing")).toBeNull();
  });

  it("an ambiguous file: the DMY/MDY radio, DMY first; switching re-reads the dates", async () => {
    renderIt();
    await choose("date,mood\n03/10/2026,3\n05/09/2026,4\n");
    expect(screen.getByTestId("import-date-dmy")).toBeChecked();
    expect(screen.getByTestId("import-summary")).toHaveTextContent("from 5 Sept 2026 to 3 Oct 2026");
    fireEvent.click(screen.getByTestId("import-date-mdy"));
    expect(screen.getByTestId("import-summary")).toHaveTextContent("from 10 Mar 2026 to 9 May 2026");
  });

  it("custom Daylio moods: matched to a level before importing (H2)", async () => {
    renderIt();
    await choose("full_date,date,weekday,time,mood,activities,note_title,note\n2026-10-10,x,x,9:00 am,ecstatic,,,\n");
    expect(screen.getByTestId("import-moods")).toHaveTextContent(m.importMapMoods);
    // Nothing chosen yet: "Choose a mood…", and Import disabled (reviewer #92 B4).
    expect(screen.getByTestId("import-mood-0")).toHaveValue("");
    expect(screen.getByRole("option", { name: m.importMapChoose })).toBeDisabled();
    expect(screen.getByTestId("import-confirm")).toBeDisabled();
    fireEvent.change(screen.getByTestId("import-mood-0"), { target: { value: "5" } });
    expect(screen.getByTestId("import-confirm")).toBeEnabled();
    fireEvent.click(screen.getByTestId("import-confirm"));
    await settle();
    expect(importCheckIns).toHaveBeenCalledWith([{ date: "2026-10-10", mood: 5 }]);
  });

  it("an unreadable file (another encoding, no header): importError, nothing written", async () => {
    renderIt();
    await choose(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0xff, 0xfe, 0x00]));
    expect(screen.getByTestId("import-error")).toHaveTextContent(m.importError);
    await choose("2026-10-01,3\n2026-10-02,4\n");
    expect(screen.getByTestId("import-error")).toBeInTheDocument();
    expect(importCheckIns).not.toHaveBeenCalled();
  });

  it("a crisis phrase in an imported note: one quiet line at the end with Get help, no card per note", async () => {
    renderIt();
    await choose("date,mood,note\n2026-10-01,2,Some days I want to die.\n2026-10-02,3,A walk\n");
    fireEvent.click(screen.getByTestId("import-confirm"));
    await settle();
    expect(screen.getByTestId("import-crisis")).toHaveTextContent(m.importCrisisLine);
    expect(screen.getAllByTestId("import-get-help")).toHaveLength(1);
  });

  it("Cancel at the preview writes nothing and the picker can be used again", async () => {
    renderIt();
    await choose("date,mood\n2026-10-01,4\n");
    fireEvent.click(screen.getByTestId("import-cancel"));
    expect(screen.queryByTestId("import-preview")).toBeNull();
    expect(importCheckIns).not.toHaveBeenCalled();
  });

  it("a failed batch: what's written stays, and it says so: the same file again finishes (never 'couldn't read this file')", async () => {
    importEntries.mockResolvedValueOnce({ status: "error" });
    renderIt();
    await choose("date,mood,note\n2026-10-01,4,A walk\n");
    fireEvent.click(screen.getByTestId("import-confirm"));
    await settle();
    const failed = screen.getByTestId("import-failed");
    expect(failed).toHaveTextContent(m.importStopped);
    expect(failed).not.toHaveTextContent(m.importError);
    expect(screen.queryByTestId("import-offline")).toBeNull();
  });

  it("a batch that never answers: after the wait it stops (importStopped), safe to run again (the timeout audit)", async () => {
    importCheckIns.mockImplementationOnce(() => new Promise(() => {}));
    renderIt();
    await choose("date,mood,note\n2026-10-01,4,A walk\n");
    fireEvent.click(screen.getByTestId("import-confirm"));
    expect(await screen.findByTestId("import-failed", {}, { timeout: 2000 })).toHaveTextContent(m.importStopped);
    expect(importEntries).not.toHaveBeenCalled();
  });

  describe("notes already in the account (1.1 P M1)", () => {
    const OURS = "date,mood,mood_word,sleep_hours,sleep_quality,movement_minutes,stress,moment,note";
    const FILE = [OURS, "2026-10-01,4,Good,,,,,,Same", "2026-10-01,4,Good,,,,,,Same", "2026-10-02,3,Okay,,,,,,Other"].join("\n");

    it("counted once, before anything is written, for the file's days", async () => {
      const order: string[] = [];
      existingNoteCounts.mockImplementation(async () => (order.push("counts"), { status: "ok", counts: [] }));
      importCheckIns.mockImplementation(async (days: { date: string }[]) => (order.push("checkins"), { status: "ok", written: days.map((d) => d.date), skipped: 0 }));
      renderIt();
      await choose(FILE);
      fireEvent.click(screen.getByTestId("import-confirm"));
      await settle();
      expect(order[0]).toBe("counts");
      expect(existingNoteCounts).toHaveBeenCalledTimes(1);
      expect(existingNoteCounts).toHaveBeenCalledWith(["2026-10-01", "2026-10-02"]);
    });

    it("(a) the same account, its own export again: 0 notes and 0 check-ins added; the days are 'already in Moodbow'", async () => {
      existingNoteCounts.mockResolvedValue({ status: "ok", counts: [["2026-10-01|Same", 2], ["2026-10-02|Other", 1]] });
      importCheckIns.mockImplementation(async (days: { date: string }[]) => ({ status: "ok", written: [], skipped: days.length }));
      renderIt();
      await choose(FILE);
      fireEvent.click(screen.getByTestId("import-confirm"));
      await settle();
      expect(importEntries).not.toHaveBeenCalled();
      // Nothing new: one line, not "0 days are in your Timeline" + the skipped count (UX, 1.1 §K).
      expect(screen.getByTestId("import-nothing-new")).toHaveTextContent(m.importNothingNew);
      expect(screen.queryByTestId("import-done")).toBeNull();
      expect(screen.queryByTestId("import-skipped")).toBeNull();
      expect(screen.queryByTestId("import-kept-existing")).toBeNull();
    });

    it("(b) a fresh account gets both copies of a doubled note", async () => {
      renderIt();
      await choose(FILE);
      fireEvent.click(screen.getByTestId("import-confirm"));
      await settle();
      const sent = importEntries.mock.calls.flatMap((c) => c[0] as { body: string }[]);
      expect(sent.map((e) => e.body)).toEqual(["Same", "Same", "Other"]);
    });

    it("(c)/(d) an account with 1 copy, a file with 2: exactly 1 sent (a resumed run adds the rest, no duplicates)", async () => {
      existingNoteCounts.mockResolvedValue({ status: "ok", counts: [["2026-10-01|Same", 1], ["2026-10-02|Other", 1]] });
      renderIt();
      await choose(FILE);
      fireEvent.click(screen.getByTestId("import-confirm"));
      await settle();
      const sent = importEntries.mock.calls.flatMap((c) => c[0] as { date: string; body: string }[]);
      expect(sent.map((e) => [e.date, e.body])).toEqual([["2026-10-01", "Same"]]);
    });

    it("(e) the same text on another day is not a copy", async () => {
      existingNoteCounts.mockResolvedValue({ status: "ok", counts: [["2026-10-02|Same", 1]] });
      renderIt();
      await choose(FILE);
      fireEvent.click(screen.getByTestId("import-confirm"));
      await settle();
      const sent = importEntries.mock.calls.flatMap((c) => c[0] as { body: string }[]);
      expect(sent.map((e) => e.body)).toEqual(["Same", "Same", "Other"]);
    });

    it("the count can't be read: nothing is written, and it says the import stopped", async () => {
      existingNoteCounts.mockResolvedValue({ status: "error" });
      renderIt();
      await choose(FILE);
      fireEvent.click(screen.getByTestId("import-confirm"));
      await settle();
      expect(importCheckIns).not.toHaveBeenCalled();
      expect(importEntries).not.toHaveBeenCalled();
      expect(screen.getByTestId("import-failed")).toHaveTextContent(m.importStopped);
    });
  });

  it("stopped part-way while offline: errOffline first, then importStopped", async () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
    importEntries.mockRejectedValueOnce(new Error("Failed to fetch"));
    renderIt();
    await choose("date,mood,note\n2026-10-01,4,A walk\n");
    fireEvent.click(screen.getByTestId("import-confirm"));
    await settle();
    const failed = screen.getByTestId("import-failed");
    expect(failed.textContent).toBe(`${messages.ai.errOffline}${m.importStopped}`);
    delete (navigator as { onLine?: boolean }).onLine;
  });
  it("\"Don't import\" is an explicit choice too: Import enabled, and that day gets no mood", async () => {
    renderIt();
    await choose("full_date,date,weekday,time,mood,activities,note_title,note\n2026-10-10,x,x,9:00 am,ecstatic,,,A note\n");
    fireEvent.change(screen.getByTestId("import-mood-0"), { target: { value: "skip" } });
    fireEvent.click(screen.getByTestId("import-confirm"));
    await settle();
    expect(importCheckIns).not.toHaveBeenCalled();
    expect(importEntries).toHaveBeenCalledTimes(1);
  });

  it("a double click starts one import (reviewer #92 B1)", async () => {
    let release!: () => void;
    importCheckIns.mockImplementationOnce(() => new Promise((r) => (release = () => r({ status: "ok", written: ["2026-10-01"], skipped: 0 }))));
    renderIt();
    await choose("date,mood\n2026-10-01,4\n");
    const confirm = screen.getByTestId("import-confirm");
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await settle();
    await act(async () => release());
    expect(importCheckIns).toHaveBeenCalledTimes(1);
  });

  it("while importing, leaving the page asks first", async () => {
    let release!: () => void;
    importCheckIns.mockImplementationOnce(() => new Promise((r) => (release = () => r({ status: "ok", written: ["2026-10-01"], skipped: 0 }))));
    renderIt();
    await choose("date,mood\n2026-10-01,4\n");
    fireEvent.click(screen.getByTestId("import-confirm"));
    await settle();
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    await act(async () => release());
  });

  it("over 10 MB: refused before the file is read (reviewer #92 B2)", async () => {
    renderIt();
    const file = new File(["date,mood\n"], "big.csv", { type: "text/csv" });
    Object.defineProperty(file, "size", { value: 10 * 1024 * 1024 + 1 });
    const read = vi.spyOn(file, "arrayBuffer");
    await act(async () => {
      fireEvent.change(screen.getByTestId("import-file"), { target: { files: [file] } });
    });
    expect(read).not.toHaveBeenCalled();
    expect(screen.getByTestId("import-error")).toHaveTextContent(m.importError);
  });

  it("an unterminated quote: importError (reviewer #92 B3)", async () => {
    renderIt();
    await choose('date,mood,note\n2026-10-01,3,"never closed\n');
    expect(screen.getByTestId("import-error")).toBeInTheDocument();
  });

  it("stopped part-way: the crisis line still shows if a note that was written matched (reviewer #92 B5)", async () => {
    importEntries.mockImplementationOnce(async (entries: { id: string }[]) => ({ status: "ok", written: entries.map((e) => e.id), skipped: 0 }));
    const notes = Array.from({ length: 101 }, (_, i) => `2026-${String(1 + Math.floor(i / 28)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")},3,${i === 0 ? "Some days I want to die." : "A walk"}`);
    importEntries.mockResolvedValueOnce({ status: "error" });
    renderIt();
    await choose(["date,mood,note", ...notes].join("\n"));
    fireEvent.click(screen.getByTestId("import-confirm"));
    await settle();
    expect(screen.getByTestId("import-failed")).toBeInTheDocument();
    expect(screen.getByTestId("import-crisis")).toHaveTextContent(m.importCrisisLine);
  });

  it("only notes already there are skipped: the crisis line counts only what was written", async () => {
    importEntries.mockResolvedValueOnce({ status: "ok", written: [], skipped: 1 });
    importCheckIns.mockResolvedValueOnce({ status: "ok", written: [], skipped: 1 });
    renderIt();
    await choose("date,mood,note\n2026-10-01,2,Some days I want to die.\n");
    fireEvent.click(screen.getByTestId("import-confirm"));
    await settle();
    expect(screen.queryByTestId("import-crisis")).toBeNull();
    expect(screen.getByTestId("import-nothing-new")).toHaveTextContent(m.importNothingNew);
  });

  it("after a part-way stop, days not reached yet aren't called already in Moodbow (reviewer #92)", async () => {
    importCheckIns.mockResolvedValueOnce({ status: "ok", written: [], skipped: 1 });
    importEntries.mockResolvedValueOnce({ status: "error" });
    renderIt();
    await choose("date,mood,note\n2026-10-01,3,\n2026-10-02,,A note\n");
    fireEvent.click(screen.getByTestId("import-confirm"));
    await settle();
    expect(screen.getByTestId("import-failed")).toBeInTheDocument();
    expect(screen.getByTestId("import-skipped")).toHaveTextContent("1 day skipped (already in Moodbow).");
  });

  it("a notes-only file counts its days (M-a)", async () => {
    renderIt();
    await choose("date,mood,note\n2026-10-01,,A walk\n2026-10-02,,Tea\n");
    fireEvent.click(screen.getByTestId("import-confirm"));
    await settle();
    expect(importCheckIns).not.toHaveBeenCalled();
    expect(screen.getByTestId("import-done")).toHaveTextContent("Done. 2 days are in your Timeline.");
  });
});
