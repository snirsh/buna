/** A word's stable key: its Romanian, lowercased, spaced and unpunctuated. */
export function wordKey(value: string) {
  return value
    .normalize("NFC")
    .toLocaleLowerCase("ro")
    .replaceAll("ş", "ș")
    .replaceAll("ţ", "ț")
    .trim()
    .replace(/\s+/gu, " ")
    .replace(/\s*\/\s*/gu, " / ")
    .replace(/[.!?…]+$/u, "")
    .trim();
}
