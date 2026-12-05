import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { forbidden, isOwnerOrAdmin, notFound, requireUser } from "./lib/auth";
import { todayISO } from "./lib/dates";
import { categoryValidator, conditionValidator } from "./schema";

const LIMITS = { name: 80, description: 500 };

function cleanText(value: string, field: keyof typeof LIMITS, required = true) {
  const text = value.trim();
  if (required && !text) throw new ConvexError({ code: "BAD_REQUEST", message: `${field} is required.` });
  if (text.length > LIMITS[field]) {
    throw new ConvexError({ code: "BAD_REQUEST", message: `${field} must be at most ${LIMITS[field]} characters.` });
  }
  return text;
}

/** "on_loan" if an approved, not-yet-returned loan has started; otherwise "available". */
async function availability(ctx: QueryCtx, tool: Doc<"tools">) {
  const today = todayISO();
  const loans = await ctx.db
    .query("loans")
    .withIndex("by_tool", (q) => q.eq("toolId", tool._id))
    .collect();
  const active = loans.find((l) => l.status === "approved" && l.startDate <= today);
  return active ? { status: "on_loan" as const, until: active.endDate } : { status: "available" as const };
}

/**
 * Public, unauthenticated list. Data minimisation: only name and category leave the server.
 * No owner, no description, no ids that could be joined to people.
 */
export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db.query("tools").order("desc").take(200);
    return tools.map((t) => ({ name: t.name, category: t.category }));
  },
});

/** Signed-in browse view: all tools with availability, optionally filtered by category. */
export const listForMembers = query({
  args: { category: v.optional(categoryValidator) },
  handler: async (ctx, { category }) => {
    const me = await requireUser(ctx);
    const tools = category
      ? await ctx.db
          .query("tools")
          .withIndex("by_category", (q) => q.eq("category", category))
          .collect()
      : await ctx.db.query("tools").order("desc").collect();
    return await Promise.all(
      tools.map(async (t) => {
        const owner = await ctx.db.get(t.ownerId);
        return {
          _id: t._id,
          name: t.name,
          category: t.category,
          condition: t.condition,
          description: t.description,
          ownerName: owner?.name ?? "Unknown",
          ownerTrusted: owner?.trustedLender ?? false,
          isMine: t.ownerId === me._id,
          availability: await availability(ctx, t),
        };
      }),
    );
  },
});

export const myListings = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", me._id))
      .collect();
    return await Promise.all(tools.map(async (t) => ({ ...t, availability: await availability(ctx, t) })));
  },
});

const toolFields = {
  name: v.string(),
  category: categoryValidator,
  condition: conditionValidator,
  description: v.string(),
};

export const create = mutation({
  args: toolFields,
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    return await ctx.db.insert("tools", {
      ownerId: me._id,
      name: cleanText(args.name, "name"),
      category: args.category,
      condition: args.condition,
      description: cleanText(args.description, "description", false),
    });
  },
});

/** Only the owner can edit their own listing (admins moderate by removing, not by editing). */
export const update = mutation({
  args: { toolId: v.id("tools"), ...toolFields },
  handler: async (ctx, { toolId, ...args }) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool) notFound("Tool");
    if (tool.ownerId !== me._id) forbidden("You can only edit your own listings.");
    await ctx.db.patch(toolId, {
      name: cleanText(args.name, "name"),
      category: args.category,
      condition: args.condition,
      description: cleanText(args.description, "description", false),
    });
  },
});

/**
 * Owner or admin can remove a listing. Open requests on it are cancelled so borrowers aren't left waiting;
 * a tool that is currently out on loan can't be removed until it's returned.
 */
export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool) notFound("Tool");
    if (!isOwnerOrAdmin(me, tool.ownerId)) forbidden("You can only remove your own listings.");
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", toolId))
      .collect();
    if (loans.some((l) => l.status === "approved")) {
      throw new ConvexError({ code: "CONFLICT", message: "This tool is on loan. Mark it returned first." });
    }
    for (const l of loans) {
      if (l.status === "requested") await ctx.db.patch(l._id, { status: "cancelled", decidedAt: Date.now() });
    }
    await ctx.db.delete(toolId);
  },
});
