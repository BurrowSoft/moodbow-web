import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en.json";

const exportMyData = vi.fn();
const deleteMyAccount = vi.fn();
const exportPictureUrls = vi.fn();
vi.mock("./actions", () => ({
  exportMyData: (...a: unknown[]) => exportMyData(...a),
  deleteMyAccount: (...a: unknown[]) => deleteMyAccount(...a),
  exportPictureUrls: (...a: unknown[]) => exportPictureUrls(...a),
}));
// The export's wait, shortened (45 s in the app; withTimeout.test pins it).
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const removePicture = vi.fn(async () => {});
vi.mock("@/lib/me/picture", () => ({ removePicture: (...a: unknown[]) => removePicture(...(a as [])) }));
vi.mock("@/lib/ui/withTimeout", async (orig) => ({ ...(await orig<typeof import("@/lib/ui/withTimeout")>()), EXPORT_WAIT_MS: 300 }));
const { YourData, PICTURE_FETCH_MS } = await import("./YourData");
const m = messages.me;
const UID = "0b5f2c1e-7d3a-4e8b-9c41-2a6f8e1d3b70";
const KEYS = [`mb:pending-checkin:${UID}:2026-10-02`, `mb:draft-entry:${UID}:new`];

const renderIt = (credits = 0, ai = true) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <YourData credits={credits} uid={UID} ai={ai} />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  exportMyData.mockReset();
  deleteMyAccount.mockReset();
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:x"), revokeObjectURL: vi.fn() }));
});
afterEach(cleanup);

