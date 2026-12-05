/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { AUTOMATION_LOG_PATH, OVERDUE_PATH } from "./http";
import { signRequest, verifyRequest } from "./lib/hmac";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const SECRET = "test-n8n-to-convex-secret";

function future(days: number) {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

async function setup() {
  const t = convexTest(schema, modules);
  const alice = t.withIdentity({ name: "Alice", email: "alice@example.com", subject: "alice" });
  const bob = t.withIdentity({ name: "Bob", email: "bob@example.com", subject: "bob" });
  const carol = t.withIdentity({ name: "Carol", email: "carol@example.com", subject: "carol" });
  const admin = t.withIdentity({ name: "Admin", email: "admin@example.com", subject: "admin" });
  for (const u of [alice, bob, carol, admin]) await u.mutation(api.users.store, {});
  const drillId = await alice.mutation(api.tools.create, {
    name: "Cordless drill",
    category: "power-tools",
    condition: "good",
    description: "18V, two batteries",
  });
  return { t, alice, bob, carol, admin, drillId };
}

beforeEach(() => {
  vi.stubEnv("ADMIN_EMAILS", "admin@example.com");
  vi.stubEnv("N8N_TO_CONVEX_SECRET", SECRET);
});
afterEach(() => vi.unstubAllEnvs());

describe("data minimisation", () => {
  test("public tool list exposes only name and category", async () => {
    const { t } = await setup();
    const list = await t.query(api.tools.listPublic, {});
    expect(list).toEqual([{ name: "Cordless drill", category: "power-tools" }]);
  });

  test("member views require sign-in", async () => {
    const { t } = await setup();
    await expect(t.query(api.tools.listForMembers, {})).rejects.toThrow(/sign in/i);
  });
});

describe("role-based access control (enforced in Convex, not the UI)", () => {
  test("users can only edit their own listings", async () => {
    const { bob, drillId } = await setup();
    await expect(
      bob.mutation(api.tools.update, {
        toolId: drillId,
        name: "Mine now",
        category: "power-tools",
        condition: "good",
        description: "",
      }),
    ).rejects.toThrow(/own listings/);
  });

  test("admin can remove any listing; others cannot", async () => {
    const { t, bob, admin, drillId } = await setup();
    await expect(bob.mutation(api.tools.remove, { toolId: drillId })).rejects.toThrow(/own listings/);
    await admin.mutation(api.tools.remove, { toolId: drillId });
    expect(await t.query(api.tools.listPublic, {})).toEqual([]);
  });

  test("admin role comes from server config, not the client", async () => {
    const { alice, admin } = await setup();
    expect((await alice.query(api.users.me, {}))?.role).toBe("user");
    expect((await admin.query(api.users.me, {}))?.role).toBe("admin");
    await expect(alice.query(api.loans.allForAdmin, {})).rejects.toThrow(/Admins only/);
  });

  test("only admins can mark a trusted lender", async () => {
    const { alice, bob, admin } = await setup();
    const aliceId = (await alice.query(api.users.me, {}))!._id;
    await expect(bob.mutation(api.users.setTrustedLender, { userId: aliceId, trusted: true })).rejects.toThrow(
      /Admins only/,
    );
    await admin.mutation(api.users.setTrustedLender, { userId: aliceId, trusted: true });
    expect((await alice.query(api.users.me, {}))?.trustedLender).toBe(true);
  });
});

describe("borrowing flow", () => {
  test("can't borrow your own tool", async () => {
    const { alice, drillId } = await setup();
    await expect(
      alice.mutation(api.loans.request, { toolId: drillId, startDate: future(1), endDate: future(3) }),
    ).rejects.toThrow(/own tool/);
  });

  test("only the owner can approve; borrower cannot approve their own request", async () => {
    const { alice, bob, carol, drillId } = await setup();
    const loanId = await bob.mutation(api.loans.request, { toolId: drillId, startDate: future(1), endDate: future(3) });
    await expect(bob.mutation(api.loans.approve, { loanId })).rejects.toThrow(/owner/);
    await expect(carol.mutation(api.loans.approve, { loanId })).rejects.toThrow(/owner/);
    await alice.mutation(api.loans.approve, { loanId });
    const [loan] = await bob.query(api.loans.myRequests, {});
    expect(loan.status).toBe("approved");
  });

  test("approving declines overlapping pending requests and blocks double booking", async () => {
    const { alice, bob, carol, drillId } = await setup();
    const bobLoan = await bob.mutation(api.loans.request, { toolId: drillId, startDate: future(2), endDate: future(5) });
    const carolLoan = await carol.mutation(api.loans.request, {
      toolId: drillId,
      startDate: future(4),
      endDate: future(6),
    });
    await alice.mutation(api.loans.approve, { loanId: bobLoan });
    const [carols] = await carol.query(api.loans.myRequests, {});
    expect(carols._id).toBe(carolLoan);
    expect(carols.status).toBe("declined");
    await expect(
      carol.mutation(api.loans.request, { toolId: drillId, startDate: future(3), endDate: future(4) }),
    ).rejects.toThrow(/already booked/);
  });

  test("rejects invalid date ranges", async () => {
    const { bob, drillId } = await setup();
    await expect(
      bob.mutation(api.loans.request, { toolId: drillId, startDate: future(5), endDate: future(2) }),
    ).rejects.toThrow(/before start/);
  });

  test("every loan change writes an outbox event addressed to the right person", async () => {
    const { t, alice, bob, drillId } = await setup();
    const loanId = await bob.mutation(api.loans.request, { toolId: drillId, startDate: future(1), endDate: future(2) });
    await alice.mutation(api.loans.approve, { loanId });
    const events = await t.run((ctx) => ctx.db.query("outbox").collect());
    const parsed = events.map((e) => JSON.parse(e.payload));
    expect(parsed.map((p) => p.type)).toEqual(["loan.requested", "loan.approved"]);
    expect(parsed[0].recipient.email).toBe("alice@example.com"); // owner hears about the request
    expect(parsed[1].recipient.email).toBe("bob@example.com"); // borrower hears about the decision
    expect(Object.keys(parsed[0].loan).sort()).toEqual(["endDate", "id", "startDate", "status", "toolName"]);
  });
});

describe("HMAC signing", () => {
  test("accepts a valid signature and rejects tampering or replay", async () => {
    const body = '{"a":1}';
    const headers = await signRequest(SECRET, "POST", "/x", body);
    const base = {
      secret: SECRET,
      method: "POST",
      path: "/x",
      body,
      timestamp: headers["X-LendLoop-Timestamp"],
      signature: headers["X-LendLoop-Signature"],
    };
    expect(await verifyRequest(base)).toEqual({ ok: true });
    expect((await verifyRequest({ ...base, body: '{"a":2}' })).ok).toBe(false);
    expect((await verifyRequest({ ...base, path: "/y" })).ok).toBe(false);
    expect((await verifyRequest({ ...base, secret: "other" })).ok).toBe(false);
    expect((await verifyRequest({ ...base, nowMs: Date.now() + 10 * 60_000 })).ok).toBe(false);
  });
});

describe("n8n endpoints", () => {
  async function overdueLoan() {
    const env = await setup();
    const loanId = await env.bob.mutation(api.loans.request, {
      toolId: env.drillId,
      startDate: future(1),
      endDate: future(2),
    });
    await env.alice.mutation(api.loans.approve, { loanId });
    // Move the loan into the past to make it overdue.
    await env.t.run((ctx) => ctx.db.patch(loanId, { startDate: "2026-01-01", endDate: "2026-01-03" }));
    return { ...env, loanId };
  }

  test("overdue endpoint rejects unsigned requests", async () => {
    const { t } = await setup();
    const res = await t.fetch(OVERDUE_PATH, { method: "GET" });
    expect(res.status).toBe(401);
  });

  test("overdue endpoint returns only what a reminder needs", async () => {
    const { t, loanId } = await overdueLoan();
    const headers = await signRequest(SECRET, "GET", OVERDUE_PATH, "");
    const res = await t.fetch(OVERDUE_PATH, { method: "GET", headers });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.loans).toHaveLength(1);
    expect(data.loans[0]).toMatchObject({ loanId, toolName: "Cordless drill", borrower: { name: "Bob" } });
    expect(Object.keys(data.loans[0]).sort()).toEqual([
      "borrower",
      "daysOverdue",
      "endDate",
      "lastReminderAt",
      "loanId",
      "toolName",
    ]);
  });

  test("automation write-back is idempotent", async () => {
    const { t, loanId } = await overdueLoan();
    const body = JSON.stringify({
      idempotencyKey: `reminder:${loanId}:2026-12-05`,
      loanId,
      kind: "overdue_reminder",
      channel: "mock",
      summary: "Reminder sent to Bob",
      sentAt: Date.now(),
    });
    const send = async () =>
      t.fetch(AUTOMATION_LOG_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await signRequest(SECRET, "POST", AUTOMATION_LOG_PATH, body)) },
        body,
      });
    expect(await (await send()).json()).toEqual({ ok: true, duplicate: false });
    expect(await (await send()).json()).toEqual({ ok: true, duplicate: true });
    const events = await t.run((ctx) => ctx.db.query("automationEvents").collect());
    expect(events).toHaveLength(1);
    const loan = await t.run((ctx) => ctx.db.get(loanId));
    expect(loan?.lastReminderAt).toBeTypeOf("number");
  });
});
