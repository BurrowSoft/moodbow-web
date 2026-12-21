import met from "./conditionsMet.json";

// The "is it true yet?" registry (content/conditions.json). The code reads
// only its id → met map (conditionsMet.json, written by
// scripts/conditions-met.mjs): the notes stay in the repo and never reach a
// browser bundle (UX & PM, 21 Dec). Pages that make
// a claim (legal text, account deletion steps, backup retention) read the
// same flags, so text never goes live before the system enforces it.
// Flipping one to met: true is its own small reviewed PR.
export type ConditionId = keyof typeof met;

export function conditionMet(id: ConditionId): boolean {
  return met[id] === true;
}

// How a page that depends on a condition is served:
// - live: the condition is met; public, indexed, linked.
// - draft: not met, on a build that is explicitly a test build, so testers
//   can review it; shown with a "draft" banner and noindex.
// - hidden: not met anywhere else; the route is a 404.
// Fails closed: only a known test build shows drafts. That means a Vercel
// Preview or development deployment (Vercel sets NEXT_PUBLIC_VERCEL_ENV at
// build time), `next dev` (NODE_ENV=development), or a build made with
// NEXT_PUBLIC_SHOW_DRAFTS=1 (the CI e2e job). An unset or unknown
// environment hides the page.
export type PageGate = "live" | "draft" | "hidden";

export type BuildEnv = { vercelEnv?: string; nodeEnv?: string; showDrafts?: string };

const currentBuild: BuildEnv = {
  vercelEnv: process.env.NEXT_PUBLIC_VERCEL_ENV,
  nodeEnv: process.env.NODE_ENV,
  showDrafts: process.env.NEXT_PUBLIC_SHOW_DRAFTS,
};

export function draftsAllowed({ vercelEnv, nodeEnv, showDrafts }: BuildEnv = currentBuild): boolean {
  if (vercelEnv === "production") return false;
  return vercelEnv === "preview" || vercelEnv === "development" || nodeEnv === "development" || showDrafts === "1";
}

// met: which conditions count as met (the real ones by default; tests pass
// their own, so the hidden path stays tested once everything is live).
export function pageGate(id: ConditionId, build: BuildEnv = currentBuild, met: (id: ConditionId) => boolean = conditionMet): PageGate {
  if (met(id)) return "live";
  return draftsAllowed(build) ? "draft" : "hidden";
}
