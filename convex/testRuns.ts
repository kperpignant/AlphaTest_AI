import { v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { requireProjectAccess, toPublicUser } from "./security";

export type RunCounts = {
  total: number;
  passed: number;
  failed: number;
  blocked: number;
  skipped: number;
  notStarted: number;
  passedPercent: number;
  failedPercent: number;
};

export function summarizeResults(
  results: Array<{ status: string }>,
): RunCounts {
  const total = results.length;
  const passed = results.filter((r) => r.status === "passed").length;
  const failed = results.filter((r) => r.status === "failed").length;
  const blocked = results.filter((r) => r.status === "blocked").length;
  const skipped = results.filter((r) => r.status === "skipped").length;
  const notStarted = results.filter((r) => r.status === "not_started").length;
  const percent = (count: number) =>
    total === 0 ? 0 : Math.round((count / total) * 100);
  return {
    total,
    passed,
    failed,
    blocked,
    skipped,
    notStarted,
    passedPercent: percent(passed),
    failedPercent: percent(failed),
  };
}

function addCounts(a: RunCounts, b: RunCounts): RunCounts {
  const total = a.total + b.total;
  const passed = a.passed + b.passed;
  const failed = a.failed + b.failed;
  const percent = (count: number) =>
    total === 0 ? 0 : Math.round((count / total) * 100);
  return {
    total,
    passed,
    failed,
    blocked: a.blocked + b.blocked,
    skipped: a.skipped + b.skipped,
    notStarted: a.notStarted + b.notStarted,
    passedPercent: percent(passed),
    failedPercent: percent(failed),
  };
}

async function decorateRun(
  ctx: QueryCtx | MutationCtx,
  run: Doc<"testRuns">,
) {
  const results = await ctx.db
    .query("testRunResults")
    .withIndex("by_run", (q) => q.eq("testRunId", run._id))
    .collect();
  const assignee = run.assigneeId ? await ctx.db.get(run.assigneeId) : null;
  return {
    ...run,
    summary: summarizeResults(results),
    assignee: assignee ? toPublicUser(assignee) : null,
  };
}

async function assertProjectMember(
  ctx: MutationCtx,
  projectId: Id<"projects">,
  userId: Id<"users">,
) {
  const membership = await ctx.db
    .query("projectMembers")
    .withIndex("by_project_and_user", (q) =>
      q.eq("projectId", projectId).eq("userId", userId),
    )
    .first();
  if (!membership) {
    throw new Error("That person is not a member of this project.");
  }
}

async function insertRun(
  ctx: MutationCtx,
  args: {
    projectId: Id<"projects">;
    name: string;
    description?: string;
    suiteId?: Id<"suites">;
    assigneeId?: Id<"users">;
    caseIds: Id<"testCases">[];
    createdById: Id<"users">;
  },
): Promise<Id<"testRuns">> {
  const now = Date.now();
  const testRunId = await ctx.db.insert("testRuns", {
    projectId: args.projectId,
    suiteId: args.suiteId,
    name: args.name,
    description: args.description,
    status: "not_started",
    assigneeId: args.assigneeId,
    createdById: args.createdById,
    createdAt: now,
    updatedAt: now,
  });
  let sortOrder = 0;
  for (const testCaseId of args.caseIds) {
    await ctx.db.insert("testRunResults", {
      testRunId,
      testCaseId,
      projectId: args.projectId,
      status: "not_started",
      sortOrder: sortOrder++,
    });
  }
  return testRunId;
}

const resultStatus = v.union(
  v.literal("not_started"),
  v.literal("passed"),
  v.literal("failed"),
  v.literal("blocked"),
  v.literal("skipped"),
);

function rollupRunStatus(
  results: Array<{ status: string }>,
): "not_started" | "in_progress" | "completed" {
  if (results.length === 0) return "not_started";
  const allPending = results.every((r) => r.status === "not_started");
  if (allPending) return "not_started";
  const allDone = results.every((r) => r.status !== "not_started");
  if (allDone) return "completed";
  return "in_progress";
}

function caseStatusFromResult(
  status: "not_started" | "passed" | "failed" | "blocked" | "skipped",
): "not_started" | "in_progress" | "passed" | "failed" | "blocked" | null {
  if (status === "not_started" || status === "skipped") return null;
  if (status === "passed") return "passed";
  if (status === "failed") return "failed";
  if (status === "blocked") return "blocked";
  return null;
}

export const listByProject = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    await requireProjectAccess(ctx, projectId);
    const runs = await ctx.db
      .query("testRuns")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect();
    const decorated = await Promise.all(runs.map((run) => decorateRun(ctx, run)));
    return decorated.sort((a, b) => b.createdAt - a.createdAt);
  },
});

