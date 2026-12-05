"use client";

import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { alertClass, btn, errorMessage, formatDate, timeAgo } from "@/lib/ui";

type Loan = FunctionReturnType<typeof api.loans.myRequests>[number];

const STATUS_STYLE: Record<string, string> = {
  requested: "bg-sky-50 text-sky-800",
  approved: "bg-emerald-50 text-emerald-800",
  declined: "bg-stone-100 text-stone-600",
  cancelled: "bg-stone-100 text-stone-600",
  returned: "bg-stone-100 text-stone-600",
};

export function LoanList(props: { loans: Loan[] | undefined; mode: "borrower" | "owner" | "admin"; empty: string }) {
  const approve = useMutation(api.loans.approve);
  const decline = useMutation(api.loans.decline);
  const cancel = useMutation(api.loans.cancel);
  const markReturned = useMutation(api.loans.markReturned);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Id<"loans"> | null>(null);

  async function run(loanId: Id<"loans">, fn: (args: { loanId: Id<"loans"> }) => Promise<unknown>) {
    setBusy(loanId);
    setError(null);
    try {
      await fn({ loanId });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  if (props.loans === undefined) return <p className="text-stone-500">Loading…</p>;
  if (props.loans.length === 0) return <p className="text-stone-500">{props.empty}</p>;

  return (
    <section>
      {error && (
        <p role="alert" className={`mb-3 ${alertClass}`}>
          {error}
        </p>
      )}
      <ul className="space-y-2">
        {props.loans.map((l) => (
          <li key={l._id} className="rounded-xl border border-stone-200 bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-medium break-words">{l.toolName}</p>
                <p className="text-xs text-stone-500">
                  {formatDate(l.startDate)} → {formatDate(l.endDate)} ·{" "}
                  {props.mode === "borrower"
                    ? `from ${l.ownerName}`
                    : props.mode === "owner"
                      ? `requested by ${l.borrowerName}`
                      : `${l.borrowerName} borrows from ${l.ownerName}`}
                </p>
                {l.note && <p className="mt-1 text-sm break-words text-stone-700">“{l.note}”</p>}
              </div>
              <div className="flex items-center gap-2">
                {l.overdue && <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-700">Overdue</span>}
                <span className={`rounded-full px-2 py-0.5 text-xs capitalize ${STATUS_STYLE[l.status]}`}>{l.status}</span>
              </div>
            </div>

            {l.activity.length > 0 && (
              <ul className="mt-2 space-y-0.5 text-xs text-stone-500">
                {l.activity.map((a, i) => (
                  <li key={i}>
                    {a.kind === "overdue_reminder" ? "⏰ Reminder sent" : "✉️ Notification sent"} {timeAgo(a.sentAt)}
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-3 flex gap-2">
              {props.mode === "owner" && l.status === "requested" && (
                <>
                  <button className={btn.primary} disabled={busy === l._id} onClick={() => run(l._id, approve)}>
                    Approve
                  </button>
                  <button className={btn.secondary} disabled={busy === l._id} onClick={() => run(l._id, decline)}>
                    Decline
                  </button>
                </>
              )}
              {props.mode === "borrower" && l.status === "requested" && (
                <button className={btn.secondary} disabled={busy === l._id} onClick={() => run(l._id, cancel)}>
                  Cancel Request
                </button>
              )}
              {(props.mode === "owner" || props.mode === "admin") && l.status === "approved" && (
                <button className={btn.secondary} disabled={busy === l._id} onClick={() => run(l._id, markReturned)}>
                  Mark Returned
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
