import { expect, test } from "vitest";
import { LATEST_WHATS_NEW, isWhatsNewKey, whatsNewDue } from "../../src/shared/whats-new";

test("legacy profiles see ALIVE release notes once, even with a higher Himnova version", () => {
  expect(isWhatsNewKey("2.16")).toBe(true);
  expect(isWhatsNewKey(LATEST_WHATS_NEW)).toBe(true);
  expect(isWhatsNewKey("alive:bogus")).toBe(false);
  expect(whatsNewDue(null)).toBe(true);
  expect(whatsNewDue("2.16")).toBe(true);
  expect(whatsNewDue("alive:1.0.0")).toBe(true);
  expect(whatsNewDue(LATEST_WHATS_NEW)).toBe(false);
});
