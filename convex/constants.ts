// Plain constants shared by the Convex backend and the browser.
// Kept free of "convex/server" imports so client components don't pull server code into the bundle.
export const CATEGORIES = ["power-tools", "hand-tools", "garden", "kitchen", "camping", "cleaning", "other"] as const;
export const CONDITIONS = ["new", "good", "fair", "worn"] as const;
export const LOAN_STATUSES = ["requested", "approved", "declined", "cancelled", "returned"] as const;
