import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { httpAction } from "./_generated/server";
import { todayISO } from "./lib/dates";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verifyRequest } from "./lib/hmac";

export const OVERDUE_PATH = "/n8n/overdue-loans";
export const AUTOMATION_LOG_PATH = "/n8n/automation-log";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

type AuthResult = { ok: true; body: string } | { ok: false; response: Response };

/** Verifies the n8n -> Convex signature. Returns the raw body on success, or a 401 response. */
async function authenticate(request: Request, method: string, path: string): Promise<AuthResult> {
  const body = method === "GET" ? "" : await request.text();
  const result = await verifyRequest({
    secret: process.env.N8N_TO_CONVEX_SECRET,
    method,
    path,
    body,
    timestamp: request.headers.get(TIMESTAMP_HEADER),
    signature: request.headers.get(SIGNATURE_HEADER),
  });
  if (!result.ok) {
    // Log the reason server-side, but don't tell the caller which check failed.
    console.warn(`[http] rejected ${method} ${path}: ${result.reason}`);
    return { ok: false, response: json(401, { error: "unauthorized" }) };
  }
  return { ok: true, body };
}

const http = httpRouter();

http.route({
  path: OVERDUE_PATH,
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const auth = await authenticate(request, "GET", OVERDUE_PATH);
    if (!auth.ok) return auth.response;
    const today = todayISO();
    const loans = await ctx.runQuery(internal.automation.overdueLoans, { today });
    return json(200, { today, loans });
  }),
});

const KINDS = new Set(["request_notification", "overdue_reminder"]);

http.route({
  path: AUTOMATION_LOG_PATH,
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const auth = await authenticate(request, "POST", AUTOMATION_LOG_PATH);
    if (!auth.ok) return auth.response;

    let data: Record<string, unknown>;
    try {
      data = JSON.parse(auth.body);
    } catch {
      return json(400, { error: "invalid JSON" });
    }
    const { idempotencyKey, loanId, kind, channel, summary, sentAt } = data;
    if (
      typeof idempotencyKey !== "string" ||
      !idempotencyKey ||
      idempotencyKey.length > 200 ||
      typeof loanId !== "string" ||
      typeof kind !== "string" ||
      !KINDS.has(kind) ||
      typeof summary !== "string"
    ) {
      return json(400, { error: "invalid payload" });
    }
    // The loanId format is checked by the mutation's v.id("loans") validator; a bad id throws -> 400 below.
    try {
      const result = await ctx.runMutation(internal.automation.recordEvent, {
        idempotencyKey,
        loanId: loanId as Id<"loans">,
        kind: kind as "request_notification" | "overdue_reminder",
        channel: typeof channel === "string" ? channel : "unknown",
        summary,
        sentAt: typeof sentAt === "number" ? sentAt : Date.now(),
      });
      if ("missingLoan" in result && result.missingLoan) return json(404, { error: "loan not found" });
      return json(200, { ok: true, duplicate: result.duplicate });
    } catch {
      return json(400, { error: "invalid loanId" });
    }
  }),
});

export default http;