describe("YourData: export", () => {
  it("one Export, then two links: the readable copy (.txt) and the data file (.json), named by the day", async () => {
    const doc = { format: "moodbow-export", format_version: 1, exported_at: "2026-10-02T09:30:00Z", account: { email: "a@b.co" }, check_ins: [], entries: [] };
    exportMyData.mockResolvedValue({ status: "ok", json: JSON.stringify(doc), date: "2026-10-02" });
    const blobs: Blob[] = [];
    (URL.createObjectURL as unknown as ReturnType<typeof vi.fn>).mockImplementation((b: Blob) => (blobs.push(b), `blob:${blobs.length}`));
    renderIt();
    fireEvent.click(screen.getByTestId("me-export"));
    await waitFor(() => expect(screen.getByTestId("me-export-status")).toHaveTextContent(m.meExportReady));
    const txt = screen.getByRole("link", { name: m.exportReadable });
    const json = screen.getByRole("link", { name: m.exportData });
    expect(txt).toHaveAttribute("download", "moodbow-journal-2026-10-02.txt");
    expect(json).toHaveAttribute("download", "moodbow-export-2026-10-02.json");
    expect(await blobs[0].text()).toBe("Moodbow: your journal\nExported: 2026-10-02 09:30 UTC\nAccount: a@b.co\nThis file holds your private journal. Keep it somewhere safe.\n");
    expect(blobs[1].type).toBe("application/json");
  });

  it("where 1.1 P is live, a third link: the spreadsheet (.csv), with a BOM, named by the day; not otherwise", async () => {
    const doc = {
      format: "moodbow-export",
      format_version: 1,
      exported_at: "2026-10-02T09:30:00Z",
      account: { email: "a@b.co" },
      check_ins: [{ local_date: "2026-10-01", mood: 4, sleep_hours: null, sleep_quality: null, exercise_minutes: null, stress: null }],
      entries: [{ id: "e1", entry_date: "2026-10-01", body: "=A walk", is_moment: true }],
    };
    exportMyData.mockResolvedValue({ status: "ok", json: JSON.stringify(doc), date: "2026-10-02" });
    const blobs: Blob[] = [];
    (URL.createObjectURL as unknown as ReturnType<typeof vi.fn>).mockImplementation((b: Blob) => (blobs.push(b), `blob:${blobs.length}`));
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <YourData credits={0} uid={UID} csv />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByTestId("me-export"));
    const csv = await screen.findByRole("link", { name: m.exportCsv });
    expect(csv).toHaveAttribute("download", "moodbow-2026-10-02.csv");
    const blob = blobs[2];
    expect(blob.type).toBe("text/csv;charset=utf-8");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(await blob.text()).toContain(`2026-10-01,4,${messages.today.mood4},,,,,yes,,'=A walk`);
    cleanup();
    renderIt();
    fireEvent.click(screen.getByTestId("me-export"));
    expect(await screen.findByRole("link", { name: m.exportData })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: m.exportCsv })).toBeNull();
  });

  it("pictures (035): a zip with the data file and pictures/<entry>/<picture>.jpg, fetched through fresh signed URLs", async () => {
    const doc = { format: "moodbow-export", format_version: 1, exported_at: "2026-10-02T09:30:00Z", account: { email: "a@b.co" }, check_ins: [], entries: [{ id: "e2", entry_date: "2026-10-02", body: "A walk.", is_moment: true, created_at: "2026-10-02T02:00:00+00:00", updated_at: "2026-10-02T02:00:00+00:00", pictures: [{ id: "p1", created_at: "2026-10-02T02:05:00+00:00", width: 2048, height: 1536 }] }] };
    exportMyData.mockResolvedValue({ status: "ok", json: JSON.stringify(doc), date: "2026-10-02" });
    exportPictureUrls.mockResolvedValue({ status: "ok", pictures: [{ entry_id: "e2", id: "p1", url: "https://signed.example/p1" }], next: null });
    const fetchMock = vi.fn(async () => ({ ok: true, arrayBuffer: async () => new Uint8Array([0xff, 0xd8, 0xff, 0xd9]).buffer }));
    vi.stubGlobal("fetch", fetchMock);
    const blobs: Blob[] = [];
    (URL.createObjectURL as unknown as ReturnType<typeof vi.fn>).mockImplementation((b: Blob) => (blobs.push(b), `blob:${blobs.length}`));
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <YourData credits={0} uid={UID} pictures />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByTestId("me-export"));
    await waitFor(() => expect(screen.getByTestId("me-export-zip")).toBeInTheDocument());
    expect(screen.getByTestId("me-export-zip")).toHaveAttribute("download", "moodbow-export-2026-10-02.zip");
    expect(fetchMock).toHaveBeenCalledWith("https://signed.example/p1", expect.objectContaining({ signal: expect.any(AbortSignal) }));
    const zip = new Uint8Array(await blobs.at(-1)!.arrayBuffer());
    const { unzipSync } = await import("fflate");
    expect(Object.keys(unzipSync(zip)).sort()).toEqual(["moodbow-export-2026-10-02.json", "pictures/e2/p1.jpg"]);
    vi.unstubAllGlobals();
  });

  it("many pictures: a batch's links are asked for only when the batch before is in the file, and every picture is whole in the zip", async () => {
    const doc = { format: "moodbow-export", format_version: 1, exported_at: "2026-10-02T09:30:00Z", account: { email: "a@b.co" }, check_ins: [], entries: [{ id: "e2", entry_date: "2026-10-02", body: "A walk.", is_moment: true, created_at: "2026-10-02T02:00:00+00:00", updated_at: "2026-10-02T02:00:00+00:00", pictures: [{ id: "p1", created_at: "2026-10-02T02:05:00+00:00", width: 1600, height: 1200 }] }] };
    exportMyData.mockResolvedValue({ status: "ok", json: JSON.stringify(doc), date: "2026-10-02" });
    const order: string[] = [];
    const picture = (id: string) => ({ entry_id: "e2", id, url: `https://signed.example/${id}` });
    exportPictureUrls.mockImplementation(async (after: string | null) => {
      order.push(`batch after ${after}`);
      return after === null ? { status: "ok", pictures: [picture("p1"), picture("p2")], next: "p2" } : { status: "ok", pictures: [picture("p3")], next: null };
    });
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const n = Number(url.at(-1));
      order.push(`p${n}`);
      return { ok: true, arrayBuffer: async () => new Uint8Array(1000 * n).fill(n).buffer };
    }));
    const blobs: Blob[] = [];
    (URL.createObjectURL as unknown as ReturnType<typeof vi.fn>).mockImplementation((b: Blob) => (blobs.push(b), `blob:${blobs.length}`));
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <YourData credits={0} uid={UID} pictures />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByTestId("me-export"));
    await waitFor(() => expect(screen.getByTestId("me-export-zip")).toBeInTheDocument());
    expect(order).toEqual(["batch after null", "p1", "p2", "batch after p2", "p3"]);
    const { strFromU8, unzipSync } = await import("fflate");
    const files = unzipSync(new Uint8Array(await blobs.at(-1)!.arrayBuffer()));
    expect(Object.keys(files)).toEqual(["moodbow-export-2026-10-02.json", "pictures/e2/p1.jpg", "pictures/e2/p2.jpg", "pictures/e2/p3.jpg"]);
    expect(strFromU8(files["moodbow-export-2026-10-02.json"])).toBe(JSON.stringify(doc));
    for (const n of [1, 2, 3]) expect(files[`pictures/e2/p${n}.jpg`]).toEqual(new Uint8Array(1000 * n).fill(n));
    vi.unstubAllGlobals();
  });

  it("a later batch that can't be read: no zip with some pictures missing, and it says so", async () => {
    const doc = { format: "moodbow-export", format_version: 1, exported_at: "2026-10-02T09:30:00Z", account: { email: "a@b.co" }, check_ins: [], entries: [{ id: "e2", entry_date: "2026-10-02", body: "A walk.", is_moment: true, created_at: "2026-10-02T02:00:00+00:00", updated_at: "2026-10-02T02:00:00+00:00", pictures: [{ id: "p1", created_at: "2026-10-02T02:05:00+00:00", width: 1600, height: 1200 }] }] };
    exportMyData.mockResolvedValue({ status: "ok", json: JSON.stringify(doc), date: "2026-10-02" });
    exportPictureUrls.mockImplementation(async (after: string | null) => (after === null ? { status: "ok", pictures: [{ entry_id: "e2", id: "p1", url: "https://signed.example/p1" }], next: "p1" } : { status: "error" }));
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, arrayBuffer: async () => new Uint8Array([1]).buffer })));
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <YourData credits={0} uid={UID} pictures />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByTestId("me-export"));
    await waitFor(() => expect(screen.getByTestId("me-export-zip-failed")).toHaveTextContent(m.exportZipFailed));
    expect(screen.queryByTestId("me-export-zip")).toBeNull();
    expect(screen.getByTestId("me-export-json")).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it("a picture that stalls (audit D, MAJOR): each gets PICTURE_FETCH_MS; past it, the export stands without the zip and says so", async () => {
    const doc = { format: "moodbow-export", format_version: 1, exported_at: "2026-10-02T09:30:00Z", account: { email: "a@b.co" }, check_ins: [], entries: [{ id: "e2", entry_date: "2026-10-02", body: "A walk.", is_moment: true, created_at: "2026-10-02T02:00:00+00:00", updated_at: "2026-10-02T02:00:00+00:00", pictures: [{ id: "p1", created_at: "2026-10-02T02:05:00+00:00", width: 2048, height: 1536 }] }] };
    exportMyData.mockResolvedValue({ status: "ok", json: JSON.stringify(doc), date: "2026-10-02" });
    exportPictureUrls.mockResolvedValue({ status: "ok", pictures: [{ entry_id: "e2", id: "p1", url: "https://signed.example/p1" }], next: null });
    const timeout = vi.spyOn(AbortSignal, "timeout");
    // What a timed-out fetch does: rejects with a TimeoutError.
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new DOMException("The operation timed out.", "TimeoutError"))));
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <YourData credits={0} uid={UID} pictures />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByTestId("me-export"));
    await waitFor(() => expect(screen.getByTestId("me-export-zip-failed")).toHaveTextContent(m.exportZipFailed));
    expect(timeout).toHaveBeenCalledWith(PICTURE_FETCH_MS);
    expect(PICTURE_FETCH_MS).toBe(30_000);
    expect(screen.getByTestId("me-export-json")).toBeInTheDocument();
    expect(screen.queryByTestId("me-export-zip")).toBeNull();
    // The export itself is ready, not an error.
    expect(screen.getByTestId("me-export-status")).toHaveTextContent(m.meExportReady);
    timeout.mockRestore();
  });

  it("pictures that can't be zipped: the other files stand, and it says so; no pictures, no zip", async () => {
    const doc = { format: "moodbow-export", format_version: 1, exported_at: "2026-10-02T09:30:00Z", account: { email: "a@b.co" }, check_ins: [], entries: [{ id: "e2", entry_date: "2026-10-02", body: "A walk.", is_moment: true, created_at: "2026-10-02T02:00:00+00:00", updated_at: "2026-10-02T02:00:00+00:00", pictures: [{ id: "p1", created_at: "2026-10-02T02:05:00+00:00", width: 2048, height: 1536 }] }] };
    exportMyData.mockResolvedValue({ status: "ok", json: JSON.stringify(doc), date: "2026-10-02" });
    exportPictureUrls.mockResolvedValue({ status: "error" });
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <YourData credits={0} uid={UID} pictures />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByTestId("me-export"));
    await waitFor(() => expect(screen.getByTestId("me-export-zip-failed")).toHaveTextContent(m.exportZipFailed));
    expect(screen.getByTestId("me-export-json")).toBeInTheDocument();
    expect(screen.queryByTestId("me-export-zip")).toBeNull();
  });

  it("a format the renderer doesn't know: the data file alone (no partial text)", async () => {
    exportMyData.mockResolvedValue({ status: "ok", json: JSON.stringify({ format: "moodbow-export", format_version: 2 }), date: "2026-10-02" });
    renderIt();
    fireEvent.click(screen.getByTestId("me-export"));
    expect(await screen.findByRole("link", { name: m.exportData })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: m.exportReadable })).toBeNull();
  });

  it("a failure says so", async () => {
    exportMyData.mockResolvedValue({ status: "error" });
    renderIt();
    fireEvent.click(screen.getByTestId("me-export"));
    await waitFor(() => expect(screen.getByTestId("me-export-status")).toHaveTextContent(messages.today.errGeneric));
  });
});

