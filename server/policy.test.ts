import { test } from "node:test";
import assert from "node:assert/strict";
import { createWord } from "../src/model.ts";
import { preserveStoredWordFields } from "./policy.ts";

test("other accepted answers survive an older client's save, even through a re-wording", () => {
  const stored = createWord({
    romanian: "mamă",
    meaning: "אמא",
    english: "mother",
    example: "",
    connection: "",
    alsoAccepted: { he: ["אימא"], en: ["mom"] },
  });
  const { alsoAccepted: _dropped, ...older } = stored;
  for (const [name, incoming, kept] of [
    ["an older client omits the key", older, stored.alsoAccepted],
    [
      "an older client omits the key and edits the Romanian",
      { ...older, romanian: "mama" },
      stored.alsoAccepted,
    ],
    [
      "an older client omits the key and edits the meaning",
      { ...older, meaning: "אם" },
      stored.alsoAccepted,
    ],
    [
      "a current client clears them",
      { ...stored, alsoAccepted: { he: [], en: [] } },
      { he: [], en: [] },
    ],
    [
      "a current client replaces them",
      { ...stored, alsoAccepted: { he: [], en: ["mum"] } },
      { he: [], en: ["mum"] },
    ],
  ] as const) {
    const [saved] = preserveStoredWordFields([incoming], [stored]) as {
      alsoAccepted: unknown;
    }[];
    assert.deepEqual(saved?.alsoAccepted, kept, name);
  }
});
