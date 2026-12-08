// AI plans (phase 1): get_my_ai_plan()'s answers and the plan codes, against the app's own fixture file
// (content/contracts/ai-plan.json, byte-equal to moodbow-app's supabase/contracts/ai-plan.json).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import contract from "../../../content/contracts/ai-plan.json";
import { PLAN_OFF, parseAiPlan, parsePlanState, readAiPlan, showCredits } from "./aiPlan";
import { reflectOutcome } from "./reflect";
import { reportOutcome } from "./report";

// moodbow-app #324 at 8bda2b34.
const CONTRACT_SHA256 = "960667ccb339bd8c258b077cd62a509222a4fd5ce95cfa35b100a3d9f6412ea2";
const states = contract.states as Record<string, unknown>;

describe("the ai-plan contract", () => {
  it("is byte-equal to the app's", () => {
    expect(createHash("sha256").update(readFileSync("content/contracts/ai-plan.json")).digest("hex")).toBe(CONTRACT_SHA256);
  });
});

describe("parseAiPlan", () => {
  it("off is off, and nothing of the plans", () => {
    expect(parseAiPlan(states.off)).toEqual(PLAN_OFF);
  });

  it("every on state reads back field for field", () => {
    for (const name of ["basic", "plus_thoughtful", "plus_quick", "pool_empty_with_credits", "pool_empty_no_credits"]) {
      expect(parseAiPlan(states[name]), name).toEqual(states[name]);
    }
  });

  it("reflect's 200 `plan` (the state without enabled) reads as a state", () => {
    expect(parsePlanState(contract.reflect_200_plan.example)).toEqual(contract.reflect_200_plan.example);
  });

  it("estimate.credits may be null (no price row): still on, the estimate null", () => {
    const basic = states.basic as Record<string, unknown>;
    expect(parseAiPlan({ ...basic, estimate: { credits: null } })).toEqual({ ...basic, estimate: { credits: null } });
  });

  it("anything that doesn't fit is off, never a wrong count", () => {
    const basic = states.basic as { pool: Record<string, unknown> };
    for (const bad of [
      null,
      "on",
      { enabled: "true" },
      { ...basic, plan: "gold" },
      { ...basic, pool: { ...basic.pool, left: -1 } },
      { ...basic, pool: { ...basic.pool, total: "7" } },
      { ...basic, pool: { ...basic.pool, refills_on: "Monday" } },
      { ...basic, credits: {} },
      { ...basic, reply_model: "fast" },
    ]) {
      expect(parseAiPlan(bad), JSON.stringify(bad)).toEqual(PLAN_OFF);
    }
  });

  it("the credits line only above 0", () => {
    expect(showCredits(parsePlanState(states.pool_empty_with_credits)!)).toBe(true);
    expect(showCredits(parsePlanState(states.pool_empty_no_credits)!)).toBe(false);
  });
});

describe("readAiPlan", () => {
  const client = (rpc: () => unknown) => ({ rpc: vi.fn(rpc) }) as never;
  it("asks get_my_ai_plan with no arguments", async () => {
    const c = client(async () => ({ data: states.plus_quick, error: null }));
    expect(await readAiPlan(c)).toEqual(states.plus_quick);
    expect((c as unknown as { rpc: ReturnType<typeof vi.fn> }).rpc).toHaveBeenCalledWith("get_my_ai_plan");
  });
  it("before 047 (PGRST202), any error, or a throw: off", async () => {
    expect(await readAiPlan(client(async () => ({ data: null, error: { code: "PGRST202", message: "no such function" } })))).toEqual(PLAN_OFF);
    expect(await readAiPlan(client(async () => ({ data: null, error: { message: "timeout" } })))).toEqual(PLAN_OFF);
    expect(
      await readAiPlan(
        client(async () => {
          throw new Error("fetch failed");
        }),
      ),
    ).toEqual(PLAN_OFF);
  });
});

describe("the plan codes (contract errors.plan_only)", () => {
  it("each maps where it can arrive: pool_empty and nothing_new on reflect, plus_required on report", () => {
    const want: Record<string, unknown> = { pool_empty: { status: "pool_empty" }, nothing_new: { status: "nothing_new" }, plus_required: { status: "plus_required" } };
    for (const e of contract.errors.plan_only) {
      const outcome = e.where === "report" ? reportOutcome(e.error) : reflectOutcome(e.error);
      expect(outcome, e.error).toEqual(want[e.error]);
    }
  });
  it("every code as before still maps as before (none of them reads as a plan code)", () => {
    for (const e of contract.errors.as_before) {
      if (e.where.includes("reflect")) expect(["pool_empty", "nothing_new"]).not.toContain(reflectOutcome(e.error).status);
      if (e.where.includes("report")) expect(reportOutcome(e.error).status).not.toBe("plus_required");
    }
  });
});