describe("YourData: delete account", () => {
  it("the dialog: title, body, the export-first link; Delete only once DELETE is typed", () => {
    renderIt();
    fireEvent.click(screen.getByTestId("me-delete"));
    const dialog = screen.getByRole("dialog", { name: m.deleteTitle });
    expect(dialog).toHaveAccessibleDescription(m.deleteBody);
    expect(screen.getByTestId("delete-export-first")).toHaveTextContent(m.deleteExportFirst);
    expect(screen.getByLabelText(m.deleteTypeConfirm.replace("{word}", m.deleteWord))).toBeInTheDocument();
    expect(screen.getByTestId("delete-confirm")).toBeDisabled();
    fireEvent.change(screen.getByTestId("delete-confirm-input"), { target: { value: "DELET" } });
    expect(screen.getByTestId("delete-confirm")).toBeDisabled();
    fireEvent.change(screen.getByTestId("delete-confirm-input"), { target: { value: "DELETE" } });
    expect(screen.getByTestId("delete-confirm")).toBeEnabled();
  });

  it("AI not live: no credits line, even with credits (text = enforcement)", () => {
    renderIt(40, false);
    fireEvent.click(screen.getByTestId("me-delete"));
    expect(screen.getByTestId("delete-dialog")).toBeInTheDocument();
    expect(screen.queryByTestId("delete-credits")).toBeNull();
    expect(screen.getByTestId("delete-dialog")).not.toHaveTextContent("AI credit");
  });

  it("no credits line any more, with AI live and a balance (no credits product, 14 Nov)", () => {
    renderIt(40);
    fireEvent.click(screen.getByTestId("me-delete"));
    expect(screen.queryByTestId("delete-credits")).toBeNull();
    expect(screen.getByTestId("delete-dialog")).not.toHaveTextContent("AI credit");
  });

  it("confirming sends DELETE; a failure shows the generic error and keeps the dialog", async () => {
    deleteMyAccount.mockResolvedValue({ status: "error", error: "generic" });
    renderIt();
    fireEvent.click(screen.getByTestId("me-delete"));
    fireEvent.change(screen.getByTestId("delete-confirm-input"), { target: { value: "DELETE" } });
    fireEvent.click(screen.getByTestId("delete-confirm"));
    await waitFor(() => expect(deleteMyAccount).toHaveBeenCalled());
    expect((deleteMyAccount.mock.calls[0][1] as FormData).get("confirm")).toBe("DELETE");
    expect(await screen.findByTestId("delete-error")).toHaveTextContent(messages.today.errGeneric);
    expect(screen.getByTestId("delete-dialog")).toBeInTheDocument();
  });

  it("Plus was cancelled but the delete failed: the message says both (UX, #270)", async () => {
    deleteMyAccount.mockResolvedValue({ status: "error", error: "plus_cancelled" });
    renderIt();
    fireEvent.click(screen.getByTestId("me-delete"));
    fireEvent.change(screen.getByTestId("delete-confirm-input"), { target: { value: "DELETE" } });
    fireEvent.click(screen.getByTestId("delete-confirm"));
    expect(await screen.findByTestId("delete-error")).toHaveTextContent(messages.plus.deleteCancelledKept);
  });

  it("the Plus line only for someone with that source: Stripe is cancelled with the account, a store's isn't", () => {
    const withSource = (plusSource: "stripe" | "play" | null) =>
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <YourData credits={0} uid={UID} plusSource={plusSource} />
        </NextIntlClientProvider>,
      );
    withSource(null);
    fireEvent.click(screen.getByTestId("me-delete"));
    expect(screen.queryByTestId("delete-plus")).toBeNull();
    cleanup();
    withSource("stripe");
    fireEvent.click(screen.getByTestId("me-delete"));
    expect(screen.getByTestId("delete-plus")).toHaveTextContent(messages.plus.deleteStripe);
    cleanup();
    withSource("play");
    fireEvent.click(screen.getByTestId("me-delete"));
    expect(screen.getByTestId("delete-plus")).toHaveTextContent(messages.plus.deleteStore);
  });

  it("the designed PDF: a link with Plus, a lock without, nothing when Plus can't be read", () => {
    const withPdf = (pdf: React.ComponentProps<typeof YourData>["pdf"]) =>
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <YourData credits={0} uid={UID} pdf={pdf} />
        </NextIntlClientProvider>,
      );
    withPdf("plus");
    expect(screen.getByTestId("me-journal-pdf")).toHaveAttribute("href", "/app/me/journal-pdf");
    cleanup();
    withPdf("locked");
    expect(screen.getByTestId("me-journal-pdf")).toHaveAttribute("data-locked", "");
    cleanup();
    withPdf(null);
    expect(screen.queryByTestId("me-journal-pdf")).toBeNull();
  });

  it("Cancel (or Escape) closes it and forgets what was typed", () => {
    renderIt();
    fireEvent.click(screen.getByTestId("me-delete"));
    fireEvent.change(screen.getByTestId("delete-confirm-input"), { target: { value: "DELETE" } });
    fireEvent.click(screen.getByTestId("delete-cancel"));
    expect(screen.queryByTestId("delete-dialog")).toBeNull();
    fireEvent.click(screen.getByTestId("me-delete"));
    expect(screen.getByTestId("delete-confirm-input")).toHaveValue("");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("delete-dialog")).toBeNull();
  });

  it("focus starts on the safe action, and Tab wraps inside the dialog", () => {
    renderIt();
    fireEvent.click(screen.getByTestId("me-delete"));
    const confirmButton = screen.getByTestId("delete-confirm");
    expect(screen.getByTestId("delete-export-first")).toHaveFocus();
    // From the last focusable (Cancel, Delete is disabled) Tab wraps to the first.
    screen.getByTestId("delete-cancel").focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(screen.getByTestId("delete-export-first")).toHaveFocus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(screen.getByTestId("delete-cancel")).toHaveFocus();
    expect(confirmButton).toBeDisabled();
  });
});

