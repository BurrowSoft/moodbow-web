import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en.json";
import { CRISIS_KEYWORDS } from "@/lib/safety/keywords";
import { boCardMayOpen, type BoMessage } from "@/lib/journal/bo";
import { localKey } from "@/lib/localData";
import { BoConversation } from "./BoConversation";

const prepare = vi.fn(async (_file: File): Promise<unknown> => ({ ok: true, blob: new Blob(["jpeg"]), base64: "QUJD", width: 10, height: 10 }));
vi.mock("@/lib/journal/boPicture", () => ({ BO_PICTURE_ACCEPT: "image/jpeg", preparePicture: (file: File) => prepare(file) }));
let keyboard = false;
vi.mock("@/lib/ui/keyboardOpen", () => ({ useKeyboardOpen: () => keyboard }));

const give = vi.fn(async () => ({ ok: true }));
const report = vi.fn(async (_reply: object) => ({ ok: true }));
const clear = vi.fn(async () => ({ ok: true }));
vi.mock("./actions", () => ({ giveBoConsent: () => give(), reportBoReply: (reply: object) => report(reply), clearBoConversation: () => clear() }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

// Bo's screen against a stubbed /api/bo: the function's real contract isn't deployed
// yet (#182), so these prove the screen's side of supabase/contracts/bo.md only.
const b = messages.bo;
const ok = { status: "ok", available: true, pictures: false, maxChars: 2000 };
const reply = (over: object = {}) => ({ status: "ok", reply: "A reply", showHelp: false, openCard: false, conversationFull: false, ...over });
const flagged = CRISIS_KEYWORDS?.languages.en.phrases[0] as string;

let answers: unknown[];
let statusAnswer: unknown;
let calls: { action: string; client_key?: string; text?: string }[];

const UID = "0b5f2c1e-7d3a-4e8b-9c41-2a6f8e1d3b70";
const AGREED = localKey("bo-agreed", UID);
// What this browser holds: only ever the yes to Bo's text.
const stored = () => [...Object.keys(localStorage), ...Object.keys(sessionStorage)];

beforeEach(() => {
  // Agreed to Bo's text here before; the tests of the text itself take it out.
  localStorage.setItem(AGREED, "1");
  keyboard = false;
  answers = [];
  calls = [];
  statusAnswer = ok;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: { body: string }) => {
      const body = JSON.parse(init.body) as (typeof calls)[number];
      calls.push(body);
      if (body.action === "status") return { json: async () => statusAnswer };
      const next = answers.shift();
      if (next === "throw") throw new Error("offline");
      return { json: async () => next };
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function open(initial: BoMessage[] = [], consented = true, picturesAllowed = false) {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <BoConversation uid={UID} initial={initial} country="NZ" healthData consented={consented} picturesAllowed={picturesAllowed} />
    </NextIntlClientProvider>,
  );
  await waitFor(() => expect(calls.some((c) => c.action === "status")).toBe(true));
  await act(async () => {});
}

const type = (text: string) => fireEvent.change(screen.getByTestId("bo-text"), { target: { value: text } });
const send = async () => {
  fireEvent.click(screen.getByTestId("bo-send"));
  await act(async () => {});
};
const sends = () => calls.filter((c) => c.action === "send");

describe("BoConversation", () => {
  it("empty: the first line, the small line and the help button; a kept conversation instead of the first line", async () => {
    await open();
    expect(screen.getByText(b.firstLine)).toBeInTheDocument();
    expect(screen.getByTestId("bo-help")).toHaveAttribute("href", "/help/bo");
    expect(screen.getByTestId("bo-get-help")).toHaveTextContent(messages.me.meGetHelpNow);
    cleanup();
    await open([{ id: "1", author: "person", body: "Hello" }]);
    expect(screen.queryByText(b.firstLine)).toBeNull();
    expect(screen.getByText("Hello")).toBeInTheDocument();
  });

  it("the line and help stay in the header; the page marks itself and carries the health data link, as the footer goes", async () => {
    await open();
    const header = screen.getByTestId("bo-header");
    expect(header).toHaveTextContent(b.screenLine);
    expect(header).toContainElement(screen.getByTestId("bo-get-help"));
    expect(document.documentElement.dataset.boScreen).toBe("");
    expect(screen.getByTestId("bo-health-data")).toHaveTextContent(messages.common.consumerHealthData);
    cleanup();
    expect(document.documentElement.dataset.boScreen).toBeUndefined();
  });

  it("a header past a quarter of the window stops being pinned, and a row holds the line and help", async () => {
    const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(500);
    await open();
    expect(screen.getByTestId("bo-header")).not.toHaveClass("sticky");
    expect(screen.getByTestId("bo-get-help")).toBeInTheDocument();
    expect(screen.getByTestId("bo-get-help-end")).toBeInTheDocument();
    expect(screen.getByTestId("bo-end-row")).toHaveClass("sticky");
    expect(screen.getByTestId("bo-end-line")).toHaveTextContent(b.screenLine);
    expect(screen.getByTestId("bo-end")).toHaveClass("-mt-4");
    cleanup();
    height.mockReturnValue(60);
    await open();
    expect(screen.getByTestId("bo-header")).toHaveClass("sticky");
    expect(screen.queryByTestId("bo-get-help-end")).toBeNull();
    expect(screen.getByTestId("bo-end")).not.toHaveClass("-mt-4");
    height.mockRestore();
  });

  it("with the phone's keyboard up: the line and help sit just above the box, and nothing's pinned", async () => {
    keyboard = true;
    await open();
    const row = screen.getByTestId("bo-typing-row");
    expect(row).toHaveTextContent(b.screenLine);
    expect(row).toContainElement(screen.getByTestId("bo-get-help-typing"));
    expect(row.compareDocumentPosition(screen.getByTestId("bo-text")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId("bo-header")).not.toHaveClass("sticky");
    expect(screen.queryByTestId("bo-end-row")).toBeNull();
    fireEvent.click(screen.getByTestId("bo-get-help-typing"));
    expect(screen.getByTestId("safety-card")).toBeInTheDocument();
  });

  // What's visible with the keyboard up: 300 px, from `top` of the window. The row sits at `row`.
  const seen = { top: 0, row: 0 };
  const underKeyboard = async () => {
    const vv = Object.assign(new EventTarget(), { offsetLeft: 0, width: 360, height: 300, scale: 1 });
    Object.defineProperty(vv, "offsetTop", { get: () => seen.top });
    vi.stubGlobal("visualViewport", vv);
    keyboard = true;
    await open();
    screen.getByTestId("bo-typing-row").getBoundingClientRect = () => new DOMRect(0, seen.row, 360, 44);
    return async (row: number, top = 0) => {
      Object.assign(seen, { row, top });
      await act(async () => {
        window.dispatchEvent(new Event("scroll"));
        vv.dispatchEvent(new Event("scroll"));
        await new Promise((done) => requestAnimationFrame(done));
      });
      return screen.queryByTestId("bo-away-row");
    };
  };

  it("reading back with the keyboard up: a bar at the top of what's visible has the line and help", async () => {
    const scrollTo = await underKeyboard();
    expect(await scrollTo(200)).toBeNull();
    // Half behind the keyboard is out of sight too.
    expect(await scrollTo(280)).toHaveAttribute("data-edge", "top");
    const bar = await scrollTo(900, 120);
    expect(bar).toHaveTextContent(b.screenLine);
    expect(bar).toHaveStyle({ top: "120px", width: "360px" });
    expect(bar).toHaveClass("fixed");
    fireEvent.click(screen.getByTestId("bo-get-help-away"));
    expect(screen.getByTestId("safety-card")).toBeInTheDocument();
    expect(await scrollTo(200, 120)).toBeNull();
  });

  it("scrolled past the row: the bar is just above the keyboard, clear of the box and Send", async () => {
    const scrollTo = await underKeyboard();
    const bar = await scrollTo(-60, 10);
    expect(bar).toHaveAttribute("data-edge", "bottom");
    expect(bar).toHaveStyle({ top: "310px", transform: "translateY(-100%)" });
  });

  it("the bar at the bottom has its own height of room under Send, and only there", async () => {
    const tall = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.dataset.testid === "bo-away-row" ? 108 : 0;
    });
    try {
      const scrollTo = await underKeyboard();
      expect(screen.queryByTestId("bo-away-room")).toBeNull();
      await scrollTo(-60, 10);
      const room = screen.getByTestId("bo-away-room");
      expect(room).toHaveStyle({ height: "108px" });
      // No gap over it: the gap grows with the text.
      expect(room).toHaveClass("-mt-4");
      expect(screen.getByTestId("bo-end")).toHaveClass("-mt-4");
      expect(screen.getByTestId("bo-send").compareDocumentPosition(room) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      await scrollTo(900, 10);
      expect(screen.getByTestId("bo-away-row")).toHaveAttribute("data-edge", "top");
      expect(screen.queryByTestId("bo-away-room")).toBeNull();
    } finally {
      tall.mockRestore();
    }
  });

  // The card takes focus from the box, so the keyboard closes and these rows go. The card must not go with them.
  it.each(["bo-get-help-typing", "bo-get-help-away"])("help from %s: a press keeps focus in the box, and the card stays when the row goes", async (id) => {
    const scrollTo = await underKeyboard();
    if (id === "bo-get-help-away") await scrollTo(900);
    const help = screen.getByTestId(id);
    // false: its default, taking the focus, is prevented.
    expect(fireEvent.mouseDown(help)).toBe(false);
    fireEvent.click(help);
    expect(screen.getByTestId("safety-card")).toBeInTheDocument();
    keyboard = false;
    type("Hello");
    expect(screen.queryByTestId(id)).toBeNull();
    expect(screen.getByTestId("safety-card")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("safety-close"));
    expect(screen.queryByTestId("safety-card")).toBeNull();
  });

  it("without the keyboard there's no such bar", async () => {
    const scrollTo = await underKeyboard();
    cleanup();
    keyboard = false;
    await open();
    expect(await scrollTo(900)).toBeNull();
  });

  // UX, 15 Dec: no line about it in the conversation; the name at the top says it on every visit.
  it("a reply that still asks for the old notice: no line in the conversation, and nothing said back", async () => {
    await open();
    answers.push(reply({ showNotice: true }));
    type("Hello");
    await send();
    expect(screen.getByRole("log").children).toHaveLength(2);
    expect(calls.map((c) => c.action)).not.toContain("notice_shown");
  });

  it("with the keyboard up: two rows, a shorter box, and Send beside it", async () => {
    keyboard = true;
    await open();
    const box = screen.getByTestId("bo-text");
    expect(box).toHaveAttribute("rows", "2");
    expect(box).toHaveClass("max-h-[96px]");
    expect(box.closest("form")).toHaveClass("flex-row");
  });

  it("a failed send: the line is announced, the text stays, and focus returns to the box", async () => {
    await open();
    answers.push({ status: "error", code: "bo_failed" });
    type("Hello");
    await send();
    await new Promise((done) => requestAnimationFrame(done));
    await act(async () => {});
    expect(screen.getByRole("alert")).toHaveTextContent(b.failed);
    expect(screen.getByTestId("bo-text")).toHaveValue("Hello");
    expect(screen.getByTestId("bo-text")).toHaveFocus();
  });

  it("a reply: both messages show, the box empties, and a reply's markup stays text", async () => {
    await open();
    answers.push(reply({ reply: "<b>bold</b> https://example.com" }));
    type("Hello");
    await send();
    expect(screen.getByTestId("bo-message-person")).toHaveTextContent("Hello");
    const shown = screen.getByTestId("bo-message-ai");
    expect(shown).toHaveTextContent("<b>bold</b> https://example.com");
    expect(shown.querySelector("a, b")).toBeNull();
    expect(screen.getByTestId("bo-text")).toHaveValue("");
  });

  it("a failure keeps the message and Try again resends it with the same key; a changed message gets a new one", async () => {
    await open();
    answers.push({ status: "error", code: "bo_failed" }, reply());
    type("Hello");
    await send();
    expect(screen.getByTestId("bo-problem")).toHaveTextContent(b.failed);
    expect(screen.getByTestId("bo-text")).toHaveValue("Hello");
    expect(screen.getByTestId("bo-get-help")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("bo-retry"));
    await act(async () => {});
    expect(sends()[1].client_key).toBe(sends()[0].client_key);

    answers.push({ status: "error", code: "bo_failed" }, reply());
    type("One");
    await send();
    type("Two");
    await send();
    expect(sends()[3].client_key).not.toBe(sends()[2].client_key);
  });

  it("no answer: the client's own text, with Try again and help", async () => {
    await open();
    answers.push("throw");
    type("Hello");
    await send();
    expect(screen.getByTestId("bo-problem")).toHaveTextContent(b.failed);
    expect(screen.getByTestId("bo-retry")).toBeInTheDocument();
  });

  it.each([
    ["region_off", b.regionOff],
    ["bo_not_available", b.notAvailableNow],
    ["language_off", b.languageOff],
    ["age_off", b.ageOff],
    ["bo_off", b.boOff],
    ["bo_unavailable", b.notAvailableNow],
    ["needs_email", b.notAvailableNow],
  ])("%s closes the box and keeps help", async (code, line) => {
    await open();
    answers.push({ status: "error", code });
    type("Hello");
    await send();
    expect(screen.getByTestId("bo-problem")).toHaveTextContent(line);
    expect(screen.queryByTestId("bo-text")).toBeNull();
    expect(screen.queryByTestId("bo-retry")).toBeNull();
    expect(screen.getByTestId("bo-get-help")).toBeInTheDocument();
  });

  it("region_unknown: the line and help, and Try again looks again, with the text still there", async () => {
    await open();
    answers.push({ status: "error", code: "region_unknown" });
    type("Hello");
    await send();
    expect(screen.getByTestId("bo-problem")).toHaveTextContent(b.regionUnknown);
    expect(screen.queryByTestId("bo-text")).toBeNull();
    expect(screen.getByTestId("bo-get-help")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("bo-retry"));
    await act(async () => {});
    expect(screen.queryByTestId("bo-problem")).toBeNull();
    expect(screen.getByTestId("bo-text")).toHaveValue("Hello");
  });

  it("the status call finds Bo off or unanswered, on opening: its line and help, no box", async () => {
    statusAnswer = { status: "error", code: "region_off" };
    await open();
    expect(screen.getByTestId("bo-problem")).toHaveTextContent(b.regionOff);
    expect(screen.queryByTestId("bo-text")).toBeNull();
    expect(screen.getByTestId("bo-get-help")).toBeInTheDocument();
    cleanup();
    statusAnswer = { status: "no_answer" };
    await open();
    expect(screen.getByTestId("bo-problem")).toHaveTextContent(b.regionUnknown);
  });

  it("known offline: no request, its line, help, and crisis words still open the card; Try again sends once back", async () => {
    await open();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    type(flagged);
    await send();
    expect(sends()).toHaveLength(0);
    expect(screen.getByTestId("bo-problem")).toHaveTextContent(b.offline);
    expect(screen.getByTestId("safety-card")).toBeInTheDocument();
    expect(screen.getByTestId("bo-get-help")).toBeInTheDocument();
    expect(screen.getByTestId("bo-text")).toHaveValue(flagged);
    online.mockReturnValue(true);
    answers.push(reply());
    fireEvent.click(screen.getByTestId("bo-retry"));
    await act(async () => {});
    expect(sends()).toHaveLength(1);
    online.mockRestore();
  });

  it("offline on opening: Try again looks again rather than sending nothing", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    statusAnswer = { status: "no_answer" };
    await open();
    expect(screen.getByTestId("bo-problem")).toHaveTextContent(b.offline);
    online.mockReturnValue(true);
    statusAnswer = ok;
    fireEvent.click(screen.getByTestId("bo-retry"));
    await act(async () => {});
    expect(screen.queryByTestId("bo-problem")).toBeNull();
    online.mockRestore();
  });

  it("changing the text clears a line about the last send", async () => {
    await open();
    answers.push({ status: "error", code: "bo_failed" });
    type("Hello");
    await send();
    expect(screen.getByTestId("bo-problem")).toBeInTheDocument();
    type("Hello there");
    expect(screen.queryByTestId("bo-problem")).toBeNull();
  });

  it("the day's limit: the kind line, with help", async () => {
    await open();
    answers.push({ status: "error", code: "daily_limit" });
    type("Hello");
    await send();
    expect(screen.getByTestId("bo-problem")).toHaveTextContent(b.dailyLimit);
    expect(screen.getByTestId("bo-get-help")).toBeInTheDocument();
  });

  it("too long: says so and Send is off, with nothing sent", async () => {
    await open();
    type("x".repeat(2001));
    expect(screen.getByTestId("bo-problem")).toHaveTextContent(b.tooLong);
    expect(screen.getByTestId("bo-send")).toBeDisabled();
    expect(sends()).toHaveLength(0);
  });

  it("crossing the limit with crisis words: the card opens, the text stays, nothing is sent", async () => {
    await open();
    const long = `${flagged} ${"x".repeat(2001)}`;
    type(long);
    expect(screen.getByTestId("safety-card")).toBeInTheDocument();
    expect(screen.getByTestId("bo-problem")).toHaveTextContent(b.tooLong);
    expect(screen.getByTestId("bo-text")).toHaveValue(long);
    expect(sends()).toHaveLength(0);
  });

  it("open_card opens the card; the message still sent", async () => {
    await open();
    answers.push(reply({ openCard: true }));
    type("Hello");
    await send();
    expect(screen.getByTestId("safety-card")).toBeInTheDocument();
    expect(sends()).toHaveLength(1);
  });

  it("a flagged message opens the card and still sends", async () => {
    await open();
    answers.push(reply());
    type(flagged);
    await send();
    expect(screen.getByTestId("safety-card")).toBeInTheDocument();
    expect(sends()).toHaveLength(1);
  });

  it("a full conversation says so, with help, and crisis words still open the card", async () => {
    await open();
    answers.push(reply({ conversationFull: true }));
    type(flagged);
    await send();
    expect(screen.getByTestId("bo-full")).toHaveTextContent(b.conversationFull);
    expect(screen.getByTestId("safety-card")).toBeInTheDocument();
    expect(screen.getByTestId("bo-get-help")).toBeInTheDocument();
  });

  it("no consent yet: the consent instead of the box, with the line and help, and Not now goes back", async () => {
    await open([], false);
    expect(screen.getByTestId("bo-consent")).toBeInTheDocument();
    expect(screen.queryByTestId("bo-text")).toBeNull();
    expect(screen.getByTestId("bo-header")).toHaveTextContent(b.screenLine);
    expect(screen.getByTestId("bo-get-help")).toBeInTheDocument();
    expect(screen.getByTestId("bo-consent-decline")).toHaveAttribute("href", "/app");
  });

  it("a yes opens the box; a failed save says so and stays", async () => {
    await open([], false);
    give.mockResolvedValueOnce({ ok: false });
    fireEvent.click(screen.getByTestId("bo-consent-accept"));
    await act(async () => {});
    expect(screen.getByTestId("bo-consent-failed")).toHaveTextContent(b.consentFailed);
    fireEvent.click(screen.getByTestId("bo-consent-accept"));
    await act(async () => {});
    expect(screen.queryByTestId("bo-consent")).toBeNull();
    expect(screen.getByTestId("bo-text")).toBeInTheDocument();
  });

  it("a yes asks the function for status again, as the status before consent can say less (app #228); a failed save doesn't", async () => {
    await open([], false);
    const statuses = () => calls.filter((c) => c.action === "status").length;
    expect(statuses()).toBe(1);
    give.mockResolvedValueOnce({ ok: false });
    fireEvent.click(screen.getByTestId("bo-consent-accept"));
    await act(async () => {});
    expect(statuses()).toBe(1);
    fireEvent.click(screen.getByTestId("bo-consent-accept"));
    await act(async () => {});
    await waitFor(() => expect(statuses()).toBe(2));
  });

  it("help_country: status's verified country first on the card, Me's below; a reply's, none included, wins (app #228)", async () => {
    statusAnswer = { ...ok, helpCountry: "TH" };
    await open();
    fireEvent.click(screen.getByTestId("bo-get-help"));
    expect(screen.getByTestId("safety-country")).toHaveTextContent("Thailand");
    expect(screen.getByTestId("safety-call-helpline")).toHaveAttribute("href", "tel:1323");
    expect(screen.getByTestId("safety-also-country")).toHaveTextContent("New Zealand");
    fireEvent.click(screen.getByTestId("safety-close"));
    // This message was checked with no verified country: the server's line used Me's, so the card does.
    answers.push(reply());
    type("Hello");
    await send();
    fireEvent.click(screen.getByTestId("bo-get-help"));
    expect(screen.queryByTestId("safety-also")).toBeNull();
    expect(screen.getByTestId("safety-call-helpline")).toHaveAttribute("href", "tel:1737");
  });

  it("a card opened by a reply names the reply's country first", async () => {
    await open();
    answers.push(reply({ openCard: true, helpCountry: "TH" }));
    type("Hello");
    await send();
    expect(screen.getByTestId("safety-card")).toBeInTheDocument();
    expect(screen.getByTestId("safety-country")).toHaveTextContent("Thailand");
    expect(screen.getByTestId("safety-also-country")).toHaveTextContent("New Zealand");
  });

  describe("Bo's text, once (the app's rule)", () => {
    it("AI already on, never agreed here, no conversation: the text first; the yes is kept, so it isn't shown again", async () => {
      localStorage.removeItem(AGREED);
      await open();
      expect(screen.getByTestId("bo-consent")).toBeInTheDocument();
      expect(screen.queryByTestId("bo-text")).toBeNull();
      expect(localStorage.getItem(AGREED)).toBeNull();
      fireEvent.click(screen.getByTestId("bo-consent-accept"));
      await act(async () => {});
      expect(screen.queryByTestId("bo-consent")).toBeNull();
      expect(screen.getByTestId("bo-text")).toBeInTheDocument();
      expect(localStorage.getItem(AGREED)).toBe("1");
      cleanup();
      await open();
      expect(screen.queryByTestId("bo-consent")).toBeNull();
      expect(screen.getByTestId("bo-text")).toBeInTheDocument();
    });

    it("a yes that isn't saved keeps nothing", async () => {
      localStorage.removeItem(AGREED);
      await open();
      give.mockResolvedValueOnce({ ok: false });
      fireEvent.click(screen.getByTestId("bo-consent-accept"));
      await act(async () => {});
      expect(screen.getByTestId("bo-consent-failed")).toBeInTheDocument();
      expect(localStorage.getItem(AGREED)).toBeNull();
    });

    it("another person's yes in this browser isn't theirs", async () => {
      localStorage.removeItem(AGREED);
      localStorage.setItem(localKey("bo-agreed", "someone-else"), "1");
      await open();
      expect(screen.getByTestId("bo-consent")).toBeInTheDocument();
      localStorage.removeItem(localKey("bo-agreed", "someone-else"));
    });

    it("a conversation, here or from the app: no text", async () => {
      localStorage.removeItem(AGREED);
      await open([{ id: "1", author: "person", body: "Hello" }]);
      expect(screen.queryByTestId("bo-consent")).toBeNull();
      expect(screen.getByTestId("bo-text")).toBeInTheDocument();
    });

    it("AI off in Me, agreed before: the text again, as AI needs a new yes", async () => {
      await open([{ id: "1", author: "person", body: "Hello" }], false);
      expect(screen.getByTestId("bo-consent")).toBeInTheDocument();
      expect(screen.queryByTestId("bo-text")).toBeNull();
    });

    it("until this browser has been asked (the server's page): neither the text nor the box", () => {
      const html = renderToString(
        <NextIntlClientProvider locale="en" messages={messages}>
          <BoConversation uid={UID} initial={[]} country="NZ" />
        </NextIntlClientProvider>,
      );
      expect(html).toContain("bo-get-help");
      expect(html).not.toContain("bo-consent");
      expect(html).not.toContain('"bo-text"');
    });
  });

  it("ai_consent_required on a send: the consent, and after a yes the text is still there", async () => {
    await open();
    answers.push({ status: "error", code: "ai_consent_required" });
    type("Hello");
    await send();
    expect(screen.getByTestId("bo-consent")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("bo-consent-accept"));
    await act(async () => {});
    expect(screen.getByTestId("bo-text")).toHaveValue("Hello");
  });

  it("Report on a kept reply sends its id, on this visit's reply its send's key, and says no one reads it right away", async () => {
    await open([{ id: "11111111-1111-4111-8111-111111111111", author: "ai", body: "Kept" }]);
    fireEvent.click(screen.getByTestId("bo-report"));
    await act(async () => {});
    expect(report).toHaveBeenLastCalledWith({ id: "11111111-1111-4111-8111-111111111111" });
    expect(screen.getByTestId("bo-report-done")).toHaveTextContent(b.reportScreen);
    expect(screen.getByTestId("bo-get-help")).toBeInTheDocument();
    answers.push(reply());
    type("Hello");
    await send();
    fireEvent.click(screen.getByTestId("bo-report"));
    await act(async () => {});
    expect(report).toHaveBeenLastCalledWith({ clientKey: sends()[0].client_key });
  });

  it("a failed report says so and can be tried again", async () => {
    await open([{ id: "1", author: "ai", body: "Kept" }]);
    report.mockResolvedValueOnce({ ok: false });
    fireEvent.click(screen.getByTestId("bo-report"));
    await act(async () => {});
    expect(screen.getByTestId("bo-report-failed")).toBeInTheDocument();
    expect(screen.getByTestId("bo-report")).toBeEnabled();
  });

  it("full: the reply shows, with no Report as it wasn't kept, then Export and Clear; Clear starts again", async () => {
    await open([{ id: "1", author: "person", body: "Earlier" }]);
    answers.push(reply({ conversationFull: true }));
    type("Hello");
    await send();
    expect(screen.getByTestId("bo-message-ai")).toHaveTextContent("A reply");
    expect(screen.queryByTestId("bo-report")).toBeNull();
    expect(screen.getByTestId("bo-full-export")).toHaveAttribute("href", "/app/me#me-your-data");
    fireEvent.click(screen.getByTestId("bo-full-clear"));
    fireEvent.click(screen.getByTestId("bo-clear-confirm"));
    await act(async () => {});
    expect(clear).toHaveBeenCalled();
    expect(screen.queryByTestId("bo-full")).toBeNull();
    expect(screen.queryByText("Earlier")).toBeNull();
    expect(screen.getByText(b.firstLine)).toBeInTheDocument();
  });

  describe("pictures", () => {
    const offered = { ...ok, pictures: true };
    const fileIn = (name = "x.jpg") => fireEvent.change(screen.getByTestId("bo-picture-input"), { target: { files: [new File(["x"], name, { type: "image/jpeg" })] } });
    const choose = async () => {
      fireEvent.click(screen.getByTestId("bo-picture-add"));
      fireEvent.click(screen.getByTestId("bo-picture-consent-accept"));
      fileIn();
      await act(async () => {});
    };
    beforeEach(() => {
      statusAnswer = offered;
      URL.createObjectURL = vi.fn(() => "blob:made-here");
      URL.revokeObjectURL = vi.fn();
    });

    it("not offered unless both the flag and the function say so", async () => {
      await open([], true, true);
      expect(screen.getByTestId("bo-picture-add")).toBeInTheDocument();
      cleanup();
      await open([], true, false);
      expect(screen.queryByTestId("bo-picture-add")).toBeNull();
      cleanup();
      statusAnswer = ok;
      await open([], true, true);
      expect(screen.queryByTestId("bo-picture-add")).toBeNull();
    });

    it("a file input with no capture, so no camera", async () => {
      await open([], true, true);
      expect(screen.getByTestId("bo-picture-input")).not.toHaveAttribute("capture");
      expect(screen.getByTestId("bo-picture-input")).toHaveAttribute("type", "file");
    });

    it("the first picture has its own moment; declining sends nothing, and text still works", async () => {
      await open([], true, true);
      fireEvent.click(screen.getByTestId("bo-picture-add"));
      expect(screen.getByTestId("bo-picture-consent-body")).toHaveTextContent("Anthropic");
      fireEvent.click(screen.getByTestId("bo-picture-consent-decline"));
      expect(screen.queryByTestId("bo-picture-consent")).toBeNull();
      expect(screen.queryByTestId("bo-picture-preview")).toBeNull();
      expect(sends()).toHaveLength(0);
      answers.push(reply());
      type("Hello");
      await send();
      expect(sends()[0]).not.toHaveProperty("picture");
    });

    it("sends only the re-encoded bytes, with no file name; shown for the visit; text is optional", async () => {
      await open([], true, true);
      await choose();
      expect(screen.getByTestId("bo-picture-preview")).toHaveAttribute("src", "blob:made-here");
      answers.push(reply());
      await send();
      expect(sends()[0]).toMatchObject({ text: "", picture: { media_type: "image/jpeg", data: "QUJD" } });
      expect(JSON.stringify(sends()[0])).not.toContain("x.jpg");
      expect(screen.getByTestId("bo-message-picture")).toHaveAttribute("src", "blob:made-here");
      expect(screen.queryByTestId("bo-picture-preview")).toBeNull();
    });

    it("what can't be decoded gets the kind line, and nothing goes out", async () => {
      prepare.mockResolvedValueOnce({ ok: false });
      await open([], true, true);
      await choose();
      expect(screen.getByTestId("bo-picture-unreadable")).toHaveTextContent(b.pictureUnreadable);
      expect(screen.getByTestId("bo-send")).toBeDisabled();
      expect(sends()).toHaveLength(0);
    });

    it("a retry sends the same key and the picture again", async () => {
      await open([], true, true);
      await choose();
      answers.push({ status: "error", code: "bo_failed" }, reply());
      await send();
      fireEvent.click(screen.getByTestId("bo-retry"));
      await act(async () => {});
      expect(sends()[1].client_key).toBe(sends()[0].client_key);
      expect(sends()[1]).toHaveProperty("picture");
    });

    it("the day's pictures used on a send: the line where attach was, said once, nothing to tap; help, and the text can still go", async () => {
      await open([], true, true);
      await choose();
      answers.push({ status: "error", code: "picture_limit" });
      type("Hello");
      await send();
      expect(screen.getByTestId("bo-picture-limit")).toHaveTextContent(b.pictureLimit);
      expect(screen.getByTestId("bo-picture-limit").tagName).toBe("P");
      expect(screen.queryByTestId("bo-problem")).toBeNull();
      expect(screen.queryByTestId("bo-picture-add")).toBeNull();
      expect(screen.queryByTestId("bo-picture-preview")).toBeNull();
      expect(screen.getByTestId("bo-text")).toHaveValue("Hello");
      expect(screen.getByTestId("bo-send")).toBeEnabled();
      expect(screen.getByTestId("bo-get-help")).toBeInTheDocument();
    });

    it("status says the day's pictures are used (024): the line instead of attach; any other no stays silent", async () => {
      statusAnswer = { ...ok, pictures: false, picturesLimit: true };
      await open([], true, true);
      expect(screen.getByTestId("bo-picture-limit")).toHaveTextContent(b.pictureLimit);
      expect(screen.queryByTestId("bo-picture-add")).toBeNull();
      cleanup();
      statusAnswer = { ...ok, pictures: false };
      await open([], true, true);
      expect(screen.queryByTestId("bo-picture-limit")).toBeNull();
      expect(screen.queryByTestId("bo-picture-add")).toBeNull();
    });

    it("the line is the flag's too: with pictures not allowed here, nothing", async () => {
      statusAnswer = { ...ok, pictures: false, picturesLimit: true };
      await open([], true, false);
      expect(screen.queryByTestId("bo-picture-limit")).toBeNull();
    });

    it("a picture added while a send waits stays attached when the reply comes (#210)", async () => {
      await open([], true, true);
      let answer: (value: unknown) => void = () => {};
      answers.push(new Promise((done) => (answer = done)));
      type("Hello");
      await send();
      expect(screen.getByTestId("bo-typing")).toBeInTheDocument();
      await choose();
      expect(screen.getByTestId("bo-picture-preview")).toBeInTheDocument();
      await act(async () => answer(reply()));
      await act(async () => {});
      expect(screen.getByTestId("bo-picture-preview")).toBeInTheDocument();
      const person = screen.getAllByTestId("bo-message-person");
      expect(person.at(-1)).not.toHaveAttribute("data-picture");
      expect(sends()[0]).not.toHaveProperty("picture");
    });

    it("crisis words with a picture still open the card", async () => {
      await open([], true, true);
      await choose();
      answers.push(reply());
      type(flagged);
      await send();
      expect(screen.getByTestId("safety-card")).toBeInTheDocument();
    });

    it("after a reload: the placeholder, never a picture", async () => {
      await open([{ id: "1", author: "person", body: "", hasPicture: true }], true, true);
      expect(screen.getByTestId("bo-message-photo")).toHaveTextContent(b.pictureStored);
      expect(screen.queryByTestId("bo-message-picture")).toBeNull();
    });

    it("the object URLs go with the screen, and nothing reaches browser storage", async () => {
      await open([], true, true);
      await choose();
      expect(stored()).toEqual([AGREED]);
      cleanup();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:made-here");
    });
  });

  it("closing the card puts focus back in the box", async () => {
    await open();
    answers.push(reply({ openCard: true }));
    type("Hello");
    await send();
    fireEvent.click(screen.getByTestId("safety-close"));
    await new Promise((done) => requestAnimationFrame(done));
    await act(async () => {});
    expect(screen.getByTestId("bo-text")).toHaveFocus();
  });

  it("the card doesn't reopen within ten minutes, and does after", () => {
    expect(boCardMayOpen(null, 1000)).toBe(true);
    expect(boCardMayOpen(0, 10 * 60_000 - 1)).toBe(false);
    expect(boCardMayOpen(0, 10 * 60_000)).toBe(true);
  });

  it("nothing about the text or a flag reaches browser storage", async () => {
    await open();
    answers.push(reply({ openCard: true, showHelp: true }));
    type("A marker in the box");
    expect(stored()).toEqual([AGREED]);
    await send();
    expect(stored()).toEqual([AGREED]);
  });
});

describe("BoConversation: the status asked before the yes, answered after the one asked with it", () => {
  it("the older answer is dropped: Bo stays open", async () => {
    const waiting: ((answer: unknown) => void)[] = [];
    vi.stubGlobal("fetch", vi.fn(async () => ({ json: () => new Promise((done) => waiting.push(done)) })));
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <BoConversation uid={UID} initial={[]} country="NZ" consented={false} />
      </NextIntlClientProvider>,
    );
    await act(async () => {});
    fireEvent.click(screen.getByTestId("bo-consent-accept"));
    await act(async () => {});
    expect(waiting).toHaveLength(2);
    await act(async () => waiting[1](ok));
    await act(async () => waiting[0]({ ...ok, available: false, reason: "bo_off" }));
    expect(screen.getByTestId("bo-send")).toBeInTheDocument();
    expect(screen.queryByTestId("bo-problem")).toBeNull();
  });
});

describe("BoConversation: where a send leaves the page (UX, #205)", () => {
  let moves: { to: string | undefined; block: ScrollLogicalPosition | undefined }[];
  let above: string[];
  const realRect = Element.prototype.getBoundingClientRect;
  beforeEach(() => {
    moves = [];
    above = [];
    Element.prototype.scrollIntoView = function (this: Element, options?: boolean | ScrollIntoViewOptions) {
      moves.push({ to: (this as HTMLElement).dataset.testid, block: (options as ScrollIntoViewOptions)?.block });
    };
    Element.prototype.getBoundingClientRect = function (this: Element) {
      return { top: above.includes((this as HTMLElement).dataset.testid ?? "") ? -139 : 200 } as DOMRect;
    };
  });
  afterEach(() => {
    delete (Element.prototype as Partial<Element>).scrollIntoView;
    Element.prototype.getBoundingClientRect = realRect;
  });
  const startOf = (id: string) => moves.filter((m) => m.block === "start" && m.to === id);
  // A reply whose reading runs this, as it comes, once Send has moved the page. Plain events:
  // fireEvent's act here ends the send's own act early, before the reply has landed.
  const whileItComes = (event: () => void) => ({
    ...reply(),
    get status() {
      event();
      moves = [];
      return "ok";
    },
  });

  it.each([
    ["a failed Send", "bo-problem", { status: "error", code: "bo_failed" }],
    ["a full conversation", "bo-full", reply({ conversationFull: true })],
  ])("%s starting above the window: the page goes to its start", async (_name, id, answer) => {
    above = [id];
    await open();
    answers.push(answer);
    type("Hello");
    await send();
    expect(startOf(id).length).toBeGreaterThan(0);
    expect(moves.at(-1)).toMatchObject({ to: id, block: "start" });
  });

  // From the server's page, as in a browser: the box isn't in it, and comes once this browser's yes is read.
  it("arriving: the page goes to its end again once the box is there", async () => {
    const page = (
      <NextIntlClientProvider locale="en" messages={messages}>
        <BoConversation uid={UID} initial={[]} country="NZ" />
      </NextIntlClientProvider>
    );
    const container = document.body.appendChild(document.createElement("div"));
    container.innerHTML = renderToString(page);
    expect(screen.queryByTestId("bo-send")).toBeNull();
    const withBox: boolean[] = [];
    Element.prototype.scrollIntoView = function (options?: boolean | ScrollIntoViewOptions) {
      if ((options as ScrollIntoViewOptions)?.block === "end") withBox.push(screen.queryByTestId("bo-send") !== null);
    };
    render(page, { container, hydrate: true });
    await act(async () => {});
    expect(screen.getByTestId("bo-send")).toBeInTheDocument();
    // Once, with the box there: not to the end of a page without it first.
    expect(withBox).toEqual([true]);
  });

  it("arriving at Bo's text with nothing said yet: the page stays at its top", async () => {
    above = ["bo-consent-text"];
    await open([], false);
    expect(screen.getByTestId("bo-consent")).toBeInTheDocument();
    expect(moves).toEqual([]);
    cleanup();
    // The same with AI already on.
    localStorage.removeItem(AGREED);
    await open();
    expect(screen.getByTestId("bo-consent")).toBeInTheDocument();
    expect(moves).toEqual([]);
  });

  it("the same at large text, with the text starting below the window: the page goes to its start", async () => {
    Element.prototype.getBoundingClientRect = () => ({ top: window.innerHeight + 40 }) as DOMRect;
    await open([], false);
    expect(moves).toEqual([{ to: "bo-consent-text", block: "start" }]);
  });

  it("what comes late on arriving places the page again: the row at the bottom, then the pictures", async () => {
    const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(500);
    const withRow: boolean[] = [];
    Element.prototype.scrollIntoView = function () {
      withRow.push(screen.queryByTestId("bo-end-row") !== null);
      moves.push({ to: (this as HTMLElement).dataset.testid, block: "end" });
    };
    await open();
    expect(withRow.at(-1)).toBe(true);
    height.mockRestore();
    cleanup();
    let answer: (status: unknown) => void = () => {};
    vi.stubGlobal("fetch", vi.fn(async () => ({ json: () => new Promise((done) => (answer = done)) })));
    const arrive = async () => {
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <BoConversation uid={UID} initial={[]} country="NZ" picturesAllowed />
        </NextIntlClientProvider>,
      );
      await act(async () => {});
      moves = [];
    };
    await arrive();
    await act(async () => answer({ ...ok, pictures: true }));
    expect(moves).toHaveLength(1);
    cleanup();
    // Not once the person has done something: the page stays where they are.
    await arrive();
    fireEvent.pointerDown(screen.getByTestId("bo-text"));
    await act(async () => answer({ ...ok, pictures: true }));
    expect(moves).toEqual([]);
  });

  it("the yes: the page goes to the box", async () => {
    await open([], false);
    fireEvent.click(screen.getByTestId("bo-consent-accept"));
    await act(async () => {});
    expect(screen.getByTestId("bo-send")).toBeInTheDocument();
    expect(moves.at(-1)).toMatchObject({ block: "end" });
  });

  it("Bo's text under a kept conversation, or after a send: the page goes to where the text starts", async () => {
    above = ["bo-consent-text"];
    await open([{ id: "1", author: "person", body: "Hello" }], false);
    expect(moves.at(-1)).toMatchObject({ to: "bo-consent-text", block: "start" });
    cleanup();
    await open();
    moves = [];
    answers.push({ status: "error", code: "ai_consent_required" });
    type("Hello");
    await send();
    expect(screen.getByTestId("bo-consent")).toBeInTheDocument();
    expect(moves.at(-1)).toMatchObject({ to: "bo-consent-text", block: "start" });
  });

  it("all of it in view: the page stays at its end", async () => {
    await open();
    answers.push({ status: "error", code: "bo_failed" });
    type("Hello");
    await send();
    expect(screen.getByTestId("bo-problem")).toBeInTheDocument();
    expect(moves.filter((m) => m.block === "start")).toEqual([]);
  });

  it("a new reply that doesn't fit: the page goes to its start", async () => {
    above = ["bo-message-ai"];
    await open();
    answers.push(reply());
    type("Hello");
    await send();
    expect(moves.at(-1)).toMatchObject({ to: "bo-message-ai", block: "start" });
  });

  it("a reply that fits: the page stays at its end", async () => {
    await open();
    answers.push(reply());
    type("Hello");
    await send();
    expect(moves.filter((m) => m.block === "start")).toEqual([]);
  });

  it("scrolled away while the reply came: the page stays where they went", async () => {
    above = ["bo-message-ai"];
    await open();
    answers.push(whileItComes(() => window.dispatchEvent(new Event("wheel"))));
    type("Hello");
    await send();
    expect(screen.getByTestId("bo-message-ai")).toBeInTheDocument();
    expect(moves).toEqual([]);
  });

  it.each([
    ["a finger", () => window.dispatchEvent(new Event("touchmove"))],
    ["a key", () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "PageUp" }))],
  ])("scrolled away by %s: the same", async (_name, scroll) => {
    above = ["bo-message-ai"];
    await open();
    answers.push(whileItComes(scroll));
    type("Hello");
    await send();
    expect(screen.getByTestId("bo-message-ai")).toBeInTheDocument();
    expect(moves).toEqual([]);
  });

  it("the page moving by itself, as when a phone's keyboard closes, isn't the person: it goes to the reply", async () => {
    above = ["bo-message-ai"];
    await open();
    answers.push(whileItComes(() => window.dispatchEvent(new Event("scroll"))));
    type("Hello");
    await send();
    expect(moves.at(-1)).toMatchObject({ to: "bo-message-ai", block: "start" });
  });

  it("an arrow key in the box isn't scrolling, and the next send starts afresh", async () => {
    above = ["bo-message-ai"];
    await open();
    answers.push(whileItComes(() => screen.getByTestId("bo-text").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }))));
    type("Hello");
    await send();
    expect(moves.at(-1)).toMatchObject({ to: "bo-message-ai", block: "start" });
    answers.push(whileItComes(() => window.dispatchEvent(new Event("wheel"))), reply());
    type("Again");
    await send();
    expect(screen.getAllByTestId("bo-message-ai")).toHaveLength(2);
    expect(moves).toEqual([]);
    type("Once more");
    await send();
    expect(moves.at(-1)).toMatchObject({ to: "bo-message-ai", block: "start" });
  });

  it("a kept conversation on opening isn't a new reply", async () => {
    above = ["bo-message-ai"];
    await open([{ id: "1", author: "ai", body: "Hello" }]);
    expect(startOf("bo-message-ai")).toEqual([]);
  });
});

