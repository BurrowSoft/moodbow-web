import fs from "node:fs";
import path from "node:path";
import { marked } from "marked";
import conditionsMet from "./conditionsMet.json";
import { pageGate, type ConditionId, type PageGate } from "./conditions";
import { supportAddressHtml, wholeNamesHtml } from "./wholeNames";

// The privacy policy and terms (W3) live as Markdown per locale:
// content/legal/<locale>/<slug>.md, copied from UX & PM's specs. Long-form
// text sits in content files, not in messages (decision 36).
// - {pending:<id>}…{/pending} renders only when the condition
//   <id with "-" for "_"> is met (content/conditions.json); blocks can nest.
//   {pending:a|b} renders when either is met (a Help article about a
//   feature in the app build people have OR on the web). Unmet blocks are
//   removed exactly as Production would remove them.
//   {pending:!<id>} is the opposite: it renders only while <id> is NOT met
//   (text that a feature's flip retires, e.g. Moodbow AI Lite when the AI
//   plans go on), so the old and the new text turn over on the same flag.
// - ⏳(…), ⏳[…] and [VITOR] mark facts still to confirm. They're
//   highlighted on drafts, and a page can't go live while any remain
//   (legalContent.test.ts).
// - A locale without its file fails the build loudly (never a silent
//   fallback to English).
export type LegalSlug = "privacy" | "terms" | "consumer-health-data";
export type HiddenBlock = { id: string; text: string };

const LEGAL_DIR = path.join(process.cwd(), "content", "legal");
// Innermost first: a block whose content holds no other {pending:…}.
const PENDING = /\{pending:(!?[a-z_]+(?:\|!?[a-z_]+)*)\}((?:(?!\{pending:)[\s\S])*?)\{\/pending\}/;
const TODO = /⏳\([^)]*\)|⏳\[[^\]]*\]|⏳|\[VITOR\]/g;

export function conditionForPending(id: string): string {
  return id.replace(/_/g, "-");
}

// Every condition id named, each alternative of an "a|b" block on its own, without a "!".
export function pendingIds(source: string): string[] {
  return [...source.matchAll(/\{pending:(!?[a-z_]+(?:\|!?[a-z_]+)*)\}/g)].flatMap((m) => m[1].split("|").map((one) => one.replace(/^!/, "")));
}

// One alternative of a block: "x" is met when x is; "!x" when x isn't.
const alternativeMet = (one: string, met: (id: string) => boolean) => (one.startsWith("!") ? !met(one.slice(1)) : met(one));

export function isPendingMet(id: string): boolean {
  const key = conditionForPending(id);
  if (!Object.hasOwn(conditionsMet, key)) throw new Error(`Unknown pending condition "${id}" (add ${key} to content/conditions.json, then run node scripts/conditions-met.mjs)`);
  return (conditionsMet as Record<string, boolean>)[key] === true;
}

export function applyPending(source: string, met: (id: string) => boolean = isPendingMet): { text: string; hidden: HiddenBlock[] } {
  let text = source;
  const hidden: HiddenBlock[] = [];
  for (let m = PENDING.exec(text); m; m = PENDING.exec(text)) {
    const [whole, id, content] = m;
    const keep = id.split("|").some((one) => alternativeMet(one, met));
    if (!keep) hidden.push({ id, text: content.trim() });
    let end = m.index + whole.length;
    // An unmet block that fills its whole line (e.g. a table row) takes its
    // line break with it: a blank line left mid-table would end the table,
    // and the rows after it would render as literal "| … |" text.
    const startsLine = m.index === 0 || text[m.index - 1] === "\n";
    if (!keep && startsLine && text[end] === "\n") end += 1;
    text = text.slice(0, m.index) + (keep ? content : "") + text.slice(end);
  }
  return { text, hidden };
}

// The legal text as it will read once the noticed change applies (the policy's §8): the pending
// ids in COMING are in, everything else as it is today. Now: the AI features (the AI go-live, UX 23
// Nov: the legal-basis row, the withdraw line, the short version's bullet and What changed), noticed
// about two days before they apply. Change it with the next noticed change.
export const COMING_POLICY: readonly string[] = ["ai_live"];
export const comingPolicyMet = (id: string) => COMING_POLICY.includes(id) || (pendingKnown(id) && isPendingMet(id));
const pendingKnown = (id: string) => conditionForPending(id) in (conditionsMet as Record<string, unknown>);

