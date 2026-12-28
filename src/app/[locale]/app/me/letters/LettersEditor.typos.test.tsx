import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, expect, it, vi } from "vitest";
import cases from "../../../../../../content/contracts/crisis-typo-cases.json";
import messages from "@/messages/en.json";
import type { Letter } from "@/lib/journal/letters";

// The typo rule's part arrives while Letters is open: the letter just saved and the opened ones are
// checked again by themselves. With the shared cases' made-up list in place of the real one.
const { typos, ...exact } = cases.contract;
const TYPO = "Dear me, the purple elehpant dances.";
const save = vi.fn();
vi.mock("./actions", () => ({ saveLetter: (...a: unknown[]) => save(...a), openLetter: vi.fn(), deleteLetter: vi.fn(), letterNotNow: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ children }: { children: React.ReactNode }) => <a href="#top">{children}</a> }));
vi.mock("@/lib/safety/keywords", () => ({ CRISIS_KEYWORDS: exact }));
let arrive: (part: unknown) => void;
vi.mock("@/lib/safety/typosFile", () => ({ fetchTypos: () => new Promise((resolve) => (arrive = resolve)) }));
const { LettersEditor } = await import("./LettersEditor");
afterEach(cleanup);

const letter = (id: string, body: string): Letter => ({ id, body, writtenOn: "2026-09-01", opensOn: "2026-10-01", opened: true });

it("the card for the letter just saved, and Get help now on the opened one it concerns; neither goes again", async () => {
  const there = [letter("a", TYPO), letter("b", "Dear me, tall trees.")];
  save.mockResolvedValueOnce({ status: "ok", letters: [...there, { ...letter("new", ""), body: null, opensOn: "2026-12-10", opened: false }] });
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <LettersEditor initial={there} dateLocaleTag="en-NZ" country="NZ" today="2026-11-10" write="plus" />
    </NextIntlClientProvider>,
  );
  fireEvent.change(screen.getByTestId("letter-text"), { target: { value: TYPO } });
  await act(async () => fireEvent.click(screen.getByTestId("letter-save")));
  // Saved without waiting for the part, and no card yet.
  expect(save).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId("letter-saved")).toBeInTheDocument();
  expect(screen.queryByTestId("safety-card")).toBeNull();
  expect(screen.queryAllByTestId("letter-open-help")).toHaveLength(0);
  // A question is open when it arrives: it makes way, or the two dialogs would lock each other.
  fireEvent.click(screen.getAllByTestId("letter-delete")[1]);
  expect(screen.getByTestId("letter-delete-confirm")).toBeInTheDocument();

  await act(async () => {
    arrive({ version: exact.version, typos });
    await new Promise((done) => setTimeout(done));
  });
  expect(screen.getByTestId("safety-card")).toBeInTheDocument();
  expect(screen.queryByTestId("letter-delete-confirm")).toBeNull();
  expect(screen.getByTestId("safety-card").closest("[inert]")).toBeNull();
  expect(screen.getAllByTestId("letter-open-help")).toHaveLength(1);
  expect(screen.getAllByTestId("letter")[0]).toContainElement(screen.getByTestId("letter-open-help"));

  fireEvent.change(screen.getByTestId("letter-text"), { target: { value: "Dear me, hello." } });
  expect(screen.getByTestId("safety-card")).toBeInTheDocument();
  expect(screen.getAllByTestId("letter-open-help")).toHaveLength(1);
});
