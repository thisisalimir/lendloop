import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { signRequest } from "./lib/hmac";

/** Logical path both sides sign, independent of n8n's public URL (production vs test webhooks, proxies). */
export const LOAN_EVENT_PATH = "/n8n/loan-event";
const MAX_ATTEMPTS = 5;

export const getOutbox = internalQuery({
  args: { outboxId: v.id("outbox") },
  handler: (ctx, { outboxId }) => ctx.db.get(outboxId),
});

export const recordAttempt = internalMutation({
  args: {
    outboxId: v.id("outbox"),
    status: v.union(v.literal("pending"), v.literal("delivered"), v.literal("failed"), v.literal("skipped")),
    error: v.optional(v.string()),
  },
  handler: async (ctx, { outboxId, status, error }) => {
    const row = await ctx.db.get(outboxId);
    if (!row) return 0;
    const attempts = row.attempts + 1;
    await ctx.db.patch(outboxId, { status, attempts, lastError: error });
    return attempts;
  },
});

/**
 * Sends one outbox event to n8n, signed with HMAC. Retries with exponential backoff
 * (30s, 1m, 2m, 4m) on network errors, 5xx, 408 and 429. Other 4xx responses mean the request
 * itself is wrong (e.g. signature rejected), so retrying wouldn't help; those are marked failed and visible.
 */
export const deliver = internalAction({
  args: { outboxId: v.id("outbox") },
  handler: async (ctx, { outboxId }) => {
    const row = await ctx.runQuery(internal.notify.getOutbox, { outboxId });
    if (!row || row.status !== "pending") return;

    const url = process.env.N8N_LOAN_EVENT_WEBHOOK_URL;
    const secret = process.env.CONVEX_TO_N8N_SECRET;
    if (!url || !secret) {
      await ctx.runMutation(internal.notify.recordAttempt, {
        outboxId,
        status: "skipped",
        error: "n8n webhook not configured",
      });
      return;
    }

    let error: string | undefined;
    let retryable = true;
    try {
      const headers = await signRequest(secret, "POST", LOAN_EVENT_PATH, row.payload);
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": row.eventId, ...headers },
        body: row.payload,
      });
      if (res.ok) {
        await ctx.runMutation(internal.notify.recordAttempt, { outboxId, status: "delivered" });
        return;
      }
      error = `n8n responded ${res.status}`;
      retryable = res.status >= 500 || res.status === 408 || res.status === 429;
    } catch (e) {
      error = `network error: ${e instanceof Error ? e.message : String(e)}`;
    }

    const attempts = await ctx.runMutation(internal.notify.recordAttempt, {
      outboxId,
      status: retryable && row.attempts + 1 < MAX_ATTEMPTS ? "pending" : "failed",
      error,
    });
    if (retryable && attempts < MAX_ATTEMPTS) {
      const delayMs = 30_000 * 2 ** (attempts - 1);
      await ctx.scheduler.runAfter(delayMs, internal.notify.deliver, { outboxId });
    } else {
      console.error(`[outbox] event ${row.eventId} failed after ${attempts} attempt(s): ${error}`);
    }
  },
});
