/** Reading multilingual text and aliases. A plain string or list is in the ontology's first language. */
import type { AliasesT, TextT } from "./schema.js";

/** The text in `lang`, else the first language, else any language given. */
export function textIn(t: TextT | undefined, lang: string, languages: readonly string[]): string | undefined {
  if (t === undefined) return undefined;
  if (typeof t === "string") return t;
  return t[lang] ?? (languages[0] !== undefined ? t[languages[0]] : undefined) ?? Object.values(t)[0];
}

/** Every language version of a text. */
export function allTexts(t: TextT | undefined): string[] {
  if (t === undefined) return [];
  return typeof t === "string" ? [t] : Object.values(t);
}

/** The languages a text is given in; a plain string counts as the first language. */
export function textLanguages(t: TextT | undefined, languages: readonly string[]): string[] {
  if (t === undefined) return [];
  if (typeof t === "string") return languages[0] !== undefined ? [languages[0]] : [];
  return Object.keys(t);
}

/** The aliases in `lang` (a plain list counts as the first language). */
export function aliasesIn(a: AliasesT | undefined, lang: string, languages: readonly string[]): string[] {
  if (a === undefined) return [];
  if (Array.isArray(a)) return lang === languages[0] ? a : [];
  return a[lang] ?? [];
}

/** Every alias in every language. */
export function allAliases(a: AliasesT | undefined): string[] {
  if (a === undefined) return [];
  return Array.isArray(a) ? a : Object.values(a).flat();
}

/** A map form of a text, for writing several languages into it. */
export function textMap(t: TextT | undefined, languages: readonly string[]): Record<string, string> {
  if (t === undefined) return {};
  if (typeof t === "string") return languages[0] !== undefined ? { [languages[0]]: t } : {};
  return { ...t };
}