// The What changed block's date (#378): the day the noticed change applies, read from the same
// notice id as Today's card (app_config.policy_notice_v2_id, "YYYY-MM-DD-<slug>"),
// so the policy and the card can never name different days. {dated}…{/dated} shows only with a
// date, with {notice_date} inside it as that date; {undated}…{/undated} shows only without one.
// A text that still holds these markers after its pending blocks needs the date to render:
// renderLegal throws without it. A page that never shows the block never looks the date up.
const DATED = /\{dated\}([\s\S]*?)\{\/dated\}/g;
const UNDATED = /\{undated\}([\s\S]*?)\{\/undated\}/g;
const NOTICE_MARK = /\{(?:\/?dated|\/?undated|notice_date)\}/;

export function needsNoticeDate(source: string, met: (id: string) => boolean = isPendingMet): boolean {
  return NOTICE_MARK.test(applyPending(stripComments(source), met).text);
}

export function applyNoticeDate(text: string, date: string | null): string {
  const out = text
    .replace(DATED, (_, inner: string) => (date ? inner.replace(/\{notice_date\}/g, () => date) : ""))
    .replace(UNDATED, (_, inner: string) => (date ? "" : inner));
  if (NOTICE_MARK.test(out)) throw new Error("Legal text: a {notice_date} outside {dated}…{/dated}, or a block left open");
  return out;
}

