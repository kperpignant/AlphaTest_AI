import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import {
  isProjectAdmin,
  isSuperAdmin,
  memberRole,
  normalizeEmail,
  requireAllowedUser,
  requireProjectAccess,
  requireProjectAdmin,
  requireSuperAdmin,
  toPublicUser,
} from "./security";

function slugifyKey(name: string): string {
  return name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "")
    .slice(0, 8);
}

async function cascadeDeleteProject(
  ctx: MutationCtx,
  projectId: Id<"projects">,
) {
  const cases = await ctx.db
    .query("testCases")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .collect();
  for (const testCase of cases) {
    const attachments = await ctx.db
      .query("attachments")
      .withIndex("by_case", (q) => q.eq("testCaseId", testCase._id))
      .collect();
    for (const att of attachments) {
      await ctx.storage.delete(att.storageId);
      await ctx.db.delete(att._id);
    }
    await ctx.db.delete(testCase._id);
  }

  const runs = await ctx.db
    .query("testRuns")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .collect();
  for (const run of runs) {
    const results = await ctx.db
      .query("testRunResults")
      .withIndex("by_run", (q) => q.eq("testRunId", run._id))
      .collect();
    for (const result of results) {
      await ctx.db.delete(result._id);
    }
    await ctx.db.delete(run._id);
  }

  const suites = await ctx.db
    .query("suites")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .collect();
  for (const suite of suites) {
    await ctx.db.delete(suite._id);
  }

  const members = await ctx.db
    .query("projectMembers")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .collect();
  for (const member of members) {
    await ctx.db.delete(member._id);
  }

  await ctx.db.delete(projectId);
}

export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];

    const user = await ctx.db
      .query("users")
      .withIndex("by_token", (q) =>
        q.eq("tokenIdentifier", identity.tokenIdentifier),
      )
      .unique();
    if (!user) return [];

    if (isSuperAdmin(user)) {
      const all = await ctx.db.query("projects").collect();
      return all
        .filter((p) => !p.archivedAt)
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((p) => ({
          ...p,
          isProjectAdmin: true,
          aiToolsHidden: Boolean(p.aiToolsHidden),
        }));
    }

    const memberships = await ctx.db
      .query("projectMembers")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .collect();

    const projects = await Promise.all(
      memberships.map(async (m) => {
        const project = await ctx.db.get(m.projectId);
        if (!project || project.archivedAt) return null;
        return {
          ...project,
          isProjectAdmin: await isProjectAdmin(ctx, user, project._id),
          aiToolsHidden: Boolean(project.aiToolsHidden),
        };
      }),
    );
    return projects
      .filter((p): p is NonNullable<typeof p> => p !== null)
      .sort((a, b) => b.createdAt - a.createdAt);
  },
});

export const get = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const user = await requireProjectAccess(ctx, projectId);
    const project = await ctx.db.get(projectId);
    if (!project) return null;
    return {
      ...project,
      isProjectAdmin: await isProjectAdmin(ctx, user, projectId),
      aiToolsHidden: Boolean(project.aiToolsHidden),
    };
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    key: v.optional(v.string()),
    description: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireAllowedUser(ctx);
    const name = args.name.trim();
    if (!name) throw new Error("Project name is required.");

    let key = (args.key?.trim() || slugifyKey(name) || "PROJ").toUpperCase();
    const existing = await ctx.db
      .query("projects")
      .withIndex("by_key", (q) => q.eq("key", key))
      .first();
    if (existing) {
      key = `${key}${Math.floor(Math.random() * 90 + 10)}`;
    }

    const now = Date.now();
    const projectId = await ctx.db.insert("projects", {
      name,
      key,
      description: args.description?.trim() || undefined,
      createdById: user._id,
      createdAt: now,
    });
    await ctx.db.insert("projectMembers", {
      projectId,
      userId: user._id,
      role: "admin",
      createdAt: now,
    });
    return projectId;
  },
});

export const update = mutation({
  args: {
    projectId: v.id("projects"),
    name: v.optional(v.string()),
    description: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireProjectAccess(ctx, args.projectId);
    const patch: { name?: string; description?: string } = {};
    if (args.name !== undefined) {
      const name = args.name.trim();
      if (!name) throw new Error("Project name is required.");
      patch.name = name;
    }
    if (args.description !== undefined) {
      patch.description = args.description.trim() || undefined;
    }
    await ctx.db.patch(args.projectId, patch);
  },
});

export const setAiToolsHidden = mutation({
  args: {
    projectId: v.id("projects"),
    hidden: v.boolean(),
  },
  handler: async (ctx, { projectId, hidden }) => {
    await requireProjectAdmin(ctx, projectId);
    await ctx.db.patch(projectId, { aiToolsHidden: hidden });
  },
});

export const archive = mutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    await requireProjectAdmin(ctx, projectId);
    await ctx.db.patch(projectId, { archivedAt: Date.now() });
  },
});

export const setArchived = mutation({
  args: { projectId: v.id("projects"), archived: v.boolean() },
  handler: async (ctx, { projectId, archived }) => {
    await requireProjectAdmin(ctx, projectId);
    await ctx.db.patch(projectId, {
      archivedAt: archived ? Date.now() : undefined,
    });
  },
});

