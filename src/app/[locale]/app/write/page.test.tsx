import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, prefetch, children, ...rest }: { href: string; prefetch?: boolean; children: React.ReactNode }) => (
    <a href={href} data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  ),
}));

// The write page's writing prompt (1.1 I, reviewer #83 B1): it's for the day the entry starts on (?date=
// included), and on every day alike: no entry is read for it.
const from = vi.fn((_table: string) => ({ select: () => ({ eq: async () => ({ data: [], error: null }) }) }));
const client = {
  auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
  from: (table: string) => from(table),
};
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => client }));
vi.mock("@/lib/journal/me", () => ({ getMe: async () => ({ today: "2026-10-20", profile: { country: null } }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next-intl/server", () => ({ setRequestLocale: () => {}, getTranslations: async () => (k: string) => k }));
vi.mock("@/lib/journal/backLabel", () => ({ backLabel: async () => "Back" }));
vi.mock("@/components/BackLink", () => ({ BackLink: () => null }));
vi.mock("@/components/SessionEnded", () => ({ SessionEnded: () => null }));
let gate = "draft";
vi.mock("@/lib/conditions", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/conditions")>()), pageGate: () => gate }));
const editorProps = vi.fn();
vi.mock("../entries/EntryEditor", () => ({ EntryEditor: (p: unknown) => (editorProps(p), null) }));
const { default: WritePage } = await import("./page");

const open = async (date?: string) => {
  render(await WritePage({ params: Promise.resolve({ locale: "en" }), searchParams: Promise.resolve(date ? { date } : {}) } as PageProps<"/[locale]/app/write">));
  return (editorProps.mock.calls.at(-1)![0] as { promptDate: string | null; startDate: string }).promptDate;
};

beforeEach(() => {
  gate = "draft";
  from.mockClear();
  editorProps.mockClear();
});

describe("write page: the writing prompt's day", () => {
  it("today: picked for today, with no entry read", async () => {
    expect(await open()).toBe("2026-10-20");
    expect(from.mock.calls.flat()).not.toContain("entries");
  });

  it("an earlier day (?date=): picked for that day", async () => {
    expect(await open("2026-10-15")).toBe("2026-10-15");
  });

  it("prompts off: no prompt and no read", async () => {
    gate = "hidden";
    expect(await open()).toBeNull();
    expect(from).not.toHaveBeenCalled();
  });
});

// Three good things (1.3, Ruling 9): Write offers it while good-things-live isn't hidden.
describe("write page: the way to Three good things", () => {
  const href = async () => {
    await open();
    return (editorProps.mock.calls.at(-1)![0] as { goodThingsHref: string | null }).goodThingsHref;
  };
  it("on (or a draft build): the link to its screen", async () => {
    expect(await href()).toBe("/app/write/good-things");
  });
  it("hidden: none", async () => {
    gate = "hidden";
    expect(await href()).toBeNull();
  });
});
