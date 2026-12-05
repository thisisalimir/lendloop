import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { forbidden, isOwnerOrAdmin, notFound, requireAdmin, requireUser } from "./lib/auth";
import { assertDateRange, rangesOverlap, todayISO } from "./lib/dates";
import { enqueueLoanEvent } from "./lib/outbox";

async function overlappingApproved(ctx: QueryCtx, toolId: Id<"tools">, start: string, end: string, except?: Id<"loans">) {
  const loans = await ctx.db
    .query("loans")
    .withIndex("by_tool", (q) => q.eq("toolId", toolId))
    .collect();
  return loans.filter(
    (l) => l._id !== except && l.status === "approved" && rangesOverlap(l.startDate, l.endDate, start, end),
  );
}

/** Latest automation activity per loan, e.g. "Reminder sent" with a timestamp, for the UI. */
async function activityFor(ctx: QueryCtx, loanId: Id<"loans">) {
  const events = await ctx.db
    .query("automationEvents")
    .withIndex("by_loan", (q) => q.eq("loanId", loanId))
    .order("desc")
    .take(3);
  return events.map((e) => ({ kind: e.kind, summary: e.summary, sentAt: e.sentAt }));
}

async function present(ctx: QueryCtx, loan: Doc<"loans">) {
  const [owner, borrower] = await Promise.all([ctx.db.get(loan.ownerId), ctx.db.get(loan.borrowerId)]);
  return {
    _id: loan._id,
    toolName: loan.toolName,
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    note: loan.note,
    ownerName: owner?.name ?? "Unknown",
    borrowerName: borrower?.name ?? "Unknown",
    overdue: loan.status === "approved" && loan.endDate < todayISO(),
    activity: await activityFor(ctx, loan._id),
    _creationTime: loan._creationTime,
  };
}

export const request = mutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string(), note: v.optional(v.string()) },
  handler: async (ctx, { toolId, startDate, endDate, note }) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool) notFound("Tool");
    if (tool.ownerId === me._id) forbidden("You can't borrow your own tool.");
    assertDateRange(startDate, endDate);
    const cleanNote = note?.trim().slice(0, 300) || undefined;

    if ((await overlappingApproved(ctx, toolId, startDate, endDate)).length) {
      throw new ConvexError({ code: "CONFLICT", message: "The tool is already booked for some of those dates." });
    }
    const mine = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
      .collect();
    if (mine.some((l) => l.toolId === toolId && l.status === "requested")) {
      throw new ConvexError({ code: "CONFLICT", message: "You already have a pending request for this tool." });
    }

    const loanId = await ctx.db.insert("loans", {
      toolId,
      toolName: tool.name,
      ownerId: tool.ownerId,
      borrowerId: me._id,
      startDate,
      endDate,
      status: "requested",
      note: cleanNote,
    });
    await enqueueLoanEvent(ctx, (await ctx.db.get(loanId))!, "loan.requested", tool.ownerId);
    return loanId;
  },
});

/** Only the tool's owner decides. Approving also declines other pending requests for the same dates. */
export const approve = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const me = await requireUser(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan) notFound("Request");
    if (loan.ownerId !== me._id) forbidden("Only the tool's owner can approve this request.");
    if (loan.status !== "requested") throw new ConvexError({ code: "CONFLICT", message: `Request is ${loan.status}.` });
    if (loan.endDate < todayISO()) throw new ConvexError({ code: "CONFLICT", message: "These dates have passed." });
    if ((await overlappingApproved(ctx, loan.toolId, loan.startDate, loan.endDate, loanId)).length) {
      throw new ConvexError({ code: "CONFLICT", message: "The tool is already booked for some of those dates." });
    }

    await ctx.db.patch(loanId, { status: "approved", decidedAt: Date.now() });
    await enqueueLoanEvent(ctx, (await ctx.db.get(loanId))!, "loan.approved", loan.borrowerId);

    const others = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", loan.toolId))
      .collect();
    for (const other of others) {
      if (
        other._id !== loanId &&
        other.status === "requested" &&
        rangesOverlap(other.startDate, other.endDate, loan.startDate, loan.endDate)
      ) {
        await ctx.db.patch(other._id, { status: "declined", decidedAt: Date.now() });
        await enqueueLoanEvent(ctx, (await ctx.db.get(other._id))!, "loan.declined", other.borrowerId);
      }
    }
  },
});

export const decline = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const me = await requireUser(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan) notFound("Request");
    if (loan.ownerId !== me._id) forbidden("Only the tool's owner can decline this request.");
    if (loan.status !== "requested") throw new ConvexError({ code: "CONFLICT", message: `Request is ${loan.status}.` });
    await ctx.db.patch(loanId, { status: "declined", decidedAt: Date.now() });
    await enqueueLoanEvent(ctx, (await ctx.db.get(loanId))!, "loan.declined", loan.borrowerId);
  },
});

/** The borrower can withdraw a request that hasn't been decided yet. */
export const cancel = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const me = await requireUser(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan) notFound("Request");
    if (loan.borrowerId !== me._id) forbidden("Only the borrower can cancel this request.");
    if (loan.status !== "requested") throw new ConvexError({ code: "CONFLICT", message: `Request is ${loan.status}.` });
    await ctx.db.patch(loanId, { status: "cancelled", decidedAt: Date.now() });
    await enqueueLoanEvent(ctx, (await ctx.db.get(loanId))!, "loan.cancelled", loan.ownerId);
  },
});

/** The owner (or an admin) confirms the tool came back. */
export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const me = await requireUser(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan) notFound("Loan");
    if (!isOwnerOrAdmin(me, loan.ownerId)) forbidden("Only the tool's owner can mark it returned.");
    if (loan.status !== "approved") throw new ConvexError({ code: "CONFLICT", message: `Loan is ${loan.status}.` });
    await ctx.db.patch(loanId, { status: "returned", returnedAt: Date.now() });
    await enqueueLoanEvent(ctx, (await ctx.db.get(loanId))!, "loan.returned", loan.borrowerId);
  },
});

/** "My requests": loans where I'm the borrower. */
export const myRequests = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
      .order("desc")
      .collect();
    return await Promise.all(loans.map((l) => present(ctx, l)));
  },
});

/** "Incoming requests": loans on tools I own. */
export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", me._id))
      .order("desc")
      .collect();
    return await Promise.all(loans.map((l) => present(ctx, l)));
  },
});

export const allForAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const loans = await ctx.db.query("loans").order("desc").take(500);
    return await Promise.all(loans.map((l) => present(ctx, l)));
  },
});