export const get = query({
  args: { testRunId: v.id("testRuns") },
  handler: async (ctx, { testRunId }) => {
    const run = await ctx.db.get(testRunId);
    if (!run) return null;
    await requireProjectAccess(ctx, run.projectId);
    return run;
  },
});

export const getWithResults = query({
  args: { testRunId: v.id("testRuns") },
  handler: async (ctx, { testRunId }) => {
    const run = await ctx.db.get(testRunId);
    if (!run) return null;
    await requireProjectAccess(ctx, run.projectId);

    const results = await ctx.db
      .query("testRunResults")
      .withIndex("by_run", (q) => q.eq("testRunId", testRunId))
      .collect();
    results.sort((a, b) => a.sortOrder - b.sortOrder);

    const enriched = await Promise.all(
      results.map(async (result) => {
        const testCase = await ctx.db.get(result.testCaseId);
        return { ...result, testCase };
      }),
    );

    return { run: await decorateRun(ctx, run), results: enriched };
  },
});

export const suiteReport = query({
  args: { suiteId: v.id("suites") },
  handler: async (ctx, { suiteId }) => {
    const suite = await ctx.db.get(suiteId);
    if (!suite) return null;
    await requireProjectAccess(ctx, suite.projectId);

    const runs = await ctx.db
      .query("testRuns")
      .withIndex("by_suite", (q) => q.eq("suiteId", suiteId))
      .collect();
    const decorated = await Promise.all(
      runs.map((run) => decorateRun(ctx, run)),
    );
    decorated.sort((a, b) => b.createdAt - a.createdAt);

    const aggregate = decorated.reduce(
      (sum, run) => addCounts(sum, run.summary),
      summarizeResults([]),
    );

    return { runs: decorated, aggregate };
  },
});

export const create = mutation({
  args: {
    projectId: v.id("projects"),
    name: v.string(),
    description: v.optional(v.string()),
    suiteId: v.optional(v.id("suites")),
    testCaseIds: v.optional(v.array(v.id("testCases"))),
    assigneeId: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    const user = await requireProjectAccess(ctx, args.projectId);
    const name = args.name.trim();
    if (!name) throw new Error("Run name is required.");
    if (args.assigneeId) {
      await assertProjectMember(ctx, args.projectId, args.assigneeId);
    }

    let caseIds = args.testCaseIds ?? [];
    if (args.suiteId) {
      const suite = await ctx.db.get(args.suiteId);
      if (!suite || suite.projectId !== args.projectId) {
        throw new Error("Suite not found in this project.");
      }
      if (caseIds.length === 0) {
        const suiteCases = await ctx.db
          .query("testCases")
          .withIndex("by_suite", (q) => q.eq("suiteId", args.suiteId!))
          .collect();
        caseIds = suiteCases.map((c) => c._id);
      }
    }

    if (caseIds.length === 0) {
      throw new Error("Select at least one test case for the run.");
    }

    for (const id of caseIds) {
      const tc = await ctx.db.get(id);
      if (!tc || tc.projectId !== args.projectId) {
        throw new Error("All test cases must belong to this project.");
      }
    }

    return await insertRun(ctx, {
      projectId: args.projectId,
      name,
      description: args.description?.trim() || undefined,
      suiteId: args.suiteId,
      assigneeId: args.assigneeId,
      caseIds,
      createdById: user._id,
    });
  },
});

export const update = mutation({
  args: {
    testRunId: v.id("testRuns"),
    name: v.optional(v.string()),
    description: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.testRunId);
    if (!run) throw new Error("Run not found.");
    await requireProjectAccess(ctx, run.projectId);
    const patch: {
      name?: string;
      description?: string;
      updatedAt: number;
    } = { updatedAt: Date.now() };
    if (args.name !== undefined) {
      const name = args.name.trim();
      if (!name) throw new Error("Run name is required.");
      patch.name = name;
    }
    if (args.description !== undefined) {
      patch.description = args.description.trim() || undefined;
    }
    await ctx.db.patch(args.testRunId, patch);
  },
});

export const setAssignee = mutation({
  args: {
    testRunId: v.id("testRuns"),
    assigneeId: v.union(v.id("users"), v.null()),
  },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.testRunId);
    if (!run) throw new Error("Run not found.");
    await requireProjectAccess(ctx, run.projectId);
    if (args.assigneeId) {
      await assertProjectMember(ctx, run.projectId, args.assigneeId);
    }
    await ctx.db.patch(args.testRunId, {
      assigneeId: args.assigneeId ?? undefined,
      updatedAt: Date.now(),
    });
  },
});

