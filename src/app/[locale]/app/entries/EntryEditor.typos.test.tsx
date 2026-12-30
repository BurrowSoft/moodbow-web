import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import messages from "@/messages/en.json";
import type { Entry } from "@/lib/journal/entry";

// A help card that comes later, by itself (useWordCheck), while a question is open or the page already goes. The check
// stands in here: it says no at the tap and keeps what to call when the typo rule's part arrives.
const later: (() => void)[] = [];
const check = (_flags: unknown, late?: () => void) => {
  if (late) later.push(late);
  return false;
};
vi.mock("@/lib/safety/useWordCheck", () => ({ useWordCheck: () => ({ keywords: null, check }) }));
const saveEntry = vi.fn();
const push = vi.fn();
vi.mock("./actions", () => ({
  saveEntry: (...args: unknown[]) => saveEntry(...args),
  deleteEntry: vi.fn(),
  getEntry: async () => ({ status: "ok", entry: null }),
}));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push }), Link: ({ children }: { children: React.ReactNode }) => <a href="#top">{children}</a> }));
const { EntryEditor } = await import("./EntryEditor");

const ID = "11111111-1111-4111-8111-111111111111";
const TEXT = "Dear me, tall trees.";
const entry = (body: string): Entry => ({ id: ID, entry_date: "2026-10-02", body, is_moment: false, updated_at: "2026-10-02T20:00:00Z" });
const renderEditor = (initial: Entry | null) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <EntryEditor initial={initial} newId={ID} uid="u1" today="2026-10-02" />
    </NextIntlClientProvider>,
  );
const write = () => fireEvent.change(screen.getByTestId("entry-text"), { target: { value: TEXT } });
const partArrives = () => act(async () => later.splice(0).forEach((late) => late()));

beforeEach(() => {
  later.length = 0;
  saveEntry.mockReset();
  push.mockReset();
  window.localStorage.clear();
});
afterEach(cleanup);

it.each([
  ["leave", null, "entry-cancel", "entry-leave-dialog"],
  ["delete", entry("Rain."), "entry-delete", "entry-delete-dialog"],
])("an open %s question makes way for the card, and the words stay", async (_which, initial, opens, question) => {
  saveEntry.mockRejectedValue(new Error("offline"));
  renderEditor(initial);
  write();
  fireEvent.click(screen.getByTestId("entry-save"));
  await screen.findByTestId("entry-error");
  fireEvent.click(screen.getByTestId(opens));
  expect(screen.getByTestId(question)).toBeInTheDocument();
  expect(later.length).toBeGreaterThan(0);

  await partArrives();
  expect(screen.queryByTestId(question)).toBeNull();
  expect(screen.getByTestId("safety-card").closest("[inert]")).toBeNull();
  expect(screen.getByTestId("entry-text")).toHaveValue(TEXT);
  expect(push).not.toHaveBeenCalled();
});

it("saved, and the page already goes: no card that would vanish while they read", async () => {
  saveEntry.mockResolvedValue({ status: "saved", entry: entry(TEXT) });
  renderEditor(null);
  write();
  fireEvent.click(screen.getByTestId("entry-save"));
  await waitFor(() => expect(push).toHaveBeenCalledWith("/app"));
  expect(later.length).toBeGreaterThan(0);

  await partArrives();
  expect(screen.queryByTestId("safety-card")).toBeNull();
});

it("a save still on its way: the card opens, the save's answer doesn't take it away, and the page goes on once it's closed", async () => {
  let answer: (value: unknown) => void = () => {};
  saveEntry.mockReturnValue(new Promise((done) => (answer = done)));
  renderEditor(null);
  write();
  fireEvent.click(screen.getByTestId("entry-save"));
  await waitFor(() => expect(saveEntry).toHaveBeenCalledTimes(1));

  await partArrives();
  expect(screen.getByTestId("safety-card")).toBeInTheDocument();
  await act(async () => answer({ status: "saved", entry: entry(TEXT) }));
  expect(screen.getByTestId("safety-card")).toBeInTheDocument();
  expect(push).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId("safety-close"));
  expect(push.mock.calls).toEqual([["/app"]]);
});
