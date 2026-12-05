import { internalMutation } from "./_generated/server";

/**
 * Demo data for reviewers: `npx convex run seed:demo`.
 * Internal only (not callable from the browser). Creates two demo neighbours, a few tools and
 * one loan that is already overdue, so the n8n reminder workflow has something to do.
 */
export const demo = internalMutation({
  args: {},
  handler: async (ctx) => {
    const ensureUser = async (key: string, name: string, email: string) => {
      const tokenIdentifier = `demo|${key}`;
      const existing = await ctx.db
        .query("users")
        .withIndex("by_token", (q) => q.eq("tokenIdentifier", tokenIdentifier))
        .unique();
      return existing?._id ?? (await ctx.db.insert("users", { tokenIdentifier, name, email, role: "user", trustedLender: false }));
    };
    const maria = await ensureUser("maria", "Maria (demo)", "maria@example.com");
    const sam = await ensureUser("sam", "Sam (demo)", "sam@example.com");

    const tools = [
      { ownerId: maria, name: "Hedge trimmer", category: "garden", condition: "good", description: "Electric, 50 cm blade." },
      { ownerId: maria, name: "Pressure washer", category: "cleaning", condition: "fair", description: "Bring your own hose." },
      { ownerId: sam, name: "4-person tent", category: "camping", condition: "good", description: "Easy pop-up." },
      { ownerId: sam, name: "Stand mixer", category: "kitchen", condition: "new", description: "With dough hook." },
    ] as const;
    const ids = [];
    for (const t of tools) ids.push(await ctx.db.insert("tools", { ...t }));

    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    const overdueLoan = await ctx.db.insert("loans", {
      toolId: ids[0],
      toolName: tools[0].name,
      ownerId: maria,
      borrowerId: sam,
      startDate: day(-6),
      endDate: day(-2),
      status: "approved",
      decidedAt: Date.now() - 6 * 86_400_000,
    });
    return { users: [maria, sam], tools: ids, overdueLoan };
  },
});
