import { test } from "node:test";
import assert from "node:assert/strict";
import { scheduleLabel } from "./proposals.ts";

test("schedule labels state elapsed duration across daylight saving and midnight", () => {
  assert.equal(
    scheduleLabel({ date: "2030-03-29", start: 90, duration: 90 }),
    "Fri, 29 Mar 2030, 01:30 · 90 minutes",
  );
  assert.equal(
    scheduleLabel({ date: "2030-01-05", start: 1433, duration: 90 }),
    "Sat, 5 Jan 2030, 23:53 · 90 minutes",
  );
});
