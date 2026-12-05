import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const CATEGORIES = ["power-tools", "hand-tools", "garden", "kitchen", "camping", "cleaning", "other"] as const;
export const categoryValidator = v.union(...CATEGORIES.map((c) => v.literal(c)));

export const CONDITIONS = ["new", "good", "fair", "worn"] as const;
export const conditionValidator = v.union(...CONDITIONS.map((c) => v.literal(c)));

export const LOAN_STATUSES = ["requested", "approved", "declined", "cancelled", "returned"] as const;
export const loanStatusValidator = v.union(...LOAN_STATUSES.map((s) => v.literal(s)));

export default defineSchema({
  users: defineTable({
    // Clerk identity, as issued in the JWT. Never trust a client-supplied user id.
    tokenIdentifier: v.string(),
    name: v.string(),
    email: v.optional(v.string()),
    role: v.union(v.literal("admin"), v.literal("user")),
    trustedLender: v.boolean(),
  })
    .index("by_token", ["tokenIdentifier"])
    .index("by_email", ["email"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_category", ["category"]),

  loans: defineTable({
    toolId: v.id("tools"),
    toolName: v.string(), // snapshot, so loan history still reads well if the listing is later removed
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    // ISO dates (YYYY-MM-DD). String order equals date order, so range checks stay simple.
    startDate: v.string(),
    endDate: v.string(),
    status: loanStatusValidator,
    note: v.optional(v.string()),
    decidedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
    lastReminderAt: v.optional(v.number()),
  })
    .index("by_tool", ["toolId"])
    .index("by_owner", ["ownerId"])
    .index("by_borrower", ["borrowerId"])
    .index("by_status_end", ["status", "endDate"]),

  // Transactional outbox: every loan event is written here in the same mutation that changes the loan,
  // then delivered to n8n by a scheduled action with retries. Nothing is lost if n8n is down.
  outbox: defineTable({
    eventId: v.string(),
    loanId: v.id("loans"),
    type: v.string(),
    payload: v.string(), // the exact JSON body that gets signed and sent
    status: v.union(v.literal("pending"), v.literal("delivered"), v.literal("failed"), v.literal("skipped")),
    attempts: v.number(),
    lastError: v.optional(v.string()),
  })
    .index("by_event", ["eventId"])
    .index("by_loan", ["loanId"]),

  // What n8n reports back (notification sent, reminder sent). Unique per idempotencyKey,
  // so n8n retries can never create duplicate records.
  automationEvents: defineTable({
    idempotencyKey: v.string(),
    loanId: v.id("loans"),
    kind: v.union(v.literal("request_notification"), v.literal("overdue_reminder")),
    channel: v.string(),
    summary: v.string(),
    sentAt: v.number(),
  })
    .index("by_key", ["idempotencyKey"])
    .index("by_loan", ["loanId"]),
});