describe("BoConversation: focus from Bo's button (UX, from A4)", () => {
  it("opened by the button: the heading has focus; leaving marks the way back", async () => {
    const boFocus = await import("./boFocus");
    boFocus.markOpenedByButton();
    await open();
    expect(screen.getByRole("heading", { level: 1, name: b.screenLine })).toHaveFocus();
    cleanup();
    expect(boFocus.takeLeftBo()).toBe(true);
  });

  it("opened any other way: focus isn't moved", async () => {
    await open();
    expect(screen.getByRole("heading", { level: 1, name: b.screenLine })).not.toHaveFocus();
  });
});

describe("BoConversation: what's typed while a send waits is kept (B5, on paper)", () => {
  const held = () => {
    let answer: (value: unknown) => void = () => {};
    answers.push(new Promise((done) => (answer = done)));
    return (value: unknown) => answer(value);
  };

  it("more typed after what went: only what went leaves the box", async () => {
    await open();
    const answer = held();
    type("Hello");
    fireEvent.click(screen.getByTestId("bo-send"));
    type("Hello and one more thing");
    await act(async () => answer(reply()));
    expect(screen.getByTestId("bo-text")).toHaveValue("and one more thing");
  });

  it("something else typed instead: it's all kept", async () => {
    await open();
    const answer = held();
    type("Hello");
    fireEvent.click(screen.getByTestId("bo-send"));
    type("Something else");
    await act(async () => answer(reply()));
    expect(screen.getByTestId("bo-text")).toHaveValue("Something else");
  });

  it("nothing typed meanwhile: the box empties, as before", async () => {
    await open();
    const answer = held();
    type("Hello");
    fireEvent.click(screen.getByTestId("bo-send"));
    await act(async () => answer(reply()));
    expect(screen.getByTestId("bo-text")).toHaveValue("");
  });
});
