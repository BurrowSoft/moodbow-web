import fs from "node:fs";
import path from "node:path";
import { marked } from "marked";
import { applyPending, isPendingMet, stripComments } from "./legalContent";
import { pageGate } from "./conditions";
import { LONG_NAMES, supportAddressHtml, wholeNamesHtml } from "./wholeNames";

// Help & FAQ articles (item 8): content/help/<locale>/<slug>.md, copied
// verbatim from UX & PM's specs/help (long-form text in content files,
// decision 36). Each starts with front matter:
//   ---
//   title: …
//   summary: …
//   topic: one of TOPICS
//   ---
// {pending:<id>} blocks work as in the legal pages (lib/legalContent.ts): an
// article about a feature only says what's live. One whose body is empty
// once its pending blocks are removed isn't published at all. A title and a
// summary may hold them too (the picture page's name changes with what it's about).

export const TOPICS = ["Basics", "Your journal", "Settings", "AI", "Privacy & account", "Help"] as const;
export type Topic = (typeof TOPICS)[number];
// A topic is an article's id (its frontmatter's English `topic:`); what Help shows is the language's own name for it
// (UX, 20 Nov: "Basics" and "Help" were English on /fr/help).
export const TOPIC_MESSAGE_KEYS = {
  Basics: "topicBasics",
  "Your journal": "topicJournal",
  Settings: "topicSettings",
  AI: "topicAi",
  "Privacy & account": "topicPrivacy",
  Help: "topicHelp",
} as const satisfies Record<Topic, string>;

export type HelpArticle = { slug: string; title: string; summary: string; topic: Topic; source: string };

const HELP_DIR = path.join(process.cwd(), "content", "help");
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// met: which conditions count as met, for the title and the summary (the body keeps its blocks until renderArticle).
export function parseArticle(slug: string, raw: string, met: (id: string) => boolean = isPendingMet): HelpArticle {
  const text = raw.replace(/\r\n/g, "\n");
  const match = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) throw new Error(`Help article ${slug}: missing front matter`);
  const meta = Object.fromEntries(
    match[1].split("\n").map((line) => {
      const at = line.indexOf(":");
      return [line.slice(0, at).trim(), line.slice(at + 1).trim()];
    }),
  );
  const shown = (line: string | undefined) => applyPending(line ?? "", met).text.trim();
  const title = shown(meta.title);
  const summary = shown(meta.summary);
  if (!title || !summary) throw new Error(`Help article ${slug}: needs a title and a summary`);
  if (!(TOPICS as readonly string[]).includes(meta.topic)) throw new Error(`Help article ${slug}: unknown topic "${meta.topic}"`);
  return { slug, title, summary, topic: meta.topic as Topic, source: match[2] };
}

export function helpArticles(locale: string, met: (id: string) => boolean = isPendingMet): HelpArticle[] {
  // A language whose Help is not in yet reads the English articles, never a 404.
  const dir = path.join(HELP_DIR, fs.existsSync(path.join(HELP_DIR, locale)) ? locale : "en");
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .map((f) => f.slice(0, -3))
    .filter((slug) => SLUG.test(slug))
    .sort()
    .map((slug) => parseArticle(slug, fs.readFileSync(path.join(dir, `${slug}.md`), "utf8"), met));
}

// The article as Production shows it: unmet pending blocks removed.
export function renderArticle(article: HelpArticle, met: (id: string) => boolean = isPendingMet): string {
  const { text } = applyPending(stripComments(article.source), met);
  // The long names (LONG_NAMES: a word of HYPHEN_MIN+ letters, such as Anthropic) never hyphenate at large text, and
  // the support address breaks only after its "@" (UX, 20 Nov).
  return text.trim() ? supportAddressHtml(wholeNamesHtml(marked.parse(text.trim(), { async: false, gfm: true }) as string, LONG_NAMES)) : "";
}

// What a Help page shows on this build. Bo's article follows Bo's own gate, so it can be
// read on a Preview with the screen that links to it; everything else, its condition.
export const helpPageMet = (id: string, build?: Parameters<typeof pageGate>[1]) => (id === "bo_live" ? pageGate("bo-live", build) !== "hidden" : isPendingMet(id));

// The published articles, grouped by topic in TOPICS order.
export function helpIndex(locale: string, met: (id: string) => boolean = isPendingMet): { topic: Topic; articles: HelpArticle[] }[] {
  const published = helpArticles(locale, met).filter((a) => renderArticle(a, met) !== "");
  return TOPICS.map((topic) => ({ topic, articles: published.filter((a) => a.topic === topic) })).filter((g) => g.articles.length > 0);
}

export function findArticle(locale: string, slug: string, met: (id: string) => boolean = isPendingMet): HelpArticle | null {
  if (!SLUG.test(slug)) return null;
  return helpArticles(locale, met).find((a) => a.slug === slug) ?? null;
}
