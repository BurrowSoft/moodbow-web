import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en.json";
import type { EntryPicture } from "@/lib/journal/pictures";
import { SAVE_WAIT_MS } from "@/lib/ui/withTimeout";

const deletePicture = vi.fn(async (_id: string) => ({ status: "ok" as const }));
vi.mock("./pictureActions", () => ({ deletePicture: (id: string) => deletePicture(id) }));
const encodeForUpload = vi.fn(async (f: Blob) => (f.type.startsWith("image/") ? { full: new Blob(["f"], { type: "image/jpeg" }), thumb: new Blob(["t"], { type: "image/jpeg" }), width: 2048, height: 1536 } : null));
vi.mock("@/lib/journal/pictureEncode", () => ({ encodeForUpload: (f: Blob) => encodeForUpload(f) }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const { EntryPictures } = await import("./EntryPictures");
const m = messages.entry;

const pic = (id: string): EntryPicture => ({ id, width: 2048, height: 1536, created_at: "2026-11-14T09:00:00Z", full: `https://signed.example/${id}.jpg`, thumb: `https://signed.example/${id}_t.jpg` });
function Harness({ start, add, counted }: { start: EntryPicture[]; add: "open" | "locked" | "none"; counted?: boolean }) {
  const [list, setList] = useState(start);
  return (
    <NextIntlClientProvider locale="en" messages={messages}>
      <EntryPictures entryId="e1" pictures={list} onChange={setList} add={add} counted={counted} />
    </NextIntlClientProvider>
  );
}
const fetchMock = vi.fn();
const image = (name: string) => new File(["x"], name, { type: "image/jpeg" });
// Lets what hangs on it finish: encoding, the request, its answer, then the next picture.
const settled = (step: () => void) =>
  act(async () => {
    step();
    await new Promise((done) => setTimeout(done, 0));
  });
const pick = (...files: File[]) => settled(() => fireEvent.change(screen.getByTestId("entry-picture-input"), { target: { files } }));
const shown = () => screen.queryAllByTestId("entry-picture").map((li) => /example\/(.*)_t\.jpg$/.exec(li.querySelector("img")!.src)![1]);

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("EntryPictures (035, board 20)", () => {
  it("thumbnails under the text, each opening full size (plain img, signed URL), each with ×; named for screen readers", () => {
    render(<Harness start={[pic("p1"), pic("p2")]} add="open" />);
    expect(screen.getAllByTestId("entry-picture")).toHaveLength(2);
    expect(screen.getByRole("button", { name: m.pictureOpen.replace("{n}", "2").replace("{total}", "2") })).toBeInTheDocument();
    fireEvent.click(screen.getAllByTestId("entry-picture-open")[0]);
    const full = screen.getByTestId("entry-picture-full");
    expect(full.tagName).toBe("IMG");
    expect(full).toHaveAttribute("src", "https://signed.example/p1.jpg");
    expect(screen.getAllByTestId("entry-picture-remove")[0]).toHaveAccessibleName(m.pictureRemove.replace("{n}", "1"));
  });

  it("a moment with room and Plus: the + tile adds one (re-encoded, then the route); at 9, no tile", async () => {
    fetchMock.mockResolvedValueOnce({ json: async () => ({ status: "ok", picture: pic("p9") }) });
    render(<Harness start={[1, 2, 3, 4, 5, 6, 7, 8].map((n) => pic(`p${n}`))} add="open" />);
    // Room for one: one is chosen.
    expect(screen.getByTestId("entry-picture-add")).toHaveAccessibleName(m.pictureAdd);
    expect(screen.getByTestId("entry-picture-input")).not.toHaveAttribute("multiple");
    await pick(image("walk.jpg"));
    expect(encodeForUpload).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, { body: FormData }];
    expect(url).toBe("/api/pictures");
    expect(init.body.get("entry")).toBe("e1");
    expect(screen.getAllByTestId("entry-picture")).toHaveLength(9);
    expect(screen.queryByTestId("entry-picture-add")).toBeNull();
    expect(screen.queryByTestId("entry-pictures-limit")).toBeNull();
  });

  it("several at once: one after the other, in the order they were chosen, and which one is on its way", async () => {
    const answers: ((id: string) => void)[] = [];
    fetchMock.mockImplementation(() => new Promise((done) => answers.push((id) => done({ json: async () => ({ status: "ok", picture: pic(id) }) }))));
    render(<Harness start={[pic("p1")]} add="open" />);
    expect(screen.getByTestId("entry-picture-add")).toHaveAccessibleName(m.picturesChoose);
    expect(screen.getByTestId("entry-picture-input")).toHaveAttribute("multiple");
    await pick(image("a.jpg"), image("b.jpg"));
    const line = (n: string) => m.pictureAddingCount.replace("{n}", n).replace("{total}", "2");
    expect(screen.getByTestId("entry-picture-busy")).toHaveTextContent(line("1"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await settled(() => answers[0]("a"));
    expect(screen.getByTestId("entry-picture-busy")).toHaveTextContent(line("2"));
    expect(shown()).toEqual(["p1", "a"]);
    await settled(() => answers[1]("b"));
    expect(shown()).toEqual(["p1", "a", "b"]);
    expect(screen.queryByTestId("entry-picture-busy")).toBeNull();
  });

  it("more chosen than fit: the first ones go up, and the limit is said", async () => {
    fetchMock.mockImplementation(async (_url: string, init: { body: FormData }) => ({ json: async () => ({ status: "ok", picture: pic(`new${init.body.get("width")}`) }) }));
    for (const width of [1, 2]) encodeForUpload.mockResolvedValueOnce({ full: new Blob(["f"]), thumb: new Blob(["t"]), width, height: 1 });
    render(<Harness start={[1, 2, 3, 4, 5, 6, 7].map((n) => pic(`p${n}`))} add="open" />);
    await pick(image("a.jpg"), image("b.jpg"), image("c.jpg"), image("d.jpg"));
    expect(shown().slice(7)).toEqual(["new1", "new2"]);
    expect(encodeForUpload).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("entry-pictures-limit")).toHaveTextContent(m.picturesUpTo);
    // With one removed there's room again: the line goes.
    await settled(() => fireEvent.click(screen.getAllByTestId("entry-picture-remove")[0]));
    expect(screen.queryByTestId("entry-pictures-limit")).toBeNull();
  });

  it("one of several that can't be used is left out, said, and the others go up; the month's allowance used up ends it", async () => {
    fetchMock
      .mockResolvedValueOnce({ json: async () => ({ status: "ok", picture: pic("b") }) })
      .mockResolvedValueOnce({ json: async () => ({ status: "error", error: "picture_quota" }) });
    render(<Harness start={[]} add="open" />);
    await pick(new File(["x"], "a.txt", { type: "text/plain" }), image("b.jpg"));
    expect(shown()).toEqual(["b"]);
    expect(screen.getByTestId("entry-picture-error")).toHaveTextContent(m.pictureFailed);
    await pick(image("c.jpg"), image("d.jpg"), image("e.jpg"));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(shown()).toEqual(["b"]);
    expect(screen.getByTestId("entry-pictures-quota")).toHaveTextContent(m.pictureQuota);
  });

  it("the server says the entry is full (added on the phone meanwhile): the limit, not a failure", async () => {
    fetchMock.mockResolvedValueOnce({ json: async () => ({ status: "error", error: "picture_limit" }) });
    render(<Harness start={[pic("p1")]} add="open" />);
    await pick(image("a.jpg"), image("b.jpg"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("entry-pictures-limit")).toHaveTextContent(m.picturesUpTo);
    expect(screen.queryByTestId("entry-picture-error")).toBeNull();
  });

  it("with Plus the number of the nine, from the first picture on, and it goes with them; without Plus none", async () => {
    render(<Harness start={[]} add="open" counted />);
    expect(screen.queryByTestId("entry-pictures-count")).toBeNull();
    fetchMock.mockResolvedValueOnce({ json: async () => ({ status: "ok", picture: pic("a") }) });
    await pick(image("a.jpg"));
    expect(screen.getByTestId("entry-pictures-count")).toHaveTextContent(m.picturesOf.replace("{n}", "1"));
    await settled(() => fireEvent.click(screen.getByTestId("entry-picture-remove")));
    expect(screen.queryByTestId("entry-pictures-count")).toBeNull();
    cleanup();
    render(<Harness start={[pic("p1")]} add="locked" />);
    expect(screen.queryByTestId("entry-pictures-count")).toBeNull();
  });

  it("one removed while another is on its way: it doesn't come back", async () => {
    let answer: (id: string) => void = () => {};
    fetchMock.mockImplementation(() => new Promise((done) => (answer = (id) => done({ json: async () => ({ status: "ok", picture: pic(id) }) }))));
    render(<Harness start={[pic("p1"), pic("p2")]} add="open" />);
    await pick(image("a.jpg"));
    await settled(() => fireEvent.click(screen.getAllByTestId("entry-picture-remove")[0]));
    expect(shown()).toEqual(["p2"]);
    await settled(() => answer("a"));
    expect(shown()).toEqual(["p2", "a"]);
  });

  it("leaving the page while pictures are on their way asks first; before and after it doesn't", async () => {
    let answer = () => {};
    fetchMock.mockImplementation(() => new Promise((done) => (answer = () => done({ json: async () => ({ status: "ok", picture: pic("a") }) }))));
    const leaving = () => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    render(<Harness start={[]} add="open" />);
    expect(leaving()).toBe(false);
    await pick(image("a.jpg"));
    expect(leaving()).toBe(true);
    await settled(() => answer());
    expect(leaving()).toBe(false);
  });

  it("stopped waiting (SAVE_WAIT_MS): the slow line, since the server may still finish; adding works again (audit B)", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    fetchMock.mockRejectedValueOnce(new DOMException("The operation timed out.", "TimeoutError"));
    render(<Harness start={[pic("p1")]} add="open" />);
    await act(async () => fireEvent.change(screen.getByTestId("entry-picture-input"), { target: { files: [new File(["x"], "walk.jpg", { type: "image/jpeg" })] } }));
    const [, init] = fetchMock.mock.calls[0] as [string, { signal?: AbortSignal }];
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(timeout).toHaveBeenCalledWith(SAVE_WAIT_MS);
    expect(screen.getByTestId("entry-picture-slow")).toHaveTextContent(m.pictureSlow);
    expect(screen.queryByTestId("entry-picture-error")).toBeNull();
    expect(screen.getByTestId("entry-picture-add")).not.toBeDisabled();
    timeout.mockRestore();
  });

  it("a real failure (the request failed, or the server refused): the generic line, never the slow one", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(<Harness start={[pic("p1")]} add="open" />);
    await act(async () => fireEvent.change(screen.getByTestId("entry-picture-input"), { target: { files: [new File(["x"], "walk.jpg", { type: "image/jpeg" })] } }));
    expect(screen.getByTestId("entry-picture-error")).toHaveTextContent(messages.today.errGeneric);
    expect(screen.queryByTestId("entry-picture-slow")).toBeNull();
    fetchMock.mockResolvedValueOnce({ json: async () => ({ status: "error", error: "generic" }) });
    await act(async () => fireEvent.change(screen.getByTestId("entry-picture-input"), { target: { files: [new File(["x"], "walk.jpg", { type: "image/jpeg" })] } }));
    expect(screen.getByTestId("entry-picture-error")).toHaveTextContent(messages.today.errGeneric);
  });

  it("without Plus: the camera is a lock to the Plus screen (adding is Plus; viewing and removing aren't)", () => {
    render(<Harness start={[pic("p1")]} add="locked" />);
    const camera = screen.getByTestId("entry-picture-camera");
    expect(camera).toHaveAttribute("href", "/app/me/plus");
    expect(camera).toHaveAccessibleName(m.pictureAddLocked);
    expect(screen.queryByTestId("entry-picture-input")).toBeNull();
    expect(screen.getByTestId("entry-picture-remove")).toBeInTheDocument();
  });

  it("not a moment (kept after unstarring): viewable and removable, nothing to add; none and nothing to add: nothing at all", () => {
    render(<Harness start={[pic("p1")]} add="none" />);
    expect(screen.getByTestId("entry-picture")).toBeInTheDocument();
    expect(screen.queryByTestId("entry-picture-add")).toBeNull();
    expect(screen.queryByTestId("entry-picture-camera")).toBeNull();
    cleanup();
    render(<Harness start={[]} add="none" />);
    expect(screen.queryByTestId("entry-pictures")).toBeNull();
  });

  it("× removes it; a failure says so and keeps it", async () => {
    render(<Harness start={[pic("p1"), pic("p2")]} add="open" />);
    await act(async () => fireEvent.click(screen.getAllByTestId("entry-picture-remove")[0]));
    expect(deletePicture).toHaveBeenCalledWith("p1");
    expect(screen.getAllByTestId("entry-picture")).toHaveLength(1);
    deletePicture.mockResolvedValueOnce({ status: "error" } as never);
    await act(async () => fireEvent.click(screen.getByTestId("entry-picture-remove")));
    expect(screen.getAllByTestId("entry-picture")).toHaveLength(1);
    expect(screen.getByTestId("entry-picture-error")).toHaveTextContent(messages.today.errGeneric);
  });

  it("the month's allowance reached: the plain line; a file the browser can't use: try a JPEG or PNG", async () => {
    fetchMock.mockResolvedValueOnce({ json: async () => ({ status: "error", error: "picture_quota" }) });
    render(<Harness start={[]} add="open" />);
    await act(async () => fireEvent.change(screen.getByTestId("entry-picture-input"), { target: { files: [new File(["x"], "a.jpg", { type: "image/jpeg" })] } }));
    expect(screen.getByTestId("entry-pictures-quota")).toHaveTextContent(m.pictureQuota);
    await act(async () => fireEvent.change(screen.getByTestId("entry-picture-input"), { target: { files: [new File(["x"], "a.txt", { type: "text/plain" })] } }));
    expect(screen.getByTestId("entry-picture-error")).toHaveTextContent(m.pictureFailed);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