describe("YourData: this browser forgets a deleted account (decision 85; reviewer #17)", () => {
  const redirectTo = (url: string) => Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;replace;${url};307;` });
  const confirmDelete = () => {
    fireEvent.click(screen.getByTestId("me-delete"));
    fireEvent.change(screen.getByTestId("delete-confirm-input"), { target: { value: "DELETE" } });
    fireEvent.click(screen.getByTestId("delete-confirm"));
  };
  beforeEach(() => {
    window.localStorage.clear();
    for (const k of KEYS) window.localStorage.setItem(k, "x");
    window.localStorage.setItem("mb:pending-checkin:someone-else:2026-10-02", "y");
  });

  it("deleted: this user's copies are gone at once, others' stay", async () => {
    deleteMyAccount.mockRejectedValue(redirectTo("/sign-in?signed_out=deleted"));
    const onError = vi.spyOn(console, "error").mockImplementation(() => {});
    const swallow = (e: Event) => e.preventDefault();
    window.addEventListener("error", swallow);
    try {
      renderIt();
      confirmDelete();
      await waitFor(() => expect(KEYS.every((k) => window.localStorage.getItem(k) === null)).toBe(true));
      expect(window.localStorage.getItem("mb:pending-checkin:someone-else:2026-10-02")).toBe("y");
      // Me's own picture in this browser goes too (the Reviewer, #321).
      await waitFor(() => expect(removePicture).toHaveBeenCalledTimes(1));
    } finally {
      window.removeEventListener("error", swallow);
      onError.mockRestore();
    }
  });

  it("a failed delete (or another redirect, e.g. to sign-in) keeps them", async () => {
    deleteMyAccount.mockResolvedValue({ status: "error", error: "generic" });
    renderIt();
    confirmDelete();
    await screen.findByTestId("delete-error");
    expect(KEYS.every((k) => window.localStorage.getItem(k) === "x")).toBe(true);
    expect(removePicture).not.toHaveBeenCalled();
  });
});

describe("YourData: an export that never answers (the timeout audit)", () => {
  it("after the wait: the error, and Export works again (Try again)", async () => {
    exportMyData.mockReturnValueOnce(new Promise(() => {}));
    renderIt();
    fireEvent.click(screen.getByTestId("me-export"));
    expect(await screen.findByTestId("me-export-status", {}, { timeout: 2000 })).toHaveTextContent(messages.today.errGeneric);
    await waitFor(() => expect(screen.getByTestId("me-export")).not.toHaveAttribute("aria-disabled", "true"));
    exportMyData.mockResolvedValueOnce({ status: "error" });
    fireEvent.click(screen.getByTestId("me-export"));
    await waitFor(() => expect(exportMyData).toHaveBeenCalledTimes(2));
  });
});

describe("YourData: the export result is announced and keeps focus (a11y pass)", () => {
  it("one status region is there before the export and gets the result; Export stays focusable while it runs", async () => {
    let answer!: (v: unknown) => void;
    exportMyData.mockReturnValueOnce(new Promise((r) => (answer = r)));
    renderIt();
    const region = screen.getByRole("status");
    expect(region).toBeEmptyDOMElement();
    const button = screen.getByTestId("me-export");
    button.focus();
    fireEvent.click(button);
    expect(button).toBeEnabled();
    expect(button).toHaveFocus();
    await waitFor(() => expect(button).toHaveAttribute("aria-disabled", "true"));
    fireEvent.click(button);
    expect(exportMyData).toHaveBeenCalledTimes(1);
    answer({ status: "error" });
    await waitFor(() => expect(region).toHaveTextContent(messages.today.errGeneric));
    expect(screen.getByRole("status")).toBe(region);
  });
});
