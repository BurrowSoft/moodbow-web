import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en.json";
import { GetHelpNow, SafetyCard } from "@/components/SafetyCard";
import { afterHelpCard, helpCardOpened, keepHelpCard, takeHelpCardMark } from "./helpCardShown";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, prefetch, children, ...rest }: { href: string; prefetch?: boolean; children: React.ReactNode }) => (
    <a href={href} data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  ),
}));

const MARK = "moodbow.help-open";
const ENDED = "/sign-in?signed_out=session";
// What a server action throws when its answer sends the page on.
const sentTo = (url: string) => Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;replace;${url};307;` });
const wrap = (ui: React.ReactNode) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );
// A full page load: this tab's memory is new, its sessionStorage isn't.
const load = (url: string) => {
  cleanup();
  window.history.replaceState(null, "", url);
  takeHelpCardMark();
};
const signIn = () => wrap(<GetHelpNow country={null} testId="sign-in-get-help" counted neutral reopen />);
const card = () => screen.queryByTestId("safety-card");
const kept = () => Array.from({ length: window.sessionStorage.length }, (_, i) => window.sessionStorage.key(i)).map((key) => [key, window.sessionStorage.getItem(key!)]);
// A save's card is open, and the next answer sends the page on.
const endsUnderACard = (url = ENDED) => {
  wrap(<SafetyCard country="TH" onClose={() => {}} />);
  keepHelpCard(sentTo(url));
};

beforeEach(() => {
  window.sessionStorage.clear();
  load("/app");
});
afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

describe("the session ends while a help card is open (UX, 25 Dec)", () => {
  it("opened by a flagged save or by the help button: the same mark, and the same card at sign-in", () => {
    const goesOn = (open: () => void) => {
      load("/app/entries/new");
      open();
      keepHelpCard(sentTo(ENDED));
      const mark = kept();
      load(ENDED);
      signIn();
      return { mark, words: screen.getByTestId("safety-card").textContent };
    };
    const save = goesOn(() => wrap(<SafetyCard country="TH" onClose={() => {}} />));
    const button = goesOn(() => {
      wrap(<GetHelpNow country="NZ" testId="editor-help" counted neutral icon />);
      fireEvent.click(screen.getByTestId("editor-help"));
    });
    // Nothing else either: no time, no person, no country.
    expect(save.mark).toEqual([[MARK, "1"]]);
    expect(button).toEqual(save);
    expect(save.words).toContain(messages.safety.safetyBodyNeutral);
  });

  it("once: the mark is gone before the card shows; closed, it stays closed, and a reload or Back opens nothing", () => {
    endsUnderACard();
    load(ENDED);
    expect(kept()).toEqual([]);
    signIn();
    expect(card()).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("safety-close"));
    expect(card()).toBeNull();
    // The button itself still opens it.
    fireEvent.click(screen.getByTestId("sign-in-get-help"));
    expect(card()).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("safety-close"));
    expect(card()).toBeNull();
    load(ENDED);
    signIn();
    expect(card()).toBeNull();
  });

  it("a reload with the card open at sign-in: it isn't opened again", () => {
    endsUnderACard();
    load(ENDED);
    signIn();
    expect(card()).toBeInTheDocument();
    load(ENDED);
    signIn();
    expect(card()).toBeNull();
  });

  it("the focus is on its title, not in the email field", () => {
    endsUnderACard();
    load(ENDED);
    wrap(
      <>
        <input type="email" autoFocus />
        <GetHelpNow country={null} testId="sign-in-get-help" counted neutral reopen />
      </>,
    );
    expect(screen.getByRole("heading", { name: messages.safety.safetyTitle })).toHaveFocus();
  });

  it.each(["/sign-in?signed_out=account", "/fr/sign-in?signed_out=session"])("%s: the same", (url) => {
    endsUnderACard(url);
    load(url);
    signIn();
    expect(card()).toBeInTheDocument();
  });

  it.each(["/", "/app", "/help/get-help-now", "/sign-in", "/sign-in?signed_out=deleted"])("any other page (%s): the mark goes and nothing opens, there or at sign-in afterwards", (url) => {
    endsUnderACard();
    load(url);
    expect(kept()).toEqual([]);
    signIn();
    expect(card()).toBeNull();
    load(ENDED);
    signIn();
    expect(card()).toBeNull();
  });

  it("a help button that isn't sign-in's doesn't open by itself", () => {
    endsUnderACard();
    load(ENDED);
    wrap(<GetHelpNow country={null} testId="forgot-get-help" counted neutral />);
    expect(card()).toBeNull();
  });

  it("no card open, or one closed before the answer: no mark", () => {
    keepHelpCard(sentTo(ENDED));
    expect(kept()).toEqual([]);
    load("/app");
    wrap(<SafetyCard country="TH" onClose={() => {}} />);
    cleanup();
    keepHelpCard(sentTo(ENDED));
    expect(kept()).toEqual([]);
  });

  it.each([
    ["Close", () => fireEvent.click(screen.getByTestId("safety-close"))],
    ["Escape", () => fireEvent.keyDown(document.activeElement!, { key: "Escape" })],
  ])("closed with %s after the answer, while sign-in is still loading: it isn't opened again there", (_, close) => {
    wrap(<GetHelpNow country="NZ" testId="editor-help" counted neutral icon />);
    fireEvent.click(screen.getByTestId("editor-help"));
    keepHelpCard(sentTo(ENDED));
    expect(kept()).toEqual([[MARK, "1"]]);
    close();
    expect(card()).toBeNull();
    expect(kept()).toEqual([]);
    load(ENDED);
    signIn();
    expect(card()).toBeNull();
  });

  it("opened after the answer, while sign-in is still loading: it goes on there too; the page going away under it isn't a close", () => {
    keepHelpCard(sentTo(ENDED));
    wrap(<GetHelpNow country="NZ" testId="editor-help" counted neutral icon />);
    expect(kept()).toEqual([]);
    fireEvent.click(screen.getByTestId("editor-help"));
    expect(kept()).toEqual([[MARK, "1"]]);
    cleanup();
    expect(kept()).toEqual([[MARK, "1"]]);
    load(ENDED);
    signIn();
    expect(card()).toBeInTheDocument();
  });

  it("two cards, one of them closed after the answer: the other still goes on", () => {
    const closeOther = helpCardOpened();
    endsUnderACard();
    fireEvent.click(screen.getByTestId("safety-close"));
    expect(kept()).toEqual([[MARK, "1"]]);
    closeOther();
  });

  it("a card is open, but the session didn't end: no mark", () => {
    wrap(<SafetyCard country="TH" onClose={() => {}} />);
    // Signing out themselves, deleting the account, Consent, a delete's way back, a lost connection, Next's own.
    for (const e of [sentTo("/sign-in"), sentTo("/sign-in?signed_out=deleted"), sentTo("/consent"), sentTo("/app"), new TypeError("offline"), { digest: "DYNAMIC_SERVER_USAGE" }, null, undefined]) {
      expect(keepHelpCard(e)).toBeNull();
      expect(kept(), JSON.stringify(e)).toEqual([]);
    }
  });

  it("storage blocked: nothing breaks, and sign-in has its own button", () => {
    const blocked = () => {
      throw new DOMException("blocked", "SecurityError");
    };
    const spies = (["getItem", "setItem", "removeItem"] as const).map((name) => vi.spyOn(Storage.prototype, name).mockImplementation(blocked));
    try {
      expect(() => endsUnderACard()).not.toThrow();
      expect(() => fireEvent.click(screen.getByTestId("safety-close"))).not.toThrow();
      expect(() => load(ENDED)).not.toThrow();
      signIn();
      expect(card()).toBeNull();
      expect(screen.getByTestId("sign-in-get-help")).toBeInTheDocument();
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
  });

  it("every page takes the mark as its code starts: LocalDataWipe, on all of them, brings it", async () => {
    window.sessionStorage.setItem(MARK, "1");
    vi.resetModules();
    await import("@/components/LocalDataWipe");
    expect(kept()).toEqual([]);
  });
});

describe("what would take the card away waits (UX, 25 Dec)", () => {
  it("at once with none open; else when the last one is closed, and once", () => {
    const now = vi.fn();
    afterHelpCard(now);
    expect(now).toHaveBeenCalledTimes(1);

    const closeOne = helpCardOpened();
    const closeOther = helpCardOpened();
    const later = vi.fn();
    afterHelpCard(later);
    closeOne();
    expect(later).not.toHaveBeenCalled();
    closeOther();
    expect(later).toHaveBeenCalledTimes(1);
    helpCardOpened()();
    expect(later).toHaveBeenCalledTimes(1);
  });
});
