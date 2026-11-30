/**
 * A word's stable key: its Romanian, lowercased, spaced and unpunctuated.
 * Trailing punctuation is removed before a slash is spaced, so a form such as
 * "mamă/" stays "mamă / " — the key already stored on a practice sentence —
 * and a second pass does not change it.
 */
export function wordKey(value: string) {
  return value
    .normalize("NFC")
    .toLocaleLowerCase("ro")
    .replaceAll("ş", "ș")
    .replaceAll("ţ", "ț")
    .trim()
    .replace(/\s+/gu, " ")
    .replace(/[.!?…]+$/u, "")
    .trim()
    .replace(/\s*\/\s*/gu, " / ");
}
