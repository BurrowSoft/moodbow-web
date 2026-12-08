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

// The approved strings, byte for byte (copy-274-free-no-ads.md; the app's welcomeNoAds is the same). vi keeps its three
// compounds whole with U+00A0 (UX, 8 Dec, after the #474 row): balanced wrapping must never split "miễn phí",
// "quảng cáo" or "mãi mãi".
const APPROVED: Record<string, string> = {
  es: "Tu diario, gratis. Sin anuncios, nunca.",
  "pt-br": "Seu diário, grátis. Sem anúncios, nunca.",
  fr: "Journal gratuit. Jamais de publicité.",
  de: "Kostenlos Tagebuch schreiben. Niemals Werbung.",
  it: "Diario gratuito. Nessuna pubblicità, mai.",
  th: "จดบันทึกได้ฟรี ไม่มีโฆษณา ตลอดไป",
  vi: "Viết nhật ký miễn\u00a0phí. Không quảng\u00a0cáo, mãi\u00a0mãi.",
  id: "Menulis jurnal gratis. Tanpa iklan, selamanya.",
};

describe("home.freeNoAds", () => {
  it("is the approved English", () => {
    expect(en.home.freeNoAds).toBe("Free to journal. No ads, ever.");
  });
  it.each(Object.entries(OTHERS))("%s has its own text, not the English", (_l, m) => {
    expect(m.home.freeNoAds.trim().length).toBeGreaterThan(0);
    expect(m.home.freeNoAds).not.toBe(en.home.freeNoAds);
  });
  it.each(Object.entries(OTHERS))("%s is the approved string, byte for byte", (l, m) => {
    expect(m.home.freeNoAds).toBe(APPROVED[l]);
  });
  it("vi: each compound is held together by a no-break space, and only those three", () => {
    const v = vi.home.freeNoAds;
    for (const compound of ["miễn\u00a0phí", "quảng\u00a0cáo", "mãi\u00a0mãi"]) expect(v).toContain(compound);
    expect([...v].filter((c) => c === "\u00a0")).toHaveLength(3);
  });
});
