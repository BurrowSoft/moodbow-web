// An e-mail's links to its two pages, /gift and /news, stand in the e-mail's language: /de/gift, English without one. A
// link never ends on "page not found": Portuguese is "pt" in e-mails and the app, /pt-br here, and a language that isn't
// served gets the English page. Returns the path to go to, or null when the address is fine as it is.
const MAIL_PAGE = /^\/(?!app\/)([a-z]{2,3}(?:-[a-z0-9]{2,8})*)\/(gift|news)\/?$/i;

export function mailPagePath(pathname: string, served: readonly string[]): string | null {
  const [, language, page] = pathname.match(MAIL_PAGE) ?? [];
  if (!language) return null;
  const asked = language.toLowerCase();
  if (served.includes(asked)) return null;
  const base = asked.split("-")[0];
  const route = base === "pt" ? "pt-br" : base;
  return `${served.includes(route) && route !== "en" ? `/${route}` : ""}/${page.toLowerCase()}`;
}
