/**
 * A word's stable key: its Romanian, lowercased, spaced and unpunctuated.
 * The whole trailing run of spaces and . ! ? … goes in one pass, so "Da. …"
 * is "da" and a second pass does not change it. That run is removed before a
 * slash is spaced, so a form such as "mamă/" stays "mamă / ", the key already
 * stored on a practice sentence.
 */
export function wordKey(value: string) {
  return value
    .normalize("NFC")
    .toLocaleLowerCase("ro")
    .replaceAll("ş", "ș")
    .replaceAll("ţ", "ț")
    .trim()
    .replace(/\s+/gu, " ")
    .replace(/[\s.!?…]+$/u, "")
    .replace(/\s*\/\s*/gu, " / ");
}
