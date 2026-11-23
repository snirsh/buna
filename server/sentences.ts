import { gzipSync } from "node:zlib";
import data from "./practice-sentences.json" with { type: "json" };
import { buildSentenceIndex, sentenceFileSchema } from "../src/sentences.ts";

const entries = sentenceFileSchema.parse(data);
export const sentenceIndex = buildSentenceIndex(entries);
/** The `GET /api/practice/sentences` body, serialised once at load. */
export const sentencesBody = JSON.stringify(entries);
/** The same body gzipped; it is about a quarter of the size. */
export const sentencesGzip = gzipSync(sentencesBody);
