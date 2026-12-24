/**
 * The dictionary mechanics both processes share (`shared/i18n.ts`), and main's
 * reading of an OS language tag.
 */
import { describe, expect, test } from "vitest";
import { interpolate, resolveKey } from "../../src/shared/i18n";
import { toLocale } from "../../src/main/i18n";
import mainEs from "../../src/main/i18n/messages/es";
import mainEn from "../../src/main/i18n/messages/en";
import mainIt from "../../src/main/i18n/messages/it";
import mainPt from "../../src/main/i18n/messages/pt";

const items = "{count, plural, one {# item} other {# items}}";

describe("interpolate", () => {
  test("fills placeholders and leaves unknown ones alone", () => {
    expect(interpolate("{name} (copy)", { name: "Easter" }, "en")).toBe("Easter (copy)");
    expect(interpolate("{name} of {total}", { name: "1" }, "en")).toBe("1 of {total}");
  });

  test("picks the plural form by the locale's rules", () => {
    expect(interpolate(items, { count: 1 }, "en")).toBe("1 item");
    expect(interpolate(items, { count: 0 }, "en")).toBe("0 items");
    // Portuguese counts 0 as singular; Spanish and English do not.
    expect(interpolate(items, { count: 0 }, "pt")).toBe("0 item");
    expect(interpolate(`Hay ${items} sin convertir.`, { count: 3 }, "es")).toBe("Hay 3 items sin convertir.");
  });

  test("an exact form wins over the category", () => {
    expect(interpolate("{n, plural, =0 {none} one {# file} other {# files}}", { n: 0 }, "pt")).toBe("none");
  });
});

describe("toLocale", () => {
  test("reduces an OS tag to a supported locale", () => {
    expect(toLocale("pt-BR")).toBe("pt");
    expect(toLocale("en_GB")).toBe("en");
    expect(toLocale("es-419")).toBe("es");
    expect(toLocale("fr-FR")).toBeNull();
    expect(toLocale("")).toBeNull();
  });
});

/** The renderer's dictionaries sit outside this project's tsconfig: a computed path keeps the type checker out
 *  of them, and their strings are all these tests read. */
const [es, en, it, pt] = await Promise.all(
  ["es", "en", "it", "pt"].map(async (locale) => {
    const path = `../../src/renderer/src/lib/i18n/messages/${locale}.ts`;
    const { default: dictionary } = (await import(path)) as { default: object };
    return dictionary;
  }),
);

/** Every string of a dictionary as `[key.path, value]`. */
function strings(node: unknown, path = ""): [string, string][] {
  if (typeof node === "string") return [[path, node]];
  if (!node || typeof node !== "object") return [];
  return Object.entries(node).flatMap(([key, child]) => strings(child, path ? `${path}.${key}` : key));
}

describe("dictionaries", () => {
  const dictionaries = Object.entries({ es, en, it, pt, mainEs, mainEn, mainIt, mainPt });

  // The owner's rule for text people read: no long dash, and no spaced hyphen or
  // en dash as a pause either (an en dash inside a range, «1–2», is fine).
  test.each(dictionaries)("%s has no long dash nor a spaced dash", (_name, dictionary) => {
    const dashed = strings(dictionary).filter(([, value]) => /\u2014| [-\u2013] /.test(value));
    expect(dashed.map(([key, value]) => `${key}: ${value}`)).toEqual([]);
  });

  // en and pt quote with “ ”, es and it with « »; a straight quote is a typewriter's.
  test.each(dictionaries)("%s quotes with its own marks", (name, dictionary) => {
    const foreign = /(en|pt)$/i.test(name) ? /[«"]/ : /[“"]/;
    const quoted = strings(dictionary).filter(([, value]) => foreign.test(value));
    expect(quoted.map(([key, value]) => `${key}: ${value}`)).toEqual([]);
  });

  // en, it and pt call the order of service a schedule, a scaletta and a roteiro: their word
  // for «program» is left to other software (OBS, vMix, an installer, a song file's editor).
  const software = /^(settings\.ndi\.|welcome\.stream\.|settings\.updatesErrors\.install$|songs\.file)/;
  const program = { en: /\bprograms?\b/i, it: /programm/i, pt: /\bprogramas?\b/i };
  test.each([["en", en, mainEn], ["it", it, mainIt], ["pt", pt, mainPt]] as const)(
    "%s says program only for other software",
    (locale, dictionary, main) => {
      const found = [...strings(dictionary), ...strings(main)].filter(
        ([key, value]) => program[locale].test(value) && !software.test(key),
      );
      expect(found.map(([key, value]) => `${key}: ${value}`)).toEqual([]);
    },
  );
});

/** What only a toast says: it shows three lines of ~40 characters (2026-12-23), and what does not fit would be
 *  nowhere else on screen. A deck's reason may be cut, its panel says it whole, but never what to do (below). */
const ONLY_IN_A_TOAST = {
  renderer: [
    "projector.screenLost",
    "app.controlRecovered",
    "library.relocatedMore",
    "media.unreadableToast",
    "songs.fileUntied",
    "bible.parallelMismatch",
    "audio.toastStripsOffKept",
    "audio.toastStripsOn",
    "audio.toastStripsOffKeptLive",
    "audio.toastStripsOnLive",
  ],
  main: ["bible.unknownFormat", "songs.ewNotFound", "songs.ewOld", "songs.fileChanged", "songs.fileTooLong", "songs.fileUnwritable"],
};
const TOAST_DATA = { name: "clip", file: "gracia.xml", count: 12, version: "RV1909", chapter: "1 Samuel 24", level: "70" };

test.each([
  ["es", es, mainEs],
  ["en", en, mainEn],
  ["it", it, mainIt],
  ["pt", pt, mainPt],
] as const)("what only a toast says fits its three lines (%s)", (locale, renderer, main) => {
  const said = [
    ...ONLY_IN_A_TOAST.renderer.map((key) => [key, resolveKey(renderer!, key)] as const),
    ...ONLY_IN_A_TOAST.main.map((key) => [key, resolveKey(main, key)] as const),
  ];
  // A key gone from the dictionary comes back as itself, and would always fit.
  expect(said.filter(([key, text]) => text === key)).toEqual([]);
  expect(said.map(([, text]) => interpolate(text, TOAST_DATA, locale)).filter((text) => text.length > 115)).toEqual([]);
});

const DECK_REASONS = [
  "rasterCrashed",
  "rasterHung",
  "pdfPassword",
  "deckPassword",
  "deckOldFormat",
  "deckAllHidden",
  "notAPresentation",
  "deckTooSlow",
  "sourceNotResponding",
  "pdfUnreadable",
  "pdfNotRecorded",
];

// A long name takes the toast's first line: what to do, a reason's first clause, has the other two (64 characters in
// the smallest window, measured in the four languages).
test.each([
  ["es", es, mainEs],
  ["en", en, mainEn],
  ["it", it, mainIt],
  ["pt", pt, mainPt],
] as const)("a deck that can't go live says what to do before its toast is cut (%s)", (_locale, renderer, main) => {
  const [, afterName] = resolveKey(renderer!, "deck.liveFailed").replace("{reason}", "").split(/[»”]/);
  const said = DECK_REASONS.map((key) => afterName + resolveKey(main, `slides.${key}`).split(/[:.](?= |$)/)[0]! + ".");
  expect(said.filter((text) => text.length > 64)).toEqual([]);
});