/** Super-admin view of every project with management metadata. */
export const listAllForAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireSuperAdmin(ctx);
    const projects = await ctx.db.query("projects").collect();
    const enriched = await Promise.all(
      projects.map(async (project) => {
        const [suites, cases, runs, members] = await Promise.all([
          ctx.db
            .query("suites")
            .withIndex("by_project", (q) => q.eq("projectId", project._id))
            .collect(),
          ctx.db
            .query("testCases")
            .withIndex("by_project", (q) => q.eq("projectId", project._id))
            .collect(),
          ctx.db
            .query("testRuns")
            .withIndex("by_project", (q) => q.eq("projectId", project._id))
            .collect(),
          ctx.db
            .query("projectMembers")
            .withIndex("by_project", (q) => q.eq("projectId", project._id))
            .collect(),
        ]);
        const creator = project.createdById
          ? await ctx.db.get(project.createdById)
          : null;
        const adminCount = members.filter(
          (m) => memberRole(m, project) === "admin",
        ).length;
        return {
          _id: project._id,
          name: project.name,
          key: project.key,
          description: project.description ?? null,
          createdAt: project.createdAt,
          archivedAt: project.archivedAt ?? null,
          aiToolsHidden: Boolean(project.aiToolsHidden),
          creatorName: creator?.name ?? creator?.email ?? null,
          counts: {
            suites: suites.length,
            cases: cases.length,
            runs: runs.length,
            members: members.length,
            admins: adminCount,
          },
        };
      }),
    );
    return enriched.sort((a, b) => b.createdAt - a.createdAt);
  },
});

export const remove = mutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    await requireProjectAdmin(ctx, projectId);
    await cascadeDeleteProject(ctx, projectId);
  },
});

export const listMembers = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    await requireProjectAccess(ctx, projectId);
    const project = await ctx.db.get(projectId);
    const members = await ctx.db
      .query("projectMembers")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect();
    return await Promise.all(
      members.map(async (m) => {
        const user = await ctx.db.get(m.userId);
        return {
          membershipId: m._id,
          userId: m.userId,
          createdAt: m.createdAt,
          role: memberRole(m, project),
          user: user ? toPublicUser(user) : null,
        };
      }),
    );
  },
});

export const addMemberByEmail = mutation({
  args: {
    projectId: v.id("projects"),
    email: v.string(),
  },
  handler: async (ctx, args) => {
    await requireProjectAccess(ctx, args.projectId);
    const email = normalizeEmail(args.email);
    if (!email) throw new Error("Email is required.");

    const invitee = await ctx.db
      .query("users")
      .withIndex("email", (q) => q.eq("email", email))
      .first();
    if (!invitee) {
      throw new Error(
        "No AlphaTest user found with that email. They must sign in once first.",
      );
    }

    const existing = await ctx.db
      .query("projectMembers")
      .withIndex("by_project_and_user", (q) =>
        q.eq("projectId", args.projectId).eq("userId", invitee._id),
      )
      .first();
    if (existing) return existing._id;

    return await ctx.db.insert("projectMembers", {
      projectId: args.projectId,
      userId: invitee._id,
      role: "member",
      createdAt: Date.now(),
    });
  },
});

export const setMemberRole = mutation({
  args: {
    projectId: v.id("projects"),
    userId: v.id("users"),
    role: v.union(v.literal("admin"), v.literal("member")),
  },
  handler: async (ctx, args) => {
    await requireSuperAdmin(ctx);
    const project = await ctx.db.get(args.projectId);
    if (!project) throw new Error("Project not found.");

    const membership = await ctx.db
      .query("projectMembers")
      .withIndex("by_project_and_user", (q) =>
        q.eq("projectId", args.projectId).eq("userId", args.userId),
      )
      .first();
    if (!membership) {
      throw new Error("That user is not a member of this project.");
    }

    if (args.role === "member") {
      const members = await ctx.db
        .query("projectMembers")
        .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
        .collect();
      const adminCount = members.filter(
        (m) => memberRole(m, project) === "admin",
      ).length;
      if (memberRole(membership, project) === "admin" && adminCount <= 1) {
        throw new Error("Cannot demote the last project admin.");
      }
    }

    await ctx.db.patch(membership._id, { role: args.role });
  },
});

export const removeMember = mutation({
  args: {
    projectId: v.id("projects"),
    userId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const actor = await requireProjectAccess(ctx, args.projectId);
    const project = await ctx.db.get(args.projectId);
    if (!project) throw new Error("Project not found.");
    if (args.userId === project.createdById) {
      throw new Error("Cannot remove the project creator.");
    }
    const actorIsAdmin = await isProjectAdmin(ctx, actor, args.projectId);
    if (!actorIsAdmin && actor._id !== args.userId) {
      throw new Error("Only a project admin can remove other members.");
    }
    const membership = await ctx.db
      .query("projectMembers")
      .withIndex("by_project_and_user", (q) =>
        q.eq("projectId", args.projectId).eq("userId", args.userId),
      )
      .first();
    if (membership) {
      if (memberRole(membership, project) === "admin") {
        const members = await ctx.db
          .query("projectMembers")
          .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
          .collect();
        const adminCount = members.filter(
          (m) => memberRole(m, project) === "admin",
        ).length;
        if (adminCount <= 1) {
          throw new Error("Cannot remove the last project admin.");
        }
      }
      await ctx.db.delete(membership._id);
    }
  },
});
