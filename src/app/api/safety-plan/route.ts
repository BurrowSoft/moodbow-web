import { safetyPlanHasContent } from "@/app/[locale]/app/me/safety-plan/actions";
import { sameOrigin } from "@/lib/http/sameOrigin";

// Whether My safety plan has anything in it, for the open help card (SafetyCard): a yes or a no, never the plan. A plain
// request rather than a server action: with the session ended, the proxy answers an action by sending the page to sign-in,
// and the card went with the page (the Web Tester, 25 Dec). Only the person closes it (UX), so here no session is a no.
// The host's own request log shows such a request like any other: that a help card opened, with no person, country or
// reason. So the card asks only where the plan is offered, and its trace leaves out this address (lib/sentryScrub).
// Same-origin only (lib/http/sameOrigin).
export async function POST(req: Request): Promise<Response> {
  if (!sameOrigin(req)) return Response.json({ has: false }, { status: 403 });
  return Response.json({ has: await safetyPlanHasContent().catch(() => false) });
}
