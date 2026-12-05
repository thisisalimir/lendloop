"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Doc } from "../../convex/_generated/dataModel";
import { CATEGORIES, CONDITIONS } from "../../convex/constants";
import { CATEGORY_LABELS, CONDITION_LABELS, alertClass, btn, errorMessage, formatDate, input, labelClass } from "@/lib/ui";

type ToolInput = Pick<Doc<"tools">, "name" | "category" | "condition" | "description">;
const EMPTY: ToolInput = { name: "", category: "power-tools", condition: "good", description: "" };

export function MyListings() {
  const tools = useQuery(api.tools.myListings);
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const remove = useMutation(api.tools.remove);
  const [editing, setEditing] = useState<Doc<"tools"> | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);

  return (
    <section>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-lg font-semibold">My listings</h2>
        {editing === null && (
          <button className={btn.primary} onClick={() => setEditing("new")}>
            List a Tool
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className={`mb-3 ${alertClass}`}>
          {error}
        </p>
      )}

      {editing !== null && (
        <ToolForm
          initial={editing === "new" ? EMPTY : editing}
          submitLabel={editing === "new" ? "Add Listing" : "Save Changes"}
          onCancel={() => setEditing(null)}
          onSubmit={async (values) => {
            if (editing === "new") await create(values);
            else await update({ toolId: editing._id, ...values });
            setEditing(null);
          }}
        />
      )}

      {tools === undefined ? (
        <p className="text-stone-500">Loading…</p>
      ) : tools.length === 0 ? (
        <p className="text-stone-500">You haven&apos;t listed any tools yet.</p>
      ) : (
        <ul className="space-y-2">
          {tools.map((t) => (
            <li key={t._id} className="flex items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white p-4">
              <div className="min-w-0">
                <p className="truncate font-medium">{t.name}</p>
                <p className="text-xs text-stone-500">
                  {CATEGORY_LABELS[t.category]} · {CONDITION_LABELS[t.condition]} ·{" "}
                  {t.availability.status === "available" ? "Available" : `On loan until ${formatDate(t.availability.until!)}`}
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                <button className={btn.secondary} onClick={() => setEditing(t)}>
                  Edit
                </button>
                <button
                  className={btn.danger}
                  onClick={async () => {
                    if (!confirm(`Delete "${t.name}"?`)) return;
                    setError(null);
                    try {
                      await remove({ toolId: t._id });
                    } catch (e) {
                      setError(errorMessage(e));
                    }
                  }}
                >
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ToolForm(props: {
  initial: ToolInput;
  submitLabel: string;
  onSubmit: (values: ToolInput) => Promise<void>;
  onCancel: () => void;
}) {
  const [values, setValues] = useState<ToolInput>({
    name: props.initial.name,
    category: props.initial.category,
    condition: props.initial.condition,
    description: props.initial.description,
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof ToolInput>(k: K, v: ToolInput[K]) => setValues((s) => ({ ...s, [k]: v }));

  return (
    <form
      className="mb-6 space-y-3 rounded-xl border border-stone-200 bg-white p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await props.onSubmit(values);
        } catch (err) {
          setError(errorMessage(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className={labelClass}>
        Tool name
        <input
          name="toolName"
          autoComplete="off"
          className={input}
          placeholder="e.g. Cordless drill…"
          maxLength={80}
          value={values.name}
          onChange={(e) => set("name", e.target.value)}
          required
        />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className={labelClass}>
          Category
        <select name="category" className={input} value={values.category} onChange={(e) => set("category", e.target.value as ToolInput["category"])}>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABELS[c]}
            </option>
          ))}
        </select>
        </label>
        <label className={labelClass}>
          Condition
        <select name="condition" className={input} value={values.condition} onChange={(e) => set("condition", e.target.value as ToolInput["condition"])}>
          {CONDITIONS.map((c) => (
            <option key={c} value={c}>
              {CONDITION_LABELS[c]}
            </option>
          ))}
        </select>
        </label>
      </div>
      <label className={labelClass}>
        Description (optional)
        <textarea
          name="description"
          autoComplete="off"
          className={input}
          rows={3}
          maxLength={500}
          placeholder="e.g. 18V, comes with two batteries…"
          value={values.description}
          onChange={(e) => set("description", e.target.value)}
        />
      </label>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button className={btn.primary} disabled={busy}>
          {busy ? "Saving…" : props.submitLabel}
        </button>
        <button type="button" className={btn.secondary} onClick={props.onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
