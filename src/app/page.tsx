import { preloadQuery } from "convex/nextjs";
import { io } from "next/cache";
import { Suspense } from "react";
import { api } from "../../convex/_generated/api";
import { PublicToolList } from "@/components/PublicToolList";
import { AuthButtons } from "@/components/AuthButtons";

// The header is static and prerendered; the public tool list is fetched per request on the server
// (so it's in the first HTML, no client "Loading…" flash) and streamed in, then kept live on the client.
async function PublicTools() {
  await io(); // per-request data: opt this part out of the static prerender
  const preloaded = await preloadQuery(api.tools.listPublic);
  return <PublicToolList preloaded={preloaded} />;
}

export default function Home() {
  return (
    <main id="main" className="mx-auto max-w-3xl px-4 py-12">
      <header className="mb-10">
        <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700" translate="no">
          LendLoop
        </p>
        <h1 className="mt-2 text-4xl font-bold text-balance">Borrow what you need. Lend what you don&apos;t.</h1>
        <p className="mt-3 text-stone-600">A tool-lending board for your neighbourhood.</p>
        <div className="mt-6">
          <AuthButtons />
        </div>
      </header>

      <section>
        <h2 className="mb-3 text-lg font-semibold">Tools available to borrow</h2>
        <Suspense fallback={<p className="text-stone-500">Loading…</p>}>
          <PublicTools />
        </Suspense>
        <p className="mt-3 text-xs text-stone-500">Owners stay private until you sign in.</p>
      </section>
    </main>
  );
}
