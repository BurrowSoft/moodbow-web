import { unzipSync, zipSync, type Zippable } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StoredZip } from "./storedZip";

// Every byte value, more than once.
const bytes = (length: number, from = 0) => Uint8Array.from({ length }, (_, i) => (i * 7 + from) % 256);
const FILES: [string, Uint8Array][] = [
  ["moodbow-export-2026-10-02.json", new TextEncoder().encode('{"entries":[{"body":"Caf\u00e9"}]}')],
  ["pictures/e1/p1.jpg", bytes(5000)],
  ["pictures/e1/p2.jpg", new Uint8Array(0)],
  ["pictures/e2/\u00fc.jpg", bytes(70000, 3)],
];
const built = async (files: [string, Uint8Array | string][]) => {
  const zip = new StoredZip();
  for (const [name, content] of files) zip.add(name, content);
  return new Uint8Array(await zip.blob().arrayBuffer());
};

describe("StoredZip: a zip written file by file", () => {
  // The time is in the file: the same for both.
  beforeEach(() => void vi.useFakeTimers({ now: new Date("2026-10-02T08:30:00Z"), toFake: ["Date"] }));
  afterEach(() => void vi.useRealTimers());

  it("byte for byte what zipSync writes for all the files at once", async () => {
    const all: Zippable = {};
    for (const [name, content] of FILES) all[name] = [content, { level: 0 }];
    const whole = zipSync(all);
    const pieces = await built(FILES);
    expect(pieces.length).toBe(whole.length);
    expect(pieces.findIndex((b, i) => b !== whole[i])).toBe(-1);
  });

  it("one file, and none", async () => {
    expect([...(await built(FILES.slice(0, 1)))]).toEqual([...zipSync({ [FILES[0][0]]: [FILES[0][1], { level: 0 }] })]);
    expect([...(await built([]))]).toEqual([...zipSync({})]);
  });

  it("every file comes out as it went in, and a text as its UTF-8", async () => {
    const out = unzipSync(await built([["a.json", '{"a":"\u00e9"}'], ...FILES]));
    expect(Object.keys(out)).toEqual(["a.json", ...FILES.map(([name]) => name)]);
    expect(new TextDecoder().decode(out["a.json"])).toBe('{"a":"\u00e9"}');
    for (const [name, content] of FILES) expect(out[name].length === content.length && out[name].every((b, i) => b === content[i]), name).toBe(true);
  });

  it("the type a browser saves it by", () => {
    expect(new StoredZip().blob().type).toBe("application/zip");
  });
});
