"use client";

import { UserButton } from "@clerk/nextjs";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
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
const TAB_IDS: TabId[] = [...TABS.map((t) => t.id), "admin"];

/**
 * Makes sure a users row exists for the signed-in Clerk user before any member query runs.
 * Reports a problem instead of spinning forever if Convex can't verify the Clerk token.
 */
function useStoreUser() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const store = useMutation(api.users.store);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    store().then(
      () => !cancelled && setReady(true),
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, store]);
  return { ready, authProblem: failed || (!isLoading && !isAuthenticated) };
}

export default function AppPage() {
  // useSearchParams needs a Suspense boundary in the App Router.
  return (
    <Suspense fallback={<p className="mx-auto max-w-4xl px-4 py-6 text-stone-500">Loading…</p>}>
      <AppContent />
    </Suspense>
  );
}

function AppContent() {
  const { ready, authProblem } = useStoreUser();
  const me = useQuery(api.users.me, ready ? {} : "skip");
  // The active tab lives in the URL (?tab=incoming) so views can be linked and survive a refresh.
  const searchParams = useSearchParams();
  const router = useRouter();
  const requested = searchParams.get("tab");
  const tab: TabId = TAB_IDS.includes(requested as TabId) ? (requested as TabId) : "browse";
  const setTab = (next: TabId) => router.replace(`/app?tab=${next}`, { scroll: false });
  const myRequests = useQuery(api.loans.myRequests, ready && tab === "requests" ? {} : "skip");
  const incoming = useQuery(api.loans.incoming, ready ? {} : "skip");
  const pendingIncoming = incoming?.filter((l) => l.status === "requested").length ?? 0;

  const tabs = me?.role === "admin" ? [...TABS, { id: "admin" as const, label: "Admin" }] : TABS;

  return (
    <main id="main" className="mx-auto max-w-4xl px-4 py-6">
      <header className="mb-6 flex items-center justify-between">
        <Link href="/" className="text-lg font-bold" translate="no">
          Lend<span className="text-emerald-700">Loop</span>
        </Link>
        <div className="flex min-w-0 items-center gap-3 text-sm text-stone-600">
          {me && (
            <span className="truncate">
              {me.name}
              {me.trustedLender && <span className="ml-1 text-emerald-700">· Trusted Lender</span>}
              {me.role === "admin" && <span className="ml-1 text-amber-700">· Admin</span>}
            </span>
          )}
          <UserButton />
        </div>
      </header>

      <nav role="tablist" aria-label="Sections" className="mb-6 flex flex-wrap gap-1 border-b border-stone-200">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-emerald-600 ${
              tab === t.id ? "border-emerald-700 text-emerald-800" : "border-transparent text-stone-500 hover:text-stone-800"
            }`}
          >
            {t.label}
            {t.id === "incoming" && pendingIncoming > 0 && (
              <span className="ml-1.5 rounded-full bg-emerald-700 px-1.5 text-xs text-white tabular-nums" aria-label={`${pendingIncoming} pending`}>
                {pendingIncoming}
              </span>
            )}
          </button>
        ))}
      </nav>

      {authProblem && !ready ? (
        <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-medium">We couldn&apos;t verify your sign-in with the server.</p>
          <p className="mt-1">Please refresh the page. If this keeps happening, see “Troubleshooting” in the README.</p>
        </div>
      ) : !ready || me === undefined ? (
        <p className="text-stone-500" aria-live="polite">
          Loading…
        </p>
      ) : (
        <>
          {tab === "browse" && <BrowseTools isAdmin={me?.role === "admin"} />}
          {tab === "listings" && <MyListings />}
          {tab === "requests" && <LoanList loans={myRequests} mode="borrower" empty="You haven't asked to borrow anything yet." />}
          {tab === "incoming" && <LoanList loans={incoming} mode="owner" empty="No requests for your tools yet." />}
          {tab === "admin" && me?.role === "admin" && <AdminPanel />}
        </>
      )}
    </main>
  );
}
