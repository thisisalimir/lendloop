"use client";

import { UserButton } from "@clerk/nextjs";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "../../../convex/_generated/api";
import { AdminPanel } from "@/components/AdminPanel";
import { BrowseTools } from "@/components/BrowseTools";
import { LoanList } from "@/components/LoanList";
import { MyListings } from "@/components/MyListings";

const TABS = [
  { id: "browse", label: "Browse" },
  { id: "listings", label: "My listings" },
  { id: "requests", label: "My requests" },
  { id: "incoming", label: "Incoming requests" },
] as const;
type TabId = (typeof TABS)[number]["id"] | "admin";

/** Makes sure a users row exists for the signed-in Clerk user before any member query runs. */
function useStoreUser() {
  const { isAuthenticated } = useConvexAuth();
  const store = useMutation(api.users.store);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    store().then(() => !cancelled && setReady(true));
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, store]);
  return ready;
}

export default function AppPage() {
  const ready = useStoreUser();
  const me = useQuery(api.users.me, ready ? {} : "skip");
  const [tab, setTab] = useState<TabId>("browse");
  const myRequests = useQuery(api.loans.myRequests, ready ? {} : "skip");
  const incoming = useQuery(api.loans.incoming, ready ? {} : "skip");
  const pendingIncoming = incoming?.filter((l) => l.status === "requested").length ?? 0;

  const tabs = me?.role === "admin" ? [...TABS, { id: "admin" as const, label: "Admin" }] : TABS;

  return (
    <div className="mx-auto max-w-4xl px-4 py-6">
      <header className="mb-6 flex items-center justify-between">
        <Link href="/" className="text-lg font-bold">
          Lend<span className="text-emerald-700">Loop</span>
        </Link>
        <div className="flex items-center gap-3 text-sm text-stone-600">
          {me && (
            <span>
              {me.name}
              {me.trustedLender && <span className="ml-1 text-emerald-700">· Trusted lender</span>}
              {me.role === "admin" && <span className="ml-1 text-amber-700">· Admin</span>}
            </span>
          )}
          <UserButton />
        </div>
      </header>

      <nav className="mb-6 flex flex-wrap gap-1 border-b border-stone-200">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${
              tab === t.id ? "border-emerald-700 text-emerald-800" : "border-transparent text-stone-500 hover:text-stone-800"
            }`}
          >
            {t.label}
            {t.id === "incoming" && pendingIncoming > 0 && (
              <span className="ml-1.5 rounded-full bg-emerald-700 px-1.5 text-xs text-white">{pendingIncoming}</span>
            )}
          </button>
        ))}
      </nav>

      {!ready || me === undefined ? (
        <p className="text-stone-500">Loading…</p>
      ) : (
        <>
          {tab === "browse" && <BrowseTools isAdmin={me?.role === "admin"} />}
          {tab === "listings" && <MyListings />}
          {tab === "requests" && <LoanList loans={myRequests} mode="borrower" empty="You haven't asked to borrow anything yet." />}
          {tab === "incoming" && <LoanList loans={incoming} mode="owner" empty="No requests for your tools yet." />}
          {tab === "admin" && me?.role === "admin" && <AdminPanel />}
        </>
      )}
    </div>
  );
}
