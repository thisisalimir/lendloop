"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import { alertClass, btn, errorMessage } from "@/lib/ui";
import { LoanList } from "./LoanList";

export function AdminPanel() {
  const users = useQuery(api.users.listForAdmin);
  const loans = useQuery(api.loans.allForAdmin);
  const setTrusted = useMutation(api.users.setTrustedLender);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="space-y-8">
      <section>
        <h2 className="mb-3 text-lg font-semibold">Members</h2>
        {error && (
          <p role="alert" className={`mb-3 ${alertClass}`}>
            {error}
          </p>
        )}
        {users === undefined ? (
          <p className="text-stone-500">Loading…</p>
        ) : (
          <ul className="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white">
            {users.map((u) => (
              <li key={u._id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <span className="min-w-0 truncate">
                  {u.name} <span className="text-stone-500">{u.email}</span>
                  {u.role === "admin" && <span className="ml-2 text-amber-700">Admin</span>}
                </span>
                <button
                  className={u.trustedLender ? btn.secondary : btn.primary}
                  onClick={async () => {
                    setError(null);
                    try {
                      await setTrusted({ userId: u._id, trusted: !u.trustedLender });
                    } catch (e) {
                      setError(errorMessage(e));
                    }
                  }}
                >
                  {u.trustedLender ? "Remove Trusted Lender" : "Mark Trusted Lender"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h2 className="mb-3 text-lg font-semibold">All loans</h2>
        <LoanList loans={loans} mode="admin" empty="No loans yet." />
      </section>
      <p className="text-xs text-stone-500">To remove any listing, use the “Remove (Admin)” button in Browse.</p>
    </div>
  );
}
