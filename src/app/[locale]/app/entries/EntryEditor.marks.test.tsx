import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en.json";

// The box shows an entry's marks as they are saved; one small line says what the stars do.
vi.mock("./actions", () => ({ saveEntry: vi.fn(), deleteEntry: vi.fn(), getEntry: vi.fn() }));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/SafetyCard", () => ({ GetHelpNow: () => null, SafetyCard: () => null }));
const { EntryEditor } = await import("./EntryEditor");

const ENTRY = { id: "33333333-3333-4333-8333-333333333333", entry_date: "2026-10-01", body: "A **good** day", is_moment: false, updated_at: "2026-10-01T20:00:00Z" };
const text = () => screen.getByTestId("entry-text") as HTMLTextAreaElement;
const type = (value: string) => fireEvent.change(text(), { target: { value } });
beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe("the editor's line about marks", () => {
  it("shows while the text has some, tied to the box, and the box keeps every star", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <EntryEditor initial={ENTRY} newId={ENTRY.id} uid="u1" today="2026-10-02" />
      </NextIntlClientProvider>,
    );
    expect(text().value).toBe("A **good** day");
    expect(screen.getByTestId("entry-marks")).toHaveTextContent(messages.entry.entryMarks);
    expect(text()).toHaveAccessibleDescription(messages.entry.entryMarks);
    // Stars that are no marks, and lists, need no line.
    type("- 2 * 3\n- a **good day");
    expect(screen.queryByTestId("entry-marks")).toBeNull();
    expect(text()).not.toHaveAccessibleDescription();
    type("*so*");
    expect(screen.getByTestId("entry-marks")).toBeInTheDocument();
  });
});
