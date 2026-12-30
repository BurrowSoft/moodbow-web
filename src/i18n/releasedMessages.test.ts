// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { AbstractIntlMessages } from "next-intl";
import { releasedMessages, WAITING_MESSAGES } from "./releasedMessages";

const DIR = join(process.cwd(), "src", "messages");
const languages = readdirSync(DIR).filter((f) => f.endsWith(".json"));
const load = (file: string) => JSON.parse(readFileSync(join(DIR, file), "utf8")) as Record<string, Record<string, string>>;
const count = (m: AbstractIntlMessages) => Object.values(m).reduce<number>((n, ns) => n + Object.keys(ns as object).length, 0);

describe("words for something that isn't out yet", () => {
  it("until then no language's messages hold them, and nothing else is left out", () => {
    expect(languages).toHaveLength(9);
    const waiting = WAITING_MESSAGES.flatMap((w) => w.keys);
    for (const file of languages) {
      const all = load(file);
      const sent = releasedMessages(all, () => false);
      for (const { namespace, keys } of WAITING_MESSAGES) {
        for (const k of keys) {
          expect(Object.hasOwn(all[namespace], k), `${file}: ${namespace}.${k}`).toBe(true);
          expect(Object.hasOwn(sent[namespace] as object, k), `${file}: ${namespace}.${k} is sent`).toBe(false);
        }
      }
      expect(count(all) - count(sent), file).toBe(waiting.length);
      expect(Object.keys(sent), file).toEqual(Object.keys(all));
    }
  });

  it("once it's out, every message is sent", () => {
    for (const file of languages) {
      const all = load(file);
      expect(JSON.stringify(releasedMessages(all, () => true)) === JSON.stringify(all), file).toBe(true);
      // Each with its own condition alone: real words in every language, so no page shows a key's name.
      for (const { until, namespace, keys } of WAITING_MESSAGES) {
        const words = releasedMessages(all, (id) => id === until)[namespace] as Record<string, string>;
        for (const k of keys) expect((words[k] ?? "").trim().length, `${file}: ${namespace}.${k}`).toBeGreaterThan(2);
      }
    }
  });

  it("request.ts, where every page's messages come from, uses it", () => {
    expect(readFileSync(join(process.cwd(), "src", "i18n", "request.ts"), "utf8")).toMatch(/messages: releasedMessages\(/);
  });
});