// A notice day (YYYY-MM-DD) as the legal text writes its dates: "1 December 2026" in English,
// "1 de diciembre de 2026" in Spanish. The text's language, not the page's: an English policy
// under /fr keeps English dates.
export function legalDate(day: string, textLocale: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const tag = textLocale === "en" ? "en-GB" : textLocale;
  return new Intl.DateTimeFormat(tag, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
}

// HTML comments (the file header) are notes for editors, never published.
export function stripComments(source: string): string {
  return source.replace(/<!--[\s\S]*?-->\n?/g, "");
}

export function todos(source: string): string[] {
  return stripComments(source).match(TODO) ?? [];
}

// The translations that exist, page by page, each behind its own approval. Consumer Health Data
// stays English in every language.
const TRANSLATED: Partial<Record<string, { condition: ConditionId; slugs: readonly LegalSlug[] }>> = {
  es: { condition: "legal-es-approved", slugs: ["privacy", "terms"] },
};

// The language a page's legal text is in: its own where it has been translated and approved
// (Previews show drafts), else English (1.1 F: English text under legalEnglishOnly).
export function legalLocale(locale: string, slug: LegalSlug, gate: (id: ConditionId) => PageGate = pageGate): string {
  const own = TRANSLATED[locale];
  return own && own.slugs.includes(slug) && gate(own.condition) !== "hidden" ? locale : "en";
}

export function legalSource(slug: LegalSlug, locale: string): string {
  const file = path.join(LEGAL_DIR, locale, `${slug}.md`);
  if (!fs.existsSync(file)) throw new Error(`Missing legal text: content/legal/${locale}/${slug}.md`);
  return fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
}

export type LegalPage = { title: string; html: string; hidden: HiddenBlock[] };

// noticeDate: the What changed block's date (legalDate), null for an undated notice; leave it
// out only for a text that doesn't show the block (see applyNoticeDate).
export function renderLegal(source: string, met: (id: string) => boolean = isPendingMet, noticeDate?: string | null): LegalPage {
  const pending = applyPending(stripComments(source), met);
  const { hidden } = pending;
  let { text } = pending;
  if (NOTICE_MARK.test(text)) {
    if (noticeDate === undefined) throw new Error("This legal text shows the What changed block: pass its notice date (null for an undated notice)");
    text = applyNoticeDate(text, noticeDate);
  }
  // The first "## " line is the page title (the page's h1); sections move
  // up one level so the outline has no gaps (### → h2).
  const lines = text.trim().split("\n");
  const titleLine = lines.findIndex((l) => l.startsWith("## "));
  if (titleLine < 0) throw new Error("Legal text needs a '## Title' line");
  const title = lines[titleLine].slice(3).trim();
  const body = lines
    .filter((_, i) => i !== titleLine)
    .join("\n")
    .replace(/^### /gm, "## ")
    .replace(TODO, (t) => `<mark class="legal-todo">${t}</mark>`);
  const html = marked.parse(body, { async: false, gfm: true }) as string;
  // Names never hyphenate (UX, 19 Nov), even where the large-text hyphen rule is on; the support address breaks only
  // after its "@" (UX, 20 Nov).
  return { title, html: labelledTables(scrollableTables(supportAddressHtml(wholeNamesHtml(html)))), hidden };
}

// Stable anchors for a legal page's sections (App Review is pointed at
// /privacy#processors), the same in every language. Keyed by the section's
// number ("3. Who processes…" → "3"), "" for the unnumbered summary at the
// top, so wording changes never move an id. Markup only: the legal text is
// unchanged. A section added or renumbered needs its line here
// (legalContent.test.ts fails on a section without an id).
export const SECTION_IDS: Partial<Record<LegalSlug, Readonly<Record<string, string>>>> = {
  privacy: {
    "": "summary",
    "1": "collect",
    "2": "legal-basis",
    "3": "processors",
    "4": "ai",
    "5": "retention",
    "6": "rights",
    "7": "security",
    "8": "age",
    "9": "changes",
    "10": "contact",
  },
};

export function sectionIds(html: string, slug: LegalSlug): string {
  const ids = SECTION_IDS[slug];
  if (!ids) return html;
  return html.replace(/<h2>([\s\S]*?)<\/h2>/g, (match, inner: string) => {
    const number = /^(\d+)\./.exec(inner.replace(/<[^>]+>/g, "").trim())?.[1] ?? "";
    const id = ids[number];
    return id ? `<h2 id="${id}">${inner}</h2>` : match;
  });
}

// A wide table scrolls sideways on a phone, so its scroller must be
// reachable by keyboard (axe scrollable-region-focusable, Web Tester): each
// table goes in a focusable region named by the section it's in (its h2's
// text, already escaped by marked), "Table" if none. Markup only: the
// legal text itself is unchanged.
export function scrollableTables(html: string): string {
  let heading = "";
  return html.replace(/<h2[^>]*>([\s\S]*?)<\/h2>|<table>([\s\S]*?)<\/table>/g, (match, h2: string | undefined) => {
    if (h2 !== undefined) {
      heading = h2.replace(/<[^>]+>/g, "").trim();
      return match;
    }
    return `<div class="table-scroll" role="region" tabindex="0" aria-label="${heading || "Table"}">${match}</div>`;
  });
}

// On a narrow screen (below 30rem, globals.css) each row stacks into a
// block and each cell shows its column's name above it (UX: "Column:
// value"). The name comes from CSS (td::before, attr(data-label)), so the
// page's words stay exactly the ones marked rendered: each <td> only gets
// data-label, its column's <th> text (already escaped by marked).
// display:block takes a table's meaning away in some browsers, so the parts
// carry their roles explicitly: screen readers still get a table with its
// header row. Markup only.
export function labelledTables(html: string): string {
  return html.replace(/<table>([\s\S]*?)<\/table>/g, (_match, inner: string) => {
    const head = /<thead>([\s\S]*?)<\/thead>/.exec(inner)?.[1] ?? "";
    const labels = [...head.matchAll(/<th(?:\s[^>]*)?>([\s\S]*?)<\/th>/g)].map((m) => m[1].replace(/<[^>]+>/g, "").trim());
    let column = 0;
    const body = inner
      .replace(/<(thead|tbody)>/g, '<$1 role="rowgroup">')
      .replace(/<th(\s[^>]*)?>/g, (_tag, attrs: string | undefined) => `<th role="columnheader"${attrs ?? ""}>`)
      .replace(/<tr>|<td(\s[^>]*)?>/g, (tag: string, attrs: string | undefined) => {
        if (tag === "<tr>") {
          column = 0;
          return '<tr role="row">';
        }
        const label = labels[column++];
        return `<td role="cell"${label ? ` data-label="${label}"` : ""}${attrs ?? ""}>`;
      });
    return `<table role="table">${body}</table>`;
  });
}
