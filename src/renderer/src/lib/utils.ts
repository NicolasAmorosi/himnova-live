import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";
import { BUNDLED_BIBLE_SHORT } from "@shared/constants";
import { IpcError } from "@shared/ipc/result";
import { customBibleLanguageLabel } from "@shared/types/bible";

// The semantic shadow scale (globals.css --shadow-surface/raised/overlay) isn't
// part of tailwind-merge's default value list for the `shadow` group, so plain
// twMerge doesn't know shadow-surface and shadow-none conflict — both survive
// and cascade order (not className order) picks the winner. Copied from
// libretto-villaaurora's lib/utils.ts, same reason. The two type steps added
// to `--text-*` (globals.css) likewise: unknown to it, `text-dense` reads as a
// COLOUR and silently removes the `text-foreground` next to it. And
// `--spacing-strip`: unknown, `h-strip` and an `h-auto` after it both survive.
const twMerge = extendTailwindMerge({
  extend: { theme: { shadow: ["surface", "raised", "overlay"], text: ["2xs", "dense"], spacing: ["strip"] } },
});

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export type BoundedSet = {
  has: (value: string) => boolean;
  add: (value: string) => void;
};

/**
 * A `Set` of strings that forgets its oldest entries past `max`.
 *
 * For the module-level registries a virtualized grid needs. A tile that
 * scrolls out of view is unmounted, so anything kept in its own state is gone
 * — but "this url answered 404" and "this url has already decoded once" are
 * facts about the library, not about one mounted component, and re-learning
 * them on every pass is exactly the cost virtualization exists to avoid. Kept
 * bounded because a long session browsing a large library would otherwise grow
 * them without end; a `Set` iterates in insertion order, so its first key is
 * the oldest.
 */
export function createBoundedSet(max: number): BoundedSet {
  const entries = new Set<string>();
  return {
    has: (value) => entries.has(value),
    add: (value) => {
      if (entries.has(value)) return;
      while (entries.size >= max) {
        const oldest = entries.keys().next();
        if (oldest.done) break;
        entries.delete(oldest.value);
      }
      entries.add(value);
    },
  };
}

/** `\p{Diacritic}` rather than the U+0300–U+036F range written out: the two
 *  features that search by name had each spelled that range as raw combining
 *  characters, which render as invisible marks on the bracket before them and
 *  are one careless copy-paste away from being silently wrong. */
const DIACRITICS = /\p{Diacritic}/gu;

/** Case- and accent-insensitive, and trimmed, because every caller is matching
 *  what someone typed into a search box against a name: "  Éxodo " has to find
 *  "exodo". The single implementation for the programs list and the Bible book
 *  search — they were two copies with the same job and slightly different
 *  bodies. */
export function normalizeForSearch(value: string): string {
  return value.trim().normalize("NFD").replace(DIACRITICS, "").toLowerCase();
}

/** `m:ss`, or `h:mm:ss` past the hour mark — the media transport bars' clock.
 *  Negative or non-finite input (a duration not loaded yet) reads as `0:00`
 *  rather than `NaN:NaN`. */
export function formatClock(totalSeconds: number): string {
  const seconds = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Disk sizes for the operator, not for a log: one decimal, binary units, and
 *  the unit picked from the magnitude — a slide cache is quoted in GB, one
 *  deck in MB. Locale-formatted: the decimal separator is the interface
 *  language's (a comma in Spanish, a point in English). */
export function formatBytes(bytes: number, locale = "es"): string {
  const units = ["B", "kB", "MB", "GB", "TB"] as const;
  let value = Math.max(0, bytes);
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit === 0 ? 0 : 1;
  return `${value.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${units[unit]}`;
}

/** A language's name in the interface's language, capitalized like a heading («Inglés», «Portoghese»); a tag
 *  `Intl` has no name for is shown as it is. */
export function languageName(code: string, locale: string): string {
  const custom = customBibleLanguageLabel(code);
  if (custom !== undefined) return custom;
  if (code === "tl") return "Filipino / Tagalog";
  if (code === "ceb") return "Cebuano / Bisaya";
  try {
    const name = new Intl.DisplayNames([locale], { type: "language", fallback: "none" }).of(code);
    if (name) return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
  } catch {
    // Not a language tag at all: `of` throws a RangeError.
  }
  return code;
}

/** A Bible version picker's options: the interface's language first, the rest in the operator's order (owner,
 *  2026-11-09; `sort` is stable), under a heading per language once there is more than one. An included version
 *  carries its short name, for a picker too narrow for the whole one (U14). */
export function bibleVersionOptions(
  versions: readonly { id: number; language: string; name: string; code?: string; isBuiltin?: boolean }[],
  locale: string,
): { group?: string; label: string; short?: string; value: string }[] {
  const grouped = new Set(versions.map((v) => v.language)).size > 1;
  return [...versions]
    .sort((a, b) => Number(b.language === locale) - Number(a.language === locale))
    .map((v) => {
      const short = v.isBuiltin && v.code !== undefined ? BUNDLED_BIBLE_SHORT[v.code] : undefined;
      return {
        label: v.name,
        value: String(v.id),
        ...(short ? { short } : {}),
        ...(grouped ? { group: languageName(v.language, locale) } : {}),
      };
    });
}

/** Items under one heading per language, the languages in the order they first
 *  appear — the operator's arrangement for the installed versions, the
 *  catalog's for the included ones. */
export function byLanguage<T extends { language: string }>(items: readonly T[]): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(item.language, [...(groups.get(item.language) ?? []), item]);
  return [...groups];
}

/** Main's own message when it worded one for the operator (it says which file and why), else `fallback`. An
 *  `UNKNOWN` error is whatever Node, SQLite or a parser threw, in English («Unexpected end of JSON input»), never
 *  a text for the booth (2026-11-22, EC-2). */
export function describeError(error: unknown, fallback: string): string {
  const message = error instanceof IpcError && error.code !== "UNKNOWN" ? error.message.trim() : "";
  return message.length > 0 ? message : fallback;
}