/** Assign a suite to people and open a run for each so their results can be collected. */
export const assignGoldenPath = mutation({
  args: {
    suiteId: v.id("suites"),
    userIds: v.array(v.id("users")),
  },
  handler: async (ctx, args) => {
    const suite = await ctx.db.get(args.suiteId);
    if (!suite) throw new Error("Suite not found.");
    const actor = await requireProjectAccess(ctx, suite.projectId);
    const userIds = [...new Set(args.userIds)];
    if (userIds.length === 0) {
      throw new Error("Select at least one person to assign.");
    }

    const cases = await ctx.db
      .query("testCases")
      .withIndex("by_suite", (q) => q.eq("suiteId", args.suiteId))
      .collect();
    if (cases.length === 0) {
      throw new Error("Add test cases to this suite before assigning it.");
    }

    for (const userId of userIds) {
      await assertProjectMember(ctx, suite.projectId, userId);
    }

    await ctx.db.patch(args.suiteId, {
      assigneeIds: userIds,
      updatedAt: Date.now(),
    });

    const existing = await ctx.db
      .query("testRuns")
      .withIndex("by_suite", (q) => q.eq("suiteId", args.suiteId))
      .collect();

    const runIds: Id<"testRuns">[] = [];
    for (const userId of userIds) {
      const open = existing.find(
        (run) =>
          run.assigneeId === userId &&
          (run.status === "not_started" || run.status === "in_progress"),
      );
      if (open) {
        runIds.push(open._id);
        continue;
      }
      const person = await ctx.db.get(userId);
      const label = person?.name ?? person?.email ?? "tester";
      const id = await insertRun(ctx, {
        projectId: suite.projectId,
        suiteId: suite._id,
        name: `${suite.name} — ${label}`,
        description: `Golden path assignment for ${label}`,
        assigneeId: userId,
        caseIds: cases.map((c) => c._id),
        createdById: actor._id,
      });
      runIds.push(id);
    }

    return { runIds };
  },
});

export const setResultStatus = mutation({
  args: {
    resultId: v.id("testRunResults"),
    status: resultStatus,
    notes: v.optional(v.string()),
    actualResult: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const result = await ctx.db.get(args.resultId);
    if (!result) throw new Error("Result not found.");
    const user = await requireProjectAccess(ctx, result.projectId);

    const now = Date.now();
    await ctx.db.patch(args.resultId, {
      status: args.status,
      notes: args.notes?.trim() || undefined,
      actualResult: args.actualResult?.trim() || undefined,
      executedById: user._id,
      executedAt: now,
    });

    const mapped = caseStatusFromResult(args.status);
    if (mapped) {
      await ctx.db.patch(result.testCaseId, {
        status: mapped,
        updatedAt: now,
      });
    }

    const allResults = await ctx.db
      .query("testRunResults")
      .withIndex("by_run", (q) => q.eq("testRunId", result.testRunId))
      .collect();
    const runStatus = rollupRunStatus(allResults);
    await ctx.db.patch(result.testRunId, {
      status: runStatus,
      updatedAt: now,
      completedAt: runStatus === "completed" ? now : undefined,
    });

    if (args.status === "failed") {
      const project = await ctx.db.get(result.projectId);
      const keys = await ctx.db.get(user._id);
      if (keys?.openRouterApiKey && !project?.aiToolsHidden) {
        await ctx.scheduler.runAfter(0, internal.aiFailureAssist.generate, {
          resultId: args.resultId,
          triggeredByUserId: user._id,
        });
      }
    }
  },
});

export const getResultInternal = internalQuery({
  args: { resultId: v.id("testRunResults") },
  handler: async (ctx, { resultId }) => {
    const result = await ctx.db.get(resultId);
    if (!result) return null;
    const testCase = await ctx.db.get(result.testCaseId);
    return { result, testCase };
  },
});

export const patchAiFailure = internalMutation({
  args: {
    resultId: v.id("testRunResults"),
    aiFailureAssist: v.object({
      status: v.union(
        v.literal("pending"),
        v.literal("generating"),
        v.literal("complete"),
        v.literal("failed"),
      ),
      likelyCauses: v.optional(v.array(v.string())),
      nextChecks: v.optional(v.array(v.string())),
      bugReportDraft: v.optional(v.string()),
      errorMessage: v.optional(v.string()),
      model: v.optional(v.string()),
      generatedAt: v.optional(v.number()),
    }),
  },
  handler: async (ctx, { resultId, aiFailureAssist }) => {
    const result = await ctx.db.get(resultId);
    if (!result) return;
    await ctx.db.patch(resultId, { aiFailureAssist });
  },
});
