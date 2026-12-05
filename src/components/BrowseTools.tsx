"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { CATEGORIES } from "../../convex/schema";
import { CATEGORY_LABELS, CONDITION_LABELS, btn, errorMessage, input, todayISO } from "@/lib/ui";

type Category = (typeof CATEGORIES)[number];

export function BrowseTools({ isAdmin }: { isAdmin: boolean }) {
  const [category, setCategory] = useState<Category | "">("");
  const tools = useQuery(api.tools.listForMembers, category ? { category } : {});
  const removeTool = useMutation(api.tools.remove);
  const [openId, setOpenId] = useState<Id<"tools"> | null>(null);
  const [error, setError] = useState<string | null>(null);

  return (
    <section>
      <div className="mb-4 flex items-center gap-2">
        <label htmlFor="cat" className="text-sm text-stone-600">
          Category
        </label>
        <select
          id="cat"
          value={category}
          onChange={(e) => setCategory(e.target.value as Category | "")}
          className={`${input} w-auto`}
        >
          <option value="">All</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABELS[c]}
            </option>
          ))}
        </select>
      </div>
      {error && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {tools === undefined ? (
        <p className="text-stone-500">Loading…</p>
      ) : tools.length === 0 ? (
        <p className="text-stone-500">No tools in this category yet.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {tools.map((t) => (
            <li key={t._id} className="rounded-xl border border-stone-200 bg-white p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold">{t.name}</h3>
                  <p className="text-xs text-stone-500">
                    {CATEGORY_LABELS[t.category]} · {CONDITION_LABELS[t.condition]} · by {t.isMine ? "you" : t.ownerName}
                    {t.ownerTrusted && <span className="ml-1 text-emerald-700">✓ Trusted lender</span>}
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${
                    t.availability.status === "available" ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"
                  }`}
                >
                  {t.availability.status === "available" ? "Available" : `On loan until ${t.availability.until}`}
                </span>
              </div>
              {t.description && <p className="mt-2 text-sm text-stone-700">{t.description}</p>}
              <div className="mt-3 flex gap-2">
                {!t.isMine && (
                  <button className={btn.secondary} onClick={() => setOpenId(openId === t._id ? null : t._id)}>
                    {openId === t._id ? "Close" : "Request to borrow"}
                  </button>
                )}
                {isAdmin && (
                  <button
                    className={btn.danger}
                    onClick={async () => {
                      if (!confirm(`Remove "${t.name}" for everyone?`)) return;
                      setError(null);
                      try {
                        await removeTool({ toolId: t._id });
                      } catch (e) {
                        setError(errorMessage(e));
                      }
                    }}
                  >
                    Remove (admin)
                  </button>
                )}
              </div>
              {openId === t._id && <RequestForm toolId={t._id} onDone={() => setOpenId(null)} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function RequestForm({ toolId, onDone }: { toolId: Id<"tools">; onDone: () => void }) {
  const request = useMutation(api.loans.request);
  const today = todayISO();
  const [startDate, setStart] = useState(today);
  const [endDate, setEnd] = useState(today);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="mt-3 space-y-2 rounded-lg bg-stone-50 p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await request({ toolId, startDate, endDate, note: note || undefined });
          onDone();
        } catch (err) {
          setError(errorMessage(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-stone-600">
          From
          <input type="date" className={input} min={today} value={startDate} onChange={(e) => setStart(e.target.value)} required />
        </label>
        <label className="text-xs text-stone-600">
          Until
          <input type="date" className={input} min={startDate} value={endDate} onChange={(e) => setEnd(e.target.value)} required />
        </label>
      </div>
      <input className={input} placeholder="Note for the owner (optional)" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      {error && <p className="text-sm text-red-700">{error}</p>}
      <button className={btn.primary} disabled={busy}>
        {busy ? "Sending…" : "Send request"}
      </button>
    </form>
  );
}
