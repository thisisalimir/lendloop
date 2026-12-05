import type { AuthConfig } from "convex/server";

// Clerk issues a JWT from the "convex" JWT template; Convex verifies it against this issuer.
export default {
  providers: [
    {
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN!,
      applicationID: "convex",
    },
  ],
} satisfies AuthConfig;
