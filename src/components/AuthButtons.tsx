"use client";

import { Show, SignInButton } from "@clerk/nextjs";
import Link from "next/link";
import { btn } from "@/lib/ui";

/** Client-side so the home page shell can stay statically prerendered (no cookies read on the server). */
export function AuthButtons() {
  return (
    <>
      <Show when="signed-out">
        <SignInButton mode="modal" forceRedirectUrl="/app">
          <button className={btn.primary}>Sign in to lend or borrow</button>
        </SignInButton>
      </Show>
      <Show when="signed-in">
        <Link href="/app" className={btn.primary}>
          Open <span translate="no">LendLoop</span>
        </Link>
      </Show>
    </>
  );
}
