import { Poppins, Prompt } from "next/font/google";

// Self-hosted at build time by next/font (no request to Google from the
// visitor's browser).
export const poppins = Poppins({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-poppins",
  display: "swap",
});

// Thai: Latin text stays in Poppins (see --font-sans in globals.css). Vietnamese: the whole page is Prompt
// (globals.css, html:lang(vi)), as Poppins has none of its stacked letters (ệ, ữ, ấ…) and only some of ơ, ư, đ:
// one face, never a system font mid-word (UX, 7 Dec; the store visuals do the same). Hence its Latin subsets
// too, and 600 for the page's semibold. Each subset is its own file behind a unicode-range, downloaded only
// where a page uses it: an English page never asks for Prompt's Latin, as Poppins has every letter it shows.
export const prompt = Prompt({
  subsets: ["thai", "latin", "latin-ext", "vietnamese"],
  weight: ["400", "500", "600"],
  variable: "--font-prompt",
  display: "swap",
  // Not preloaded: each subset's unicode-range downloads it only where its letters appear. On any other
  // language's page that is the footer switcher's endonyms: "ไทย" fetches the 500 thai subset, as "Tiếng Việt"
  // fetches the vietnamese one (e2e/fonts.spec.ts pins that "ไทย" is the only Prompt text on an English page).
  preload: false,
});

export const fontVariables = `${poppins.variable} ${prompt.variable}`;
