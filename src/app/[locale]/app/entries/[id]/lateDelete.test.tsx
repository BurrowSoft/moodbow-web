import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { startTransition, useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en.json";
import { localKey } from "@/lib/localData";
import { helpCardOpened } from "@/lib/safety/helpCardShown";
import type { Entry } from "@/lib/journal/entry";
import { AnnounceContext, FocusTitleContext } from "../../Announcer";

// Delete's answer, by the page they're on when it comes (UX, 25 Dec): a list of entries is read again, without this one,
// and any other page is left alone. The server's half is in ../entries.test.ts.
const deleteEntry = vi.fn();
const push = vi.fn();
const refresh = vi.fn();
const announce = vi.fn();
const focusTitle = vi.fn();
vi.mock("../actions", () => ({ saveEntry: vi.fn(), getEntry: vi.fn(), deleteEntry: (...args: unknown[]) => deleteEntry(...args) }));
vi.mock("../reflectActions", () => ({ reflectOnEntry: vi.fn(), deleteReflection: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/" }));
vi.mock("./pictureActions", () => ({ deletePicture: vi.fn() }));
vi.mock("@/lib/journal/pictureEncode", () => ({ encodeForUpload: vi.fn() }));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push, refresh }),
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const { EntryScreen } = await import("./EntryScreen");

const ENTRY: Entry = { id: "33333333-3333-4333-8333-333333333333", entry_date: "2026-10-01", body: "Calm day.", is_moment: false, updated_at: "2026-10-01T20:00:00Z" };
const PAGE = `/app/entries/${ENTRY.id}`;
const LISTS = ["/app", "/fr/app", "/app/timeline", "/pt-br/app/timeline", "/app/timeline/2026-10-02", "/app/insights", "/app/insights/reflections"];
const OTHERS = ["/app/write", "/fr/app/write/good-things", "/app/entries/11111111-2222-4333-8444-555555555555", "/app/insights/review", "/app/me/letters", "/help"];

const goTo = (path: string) => window.history.replaceState(null, "", path);
const redirectTo = (url: string) => () => Promise.reject(Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;push;${url};303;` }));
const click = (testId: string) => fireEvent.click(screen.getByTestId(testId));
// Both of an entry's Deletes: the view's ⋯ menu, and the editor's.
const WAYS = {
  "the ⋯ menu": {
    enter: () => {},
    ask: () => {
      click("entry-more");
      click("entry-menu-delete");
    },
    error: "entry-delete-error",
  },
  "the editor": { enter: () => click("entry-view-edit"), ask: () => click("entry-delete"), error: "entry-error" },
};

// The rest of the site around the page: a tab, whose page change is a transition, as Next's are.
function Site({ children }: { children: ReactNode }) {
  const [left, setLeft] = useState(false);
  return (
    <>
      <button type="button" data-testid="tab" onClick={() => startTransition(() => setLeft(true))} />
      {left ? <p data-testid="elsewhere" /> : children}
    </>
  );
}

const wait = (ms: number) => (vi.isFakeTimers() ? vi.advanceTimersByTimeAsync(ms) : new Promise<void>((r) => setTimeout(r, ms)));

// Delete is confirmed on the entry's page, and is still out. come: its answer. typed: written in the editor first, not saved.
function deleteOut(way: (typeof WAYS)[keyof typeof WAYS], answer: () => Promise<unknown>, typed?: string) {
  goTo(PAGE);
  let come = () => {};
  const left = new Promise<void>((go) => (come = go));
  deleteEntry.mockImplementation(() => left.then(answer));
  render(
    <AnnounceContext.Provider value={announce}>
      <FocusTitleContext.Provider value={focusTitle}>
        <NextIntlClientProvider locale="en" messages={messages}>
          <Site>
            <EntryScreen entry={ENTRY} checkIn={null} from="/app/timeline" backLabel="Back to Timeline" dateLocaleTag="en-US" uid="u1" today="2026-10-02" reflect={null} />
          </Site>
        </NextIntlClientProvider>
      </FocusTitleContext.Provider>
    </AnnounceContext.Provider>,
  );
  way.enter();
  if (typed) fireEvent.change(screen.getByTestId("entry-text"), { target: { value: typed } });
  way.ask();
  click("entry-delete-confirm");
  expect(deleteEntry).toHaveBeenCalledTimes(1);
  return async (ms = 0) => {
    come();
    await act(async () => {
      await wait(ms);
    });
  };
}

// They're on `path` when the answer comes: how often a list was read again, what was said, and how often the next page's
// title was asked to take the focus.
async function answeredOn(path: string, way: (typeof WAYS)[keyof typeof WAYS], answer: () => Promise<unknown>) {
  const come = deleteOut(way, answer);
  goTo(path);
  await come();
  const seen = { refresh: refresh.mock.calls.length, said: announce.mock.calls.flat(), title: focusTitle.mock.calls.length };
  cleanup();
  for (const mock of [refresh, announce, focusTitle, deleteEntry]) mock.mockReset();
  return seen;
}

beforeEach(() => {
  for (const mock of [deleteEntry, push, refresh, announce, focusTitle]) mock.mockReset();
  window.localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  goTo("/");
});

const said = [messages.entry.entryDeletedAnnounce];

describe.each(Object.entries(WAYS))("a late Delete, from %s", (_, way) => {
  it("sent from the page they went to, so it's just gone: a list is read again once, any other page isn't", async () => {
    const deleted = async () => ({ status: "deleted" });
    for (const path of LISTS) expect(await answeredOn(path, way, deleted), path).toEqual({ refresh: 1, said, title: 0 });
    for (const path of OTHERS) expect(await answeredOn(path, way, deleted), path).toEqual({ refresh: 0, said, title: 0 });
    expect(push).not.toHaveBeenCalled();
  });

  it("already on its way when they left, so it answers with the way back: the same; only from the entry's own page does the focus go to the next page's title", async () => {
    for (const path of LISTS) expect(await answeredOn(path, way, redirectTo("/app/timeline")), path).toEqual({ refresh: 1, said, title: 0 });
    for (const path of OTHERS) expect(await answeredOn(path, way, redirectTo("/app/timeline")), path).toEqual({ refresh: 0, said, title: 0 });
    expect(await answeredOn(PAGE, way, redirectTo("/app/timeline"))).toEqual({ refresh: 0, said, title: 1 });
    expect(push).not.toHaveBeenCalled();
  });

  it("not deleted, or the session ended: nothing is read again, and nothing said", async () => {
    for (const answer of [async () => ({ status: "error" }), () => Promise.reject(new TypeError("Failed to fetch")), redirectTo("/sign-in?signed_out=session")]) {
      expect(await answeredOn("/app", way, answer)).toEqual({ refresh: 0, said: [], title: 0 });
    }
  });

  it("a tab tapped while Delete is out opens at once: it doesn't wait for the answer", async () => {
    const come = deleteOut(way, async () => ({ status: "deleted" }));
    await act(async () => click("tab"));
    expect(screen.getByTestId("elsewhere")).toBeInTheDocument();
    goTo("/app/timeline");
    await come();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("pressed again while it's out: sent once; not deleted, the page says so and Delete works again", async () => {
    const come = deleteOut(way, async () => ({ status: "error" }));
    way.ask();
    click("entry-delete-confirm");
    expect(deleteEntry).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId(way.error)).toBeNull();
    await come();
    expect(screen.getByTestId(way.error)).toHaveTextContent(messages.today.errGeneric);
    way.ask();
    click("entry-delete-confirm");
    expect(deleteEntry).toHaveBeenCalledTimes(2);
  });

  it("a help card is open on the list: it's read again once the card is closed", async () => {
    const come = deleteOut(way, async () => ({ status: "deleted" }));
    goTo("/app");
    const closeCard = helpCardOpened();
    await come();
    expect(refresh).not.toHaveBeenCalled();
    closeCard();
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe("Delete from the editor, with text that isn't saved", () => {
  const TYPED = "Calm day. And a walk.";
  const draft = () => JSON.parse(window.localStorage.getItem(localKey("draft-entry", "u1", ENTRY.id)) ?? "null") as { body: string } | null;

  it("it fails after they've left the page, or the session ended: the text is still a draft", async () => {
    for (const answer of [async () => ({ status: "error" }), () => Promise.reject(new TypeError("Failed to fetch")), redirectTo("/sign-in?signed_out=session")]) {
      const come = deleteOut(WAYS["the editor"], answer, TYPED);
      await act(async () => click("tab"));
      expect(screen.getByTestId("elsewhere")).toBeInTheDocument();
      goTo("/app");
      await come();
      expect(draft()?.body).toBe(TYPED);
      cleanup();
      deleteEntry.mockReset();
      window.localStorage.clear();
    }
  });

  it("the entry is gone: no draft of it is left, whether they've left or not", async () => {
    for (const leaves of [true, false]) {
      const come = deleteOut(WAYS["the editor"], async () => ({ status: "deleted" }), TYPED);
      if (leaves) await act(async () => click("tab"));
      expect(draft()?.body).toBe(TYPED);
      await come();
      expect(draft()).toBeNull();
      cleanup();
      expect(draft()).toBeNull();
      deleteEntry.mockReset();
    }
  });

  it("gone within the two seconds the autosave waits: it doesn't write the draft again", async () => {
    vi.useFakeTimers();
    const come = deleteOut(WAYS["the editor"], async () => ({ status: "deleted" }), TYPED);
    await come(5000);
    expect(screen.getByTestId("entry-text")).toBeInTheDocument();
    expect(draft()).toBeNull();
  });
});
