/** Numeric markers belong to the Himnova-based builds shipped before ALIVE's own releases. */
// The sanctuary update supersedes the 1.0.1 pilot's notes at the same app version.
export const LATEST_WHATS_NEW = "alive:1.0.1.1";

export const isWhatsNewKey = (value: unknown): value is string =>
  typeof value === "string" && /^(?:alive:)?\d+(\.\d+)*$/.test(value);

export const whatsNewDue = (seen: string | null): boolean => seen !== LATEST_WHATS_NEW;
