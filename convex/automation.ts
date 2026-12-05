import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { daysBetween } from "./lib/dates";

/** Approved loans whose end date has passed. Only the fields a reminder needs. */
export const overdueLoans = internalQuery({
  args: { today: v.string() },
  handler: async (ctx, { today }) => {
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status_end", (q) => q.eq("status", "approved").lt("endDate", today))
      .take(500);
    return await Promise.all(
      loans.map(async (l) => {
        const borrower = await ctx.db.get(l.borrowerId);
        return {
          loanId: l._id,
          toolName: l.toolName,
          endDate: l.endDate,
          daysOverdue: daysBetween(l.endDate, today),
          borrower: { name: borrower?.name ?? "there", email: borrower?.email ?? null },
          lastReminderAt: l.lastReminderAt ?? null,
        };
      }),
    );
  },
});

/**
 * Idempotent write-back from n8n. The same idempotencyKey (e.g. "reminder:<loanId>:<date>")
 * can arrive any number of times through retries; only the first one is stored.
 */
export const recordEvent = internalMutation({
  args: {
    idempotencyKey: v.string(),
    loanId: v.id("loans"),
    kind: v.union(v.literal("request_notification"), v.literal("overdue_reminder")),
    channel: v.string(),
    summary: v.string(),
    sentAt: v.number(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_key", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .unique();
    if (existing) return { duplicate: true };
    const loan = await ctx.db.get(args.loanId);
    if (!loan) return { duplicate: false, missingLoan: true };

    await ctx.db.insert("automationEvents", {
      ...args,
      channel: args.channel.slice(0, 40),
      summary: args.summary.slice(0, 200),
    });
    if (args.kind === "overdue_reminder") {
      await ctx.db.patch(args.loanId, { lastReminderAt: args.sentAt });
    }
    return { duplicate: false };
  },
});
