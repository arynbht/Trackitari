/** A computer's language setting. Null for one that names no language, such as Linux's plain "C". */
export function localeOf(language: string): Intl.Locale | null {
  try {
    return new Intl.Locale(language);
  } catch {
    return null;
  }
}
