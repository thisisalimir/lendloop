# LendLoop

**Borrow what you need. Lend what you don't.** A neighbourhood tool-lending board: neighbours list tools, request to borrow them for a date range, and get automated notifications and overdue reminders through n8n.

Stack: **Next.js 16 (App Router) · Clerk · Convex · n8n · TypeScript**

---

## Quick start (local)

Requirements: Node 20+, Docker, a free [Clerk](https://clerk.com) application.

```bash
npm install

# 1. Convex: starts a local backend (or links a cloud project) and writes NEXT_PUBLIC_CONVEX_URL to .env.local
npx convex dev            # keep running in its own terminal

# 2. Clerk: create an app, then in the Clerk dashboard enable the Convex integration
#    (or create a JWT template named "convex"). Add the keys to .env.local:
#      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
#      CLERK_SECRET_KEY=sk_test_...

# 3. Server-side settings live on the Convex deployment, not in files:
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://<your-instance>.clerk.accounts.dev
npx convex env set ADMIN_EMAILS you@example.com
npx convex env set CONVEX_TO_N8N_SECRET "$(openssl rand -hex 32)"
npx convex env set N8N_TO_CONVEX_SECRET "$(openssl rand -hex 32)"
npx convex env set N8N_LOAN_EVENT_WEBHOOK_URL http://localhost:5678/webhook/lendloop-loan-event

# 4. n8n: copy the two secrets above into .env.n8n (see .env.n8n.example), then
cp .env.n8n.example .env.n8n   # fill in the values
docker compose up -d
docker compose exec n8n n8n import:workflow --separate --input=/workflows
for id in LendLoopErrorWf1 LendLoopLoanEvnt LendLoopOverdue1; do
  docker compose exec n8n n8n publish:workflow --id=$id
done
docker compose restart n8n

# 5. App
npm run dev                    # http://localhost:3000
npx convex run seed:demo       # optional: demo neighbours, tools and one overdue loan
```

n8n editor: http://localhost:5678. To fire the reminder workflow without waiting for 09:00, open **LendLoop · Overdue reminders** and run it from the **Run now (manual test)** trigger.

> Using Convex cloud instead of the local backend? Set `LENDLOOP_CONVEX_SITE_URL=https://<deployment>.convex.site` in `.env.n8n`, and point `N8N_LOAN_EVENT_WEBHOOK_URL` at an n8n URL that the cloud can reach (n8n Cloud, or a tunnel to your local n8n).

### Troubleshooting

**Signed in, but the app says it can't verify your sign-in.** Convex didn't accept the Clerk token. Check two things:
- `CLERK_JWT_ISSUER_DOMAIN` on Convex is your Clerk Frontend API URL.
- Clerk issues a token for Convex. Either activate Clerk's Convex integration, or create a JWT template named **`convex`** with these claims:

```json
{ "aud": "convex", "name": "{{user.full_name}}", "email": "{{user.primary_email_address}}", "email_verified": "{{user.email_verified}}" }
```

The `email` claim is needed for the admin role (`ADMIN_EMAILS`).

### Tests

```bash
npm test          # 15 Convex tests: access control, booking rules, HMAC, idempotent write-backs
npm run typecheck
npm run lint
```

---

## What it does

**Public page:** tagline, a read-only list of tools (name and category only, no owners), and a "Sign in to lend or borrow" button wired to Clerk.

**Signed in:**
- **Browse:** all tools with availability, filterable by category, with a request form (date range and an optional note).
- **My listings:** create, edit and delete your own tools (name, category, condition, description).
- **My requests:** loans you asked for, and cancel while pending.
- **Incoming requests:** approve or decline requests for your tools, and mark loans as returned.
- **Automation activity** on each loan, e.g. "⏰ Reminder sent 2 days ago".

**Roles**
| | user | admin |
|---|---|---|
| Create / edit / delete **own** listings | ✓ | ✓ |
| Act on requests involving **own** tools or **own** borrowing | ✓ | ✓ |
| Remove **any** listing | | ✓ |
| View **all** loans | | ✓ |
| Mark a lender as **Trusted Lender** | | ✓ |

Admin is granted only by the `ADMIN_EMAILS` setting on the Convex deployment, and only for a verified email. The client can't grant it.

---

## Architecture

```
 Browser (Next.js + Clerk)
   │  Clerk session JWT ("convex" template)
   ▼
 Convex ── queries / mutations ── every function checks identity + role itself
   │
   │ loan changes ──► outbox table (same transaction) ──► scheduled action ── HMAC-signed POST ──► n8n
   │                                                      retries with backoff                     │
   │                                                                                              ▼
   │                                              ┌─ WF1 Loan event notification ─────────────────────┐
   │                                              │ verify HMAC → 202 → build message (mock channel)   │
   │                                              │ → sign → POST /n8n/automation-log (retry 5×)       │
   │                                              └────────────────────────────────────────────────────┘
   │                                              ┌─ WF2 Overdue reminders (daily 09:00 UTC) ──────────┐
   │ ◄── HMAC-signed GET /n8n/overdue-loans ──────│ fetch overdue → one item per loan → build reminder │
   │ ◄── HMAC-signed POST /n8n/automation-log ────│ → sign → write status back (idempotent key)        │
   │                                              └────────────────────────────────────────────────────┘
   │                                              WF3 Error handler: every workflow's errorWorkflow
 automationEvents table (unique idempotencyKey) → shown as activity in the UI
```

### Code map
| Path | What's there |
|---|---|
| `convex/schema.ts` | Tables: users, tools, loans, outbox, automationEvents |
| `convex/lib/auth.ts` | `requireUser` / `requireAdmin`; identity always from the verified JWT |
| `convex/tools.ts`, `convex/loans.ts`, `convex/users.ts` | All business rules and access control |
| `convex/lib/outbox.ts`, `convex/notify.ts` | Outbox and signed delivery to n8n with retries |
| `convex/http.ts`, `convex/automation.ts` | The two signed endpoints n8n calls |
| `convex/lib/hmac.ts` | Signing and verification (shared scheme) |
| `convex/lendloop.test.ts` | Tests |
| `n8n/workflows/*.json` | Exported workflows (no secrets inside) |
| `src/app`, `src/components` | UI |

---

## Security decisions

- **Access control lives in Convex functions, not the UI.** Every mutation loads the caller from the verified Clerk JWT and checks ownership or role before writing. Hiding a button is only convenience. Tests call the functions directly as other users to prove this (e.g. a borrower trying to approve their own request).
- **Signed integration in both directions.** `HMAC-SHA256(secret, "<timestamp>.<METHOD>.<path>.<body>")` in the `X-LendLoop-Signature` header:
  - The method and path are signed, so a signature for one endpoint can't be reused on another.
  - Requests older than 5 minutes are rejected, so a captured request can't be replayed later.
  - Comparison is constant-time.
  - Each direction has its **own** secret, so leaking one doesn't let an attacker forge the other.
  - Rejections return a bare `401` and log the reason server-side only.
- **Secrets** live only in Convex environment variables and in n8n's environment (`.env.n8n`, git-ignored). Workflows read them via `$env`, so the exported JSON contains none.
- **Idempotent write-backs.**
  - Each n8n write-back carries an `idempotencyKey`: `notify:<eventId>` for notifications, `reminder:<loanId>:<date>` for reminders. Convex stores the first one and answers `duplicate: true` to repeats.
  - The reminder workflow also skips loans already reminded today, so re-running it doesn't send a second reminder.
- **No silent failures.**
  - Convex → n8n uses a transactional outbox: the event is written in the same mutation as the loan change. Delivery is retried with exponential backoff (30 s → 4 min, 5 attempts).
  - Permanent errors, such as a rejected signature, are marked `failed` instead of retried forever.
  - The n8n HTTP steps retry; any workflow failure triggers the shared **Error handler** workflow.
- **Input validation.** Typed validators on every function; length limits on text; date ranges checked (no past starts, no reversed ranges, max 60 days); no borrowing your own tool; double bookings are blocked at request time and again at approval.

## Data minimisation

- The **public** list returns only `name` and `category`. No owner, description or IDs.
- **n8n receives only what it needs for one message:**
  - for a loan event: the recipient's name and email, the tool name, the dates and the status;
  - for a reminder: the borrower's name and email, the tool name, the due date and the days overdue.
  - It never sees user IDs from Clerk, roles, other users or listing details.
- Loans keep a snapshot of the tool name, so history stays readable after a listing is removed without keeping the listing itself.
- Notifications use a **mock channel**: the message is built and recorded, not emailed. The recorded activity stores only a short summary, not the message text or email address.

---

## What I'd change for production

1. **A real notification channel** (email via Resend/Postmark, or Slack), with per-user notification preferences and an unsubscribe link.
2. **Hosted n8n** (n8n Cloud or a managed instance) behind HTTPS, plus a **secret-rotation** plan: accept two secrets during a rotation window.
3. **Replay protection beyond the time window:** remember recent signature nonces for 5 minutes.
4. **Monitoring:**
   - alert when outbox rows reach `failed`,
   - alert when the reminder workflow hasn't succeeded in 24 h,
   - send the error handler's output to Slack or PagerDuty instead of the log.
5. **Pagination and indexes for scale** in browse and admin views (currently capped), and a search index on tool names.
6. **Abuse controls:** rate limits on requests, reporting a listing, and an audit log of admin actions.
7. **Data retention:**
   - purge old outbox payloads (they contain an email address) after delivery plus 30 days,
   - a delete-my-account flow that removes the user's listings and anonymises their loan history.
8. Move Trusted Lender and admin roles to **Clerk organisation roles**, if the app grows to several neighbourhoods.
