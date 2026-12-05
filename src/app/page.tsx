"use client";

import { Show, SignInButton } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import Link from "next/link";
import { api } from "../../convex/_generated/api";
import { CATEGORY_LABELS, btn } from "@/lib/ui";

export default function Home() {
  const tools = useQuery(api.tools.listPublic);

  return (
    <main className="mx-auto max-w-3xl px-4 py-12">
      <header className="mb-10">
        <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">LendLoop</p>
        <h1 className="mt-2 text-4xl font-bold">Borrow what you need. Lend what you don&apos;t.</h1>
        <p className="mt-3 text-stone-600">A tool-lending board for your neighbourhood.</p>
        <div className="mt-6">
          <Show when="signed-out">
            <SignInButton mode="modal" forceRedirectUrl="/app">
              <button className={btn.primary}>Sign in to lend or borrow</button>
            </SignInButton>
          </Show>
          <Show when="signed-in">
            <Link href="/app" className={btn.primary}>
              Open LendLoop
            </Link>
          </Show>
        </div>
      </header>

      <section>
        <h2 className="mb-3 text-lg font-semibold">Tools available to borrow</h2>
        {tools === undefined ? (
          <p className="text-stone-500">Loading…</p>
        ) : tools.length === 0 ? (
          <p className="text-stone-500">No tools listed yet. Be the first to lend one.</p>
        ) : (
          <ul className="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white">
            {tools.map((t, i) => (
              <li key={i} className="flex items-center justify-between px-4 py-3">
                <span className="font-medium">{t.name}</span>
                <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs text-stone-600">
                  {CATEGORY_LABELS[t.category] ?? t.category}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-stone-500">Owners stay private until you sign in.</p>
      </section>
    </main>
  );
}
