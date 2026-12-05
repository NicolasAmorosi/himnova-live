/** Numeric markers belong to the Himnova-based builds shipped before ALIVE's own releases. */
export const LATEST_WHATS_NEW = "alive:1.0.1";

export const isWhatsNewKey = (value: unknown): value is string =>
  typeof value === "string" && /^(?:alive:)?\d+(\.\d+)*$/.test(value);

export const whatsNewDue = (seen: string | null): boolean => seen !== LATEST_WHATS_NEW;
