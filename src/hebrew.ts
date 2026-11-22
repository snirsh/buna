/**
 * Text whose first strong letter is Hebrew, as `dir="auto"` would decide,
 * so "Verbs (פעלים)" stays an English, left-to-right name.
 */
export const hebrewText = /^[^\p{L}]*[֐-׿]/u;
