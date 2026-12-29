import { describe, expect, it } from "vitest";
import en from "@renderer/lib/i18n/messages/en";
import es from "@renderer/lib/i18n/messages/es";
import italian from "@renderer/lib/i18n/messages/it";
import pt from "@renderer/lib/i18n/messages/pt";

/** Every text of a dictionary, with the path of its key. */
function texts(node: unknown, path = ""): [string, string][] {
  if (typeof node === "string") return [[path, node]];
  return Object.entries(node as Record<string, unknown>).flatMap(([key, value]) => texts(value, path ? `${path}.${key}` : key));
}

// Churches meet on different days: naming one leaves the others out. Say «during the service», «before the service».
const NAMES_A_DAY =
  /domingo|s[áa]bado|sunday|saturday|domenica|sabato|d[íi]a del culto|service day|giorno del culto|dia do culto/i;

describe.each(Object.entries({ en, es, it: italian, pt }))("the texts in %s", (_locale, dictionary) => {
  const all = texts(dictionary);

  it("name no weekday for the service", () => {
    expect(all.filter(([, text]) => NAMES_A_DAY.test(text))).toEqual([]);
  });

  it("have no em dash: a comma, a colon or a new sentence instead", () => {
    expect(all.filter(([, text]) => text.includes("\u2014"))).toEqual([]);
  });
});
