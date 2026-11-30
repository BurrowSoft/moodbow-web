// AI plans, phase 1 (specs/ai-plans.md §4–§5; moodbow-app migration 047; content/contracts/ai-plan.json):
// get_my_ai_plan() says whether the plans are on and, if so, this week's pool, the plan and the balance.
// While it says off (or isn't on a server yet, or the read fails), nothing of the plans shows and the
// reflect and report calls stay as today: no "plans" field is sent.
import type { createSupabaseServerClient } from "@/lib/supabase/server";

type Client = NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>;

export type PlanState = {
  plan: "basic" | "plus";
  reply_model: "thoughtful" | "quick" | null;
  pool: { total: number; used: number; left: number; week_start: string; refills_on: string };
  credits: { balance: number };
  estimate: { credits: number | null };
};
export type AiPlan = { enabled: false } | ({ enabled: true } & PlanState);

export const PLAN_OFF: AiPlan = { enabled: false };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const count = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

// The state as get_my_ai_plan returns it without `enabled` (also reflect's 200 `plan`). Anything that
// doesn't fit is null: the page then shows nothing of the plans rather than a wrong count.
export function parsePlanState(v: unknown): PlanState | null {
  if (!v || typeof v !== "object") return null;
  const s = v as Record<string, unknown>;
  const pool = s.pool as Record<string, unknown> | undefined;
  const credits = s.credits as Record<string, unknown> | undefined;
  const estimate = s.estimate as Record<string, unknown> | undefined;
  if (s.plan !== "basic" && s.plan !== "plus") return null;
  if (!(s.reply_model === null || s.reply_model === undefined || s.reply_model === "thoughtful" || s.reply_model === "quick")) return null;
  if (!pool || !count(pool.total) || !count(pool.used) || !count(pool.left) || typeof pool.week_start !== "string" || !DAY.test(pool.week_start) || typeof pool.refills_on !== "string" || !DAY.test(pool.refills_on)) return null;
  if (!credits || typeof credits.balance !== "number" || !Number.isFinite(credits.balance)) return null;
  const est = estimate?.credits;
  return {
    plan: s.plan,
    reply_model: s.plan === "plus" && (s.reply_model === "thoughtful" || s.reply_model === "quick") ? s.reply_model : null,
    pool: { total: pool.total, used: pool.used, left: pool.left, week_start: pool.week_start, refills_on: pool.refills_on },
    credits: { balance: credits.balance },
    estimate: { credits: typeof est === "number" && Number.isFinite(est) ? est : null },
  };
}

export function parseAiPlan(v: unknown): AiPlan {
  if (!v || typeof v !== "object" || (v as { enabled?: unknown }).enabled !== true) return PLAN_OFF;
  const state = parsePlanState(v);
  return state ? { enabled: true, ...state } : PLAN_OFF;
}

// One read. An error of any kind (no such function before 047 is on a server: PGRST202; a dropped
// connection; signed out) is "off": today's behaviour, never a lock-out.
export async function readAiPlan(supabase: Client): Promise<AiPlan> {
  try {
    const { data, error } = await supabase.rpc("get_my_ai_plan");
    if (error) return PLAN_OFF;
    return parseAiPlan(data);
  } catch {
    return PLAN_OFF;
  }
}

// The counts line (copy planLeft, and planCredits only above 0; specs/ai-plans-copy.md).
export const showCredits = (plan: PlanState) => plan.credits.balance > 0;
