import type { Doc, Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import type { MutationCtx } from "../_generated/server";

export type LoanEventType = "loan.requested" | "loan.approved" | "loan.declined" | "loan.cancelled" | "loan.returned";

/**
 * Writes a loan event to the outbox in the same transaction as the loan change, then schedules delivery.
 * If the mutation fails, no event is written; if n8n is down, the scheduled action retries.
 *
 * Data minimisation: n8n receives only what it needs to notify one person:
 * the recipient's name and email, the tool name, the dates and the new status.
 */
export async function enqueueLoanEvent(
  ctx: MutationCtx,
  loan: Doc<"loans">,
  type: LoanEventType,
  recipientId: Id<"users">,
) {
  const recipient = await ctx.db.get(recipientId);
  if (!recipient) return;
  const eventId = `${loan._id}:${type}:${Date.now()}`;
  const payload = JSON.stringify({
    eventId,
    type,
    occurredAt: new Date().toISOString(),
    loan: {
      id: loan._id,
      toolName: loan.toolName,
      startDate: loan.startDate,
      endDate: loan.endDate,
      status: loan.status,
    },
    recipient: { name: recipient.name, email: recipient.email ?? null },
  });
  const outboxId = await ctx.db.insert("outbox", {
    eventId,
    loanId: loan._id,
    type,
    payload,
    status: "pending",
    attempts: 0,
  });
  await ctx.scheduler.runAfter(0, internal.notify.deliver, { outboxId });
}
