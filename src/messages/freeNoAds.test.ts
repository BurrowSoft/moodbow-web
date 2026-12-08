import { describe, expect, it } from "vitest";
import de from "./de.json";
import en from "./en.json";
import es from "./es.json";
import fr from "./fr.json";
import id from "./id.json";
import it_ from "./it.json";
import ptBr from "./pt-br.json";
import th from "./th.json";
import vi from "./vi.json";

// Decision 274's line ships only when every language has its own (UX, 8 Dec): the copy comes through
// the language gate (copy-274-free-no-ads.md), never machine-filled, and no language shows the English.
// Static imports: a variable import of this folder is one Vite can't resolve safely.
const OTHERS = { es, "pt-br": ptBr, fr, de, it: it_, th, vi, id } as const;

describe("home.freeNoAds", () => {
  it("is the approved English", () => {
    expect(en.home.freeNoAds).toBe("Free to journal. No ads, ever.");
  });
  it.each(Object.entries(OTHERS))("%s has its own text, not the English", (_l, m) => {
    expect(m.home.freeNoAds.trim().length).toBeGreaterThan(0);
    expect(m.home.freeNoAds).not.toBe(en.home.freeNoAds);
  });
});
