"use client";

import { type Preloaded, usePreloadedQuery } from "convex/react";
import type { api } from "../../convex/_generated/api";
import { CATEGORY_LABELS } from "@/lib/ui";

/** Renders the server-preloaded list immediately, then stays live via the Convex subscription. */
export function PublicToolList({ preloaded }: { preloaded: Preloaded<typeof api.tools.listPublic> }) {
  const tools = usePreloadedQuery(preloaded);

  if (tools.length === 0) {
    return <p className="text-stone-500">No tools listed yet. Be the first to lend one.</p>;
  }
  return (
    <ul className="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white">
      {tools.map((t, i) => (
        // Public rows intentionally carry no ids (data minimisation), so the index is the key.
        <li key={i} className="flex items-center justify-between gap-3 px-4 py-3">
          <span className="min-w-0 truncate font-medium">{t.name}</span>
          <span className="shrink-0 rounded-full bg-stone-100 px-2.5 py-0.5 text-xs text-stone-600">
            {CATEGORY_LABELS[t.category] ?? t.category}
          </span>
        </li>
      ))}
    </ul>
  );
}
