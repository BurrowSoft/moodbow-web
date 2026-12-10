// @vitest-environment node
import { describe, expect, it } from "vitest";
import library from "../../../content/contracts/prompts-library.json";
import contract from "../../../content/contracts/prompts.json";
import { daysSinceEpoch, PROMPTS, promptFor, promptText, promptTextKey } from "./prompts";

describe("writing prompts (contracts/prompts.json)", () => {
  it("30 prompts, unique ids, English for each", () => {
    expect(PROMPTS).toHaveLength(30);
    expect(new Set(PROMPTS.map((p) => p.id)).size).toBe(30);
    for (const p of PROMPTS) expect(p.en.trim()).not.toBe("");
  });

  it.each(contract.fixture)("the contract's fixture: $date → $today, then $another", ({ date, today, another }) => {
    expect(promptFor(date).id).toBe(today);
    expect(promptFor(date, 1).id).toBe(another);
  });

  it("days since 1970-01-01; Another wraps round the list", () => {
    expect(daysSinceEpoch("1970-01-01")).toBe(0);
    expect(daysSinceEpoch("1970-01-31")).toBe(30);
    expect(promptFor("1970-01-30", 1).id).toBe(PROMPTS[0].id);
    expect(promptFor("1970-01-01", 30).id).toBe(PROMPTS[0].id);
  });

  it("the UI language's text, else English", () => {
    const p = PROMPTS[0];
    expect(promptText(p, "en")).toBe(p.en);
    expect(promptText(p, "th")).toBe(p.th);
    expect(promptText({ id: "x", en: "Hello" }, "th")).toBe("Hello");
    // Each language's own; /pt-br reads the contract's pt.
    expect(promptText({ id: "x", en: "Hello", fr: "Bonjour", pt: "Olá" }, "fr")).toBe("Bonjour");
    expect(promptText({ id: "x", en: "Hello", fr: "Bonjour", pt: "Olá" }, "pt-br")).toBe("Olá");
    expect(promptText({ id: "x", en: "Hello", fr: "Bonjour", pt: "Olá" }, "es")).toBe("Hello");
  });

  it("Indonesian reads the contract's \"in\", never the prompt's id field", () => {
    expect(promptTextKey("id")).toBe("in");
    expect(promptTextKey("vi")).toBe("vi");
    expect(promptTextKey("pt-br")).toBe("pt");
    // Until the contract has "in": English, not "prompt01".
    expect(promptText({ id: "prompt01", en: "Hello" }, "id")).toBe("Hello");
    expect(promptText({ id: "prompt01", en: "Hello", in: "Halo" }, "id")).toBe("Halo");
    expect(promptText({ id: "prompt01", en: "Hello", vi: "Xin chào" }, "vi")).toBe("Xin chào");
    for (const p of PROMPTS) expect(promptText(p, "id"), p.id).not.toBe(p.id);
  });

  // The app's contracts (#381): vi and Indonesian under "in". "id" is only ever the prompt's own id, never a
  // text key, so /id can't show "prompt01" or "lib-noticing-1".
  it("both contracts: every prompt has exactly id plus the nine text keys, and /vi and /id show their own", () => {
    const keys = ["de", "en", "es", "fr", "id", "in", "it", "pt", "th", "vi"];
    const all = [...contract.prompts, ...library.groups.flatMap((g) => g.prompts)];
    expect(all).toHaveLength(60);
    for (const p of all) {
      expect(Object.keys(p).sort(), p.id).toEqual(keys);
      expect(p.id, p.id).toMatch(/^(prompt\d\d|lib-[a-z-]+-\d)$/);
      for (const [language, key] of [["vi", "vi"], ["id", "in"]] as const) {
        const text = promptText(p, language);
        expect(text.trim(), `${p.id} ${language}`).not.toBe("");
        expect(text, `${p.id} ${language}`).toBe(p[key]);
        expect(text, `${p.id} ${language}`).not.toBe(p.en);
      }
    }
  });
});
