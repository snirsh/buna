import { test } from "node:test";
import assert from "node:assert/strict";
import { enrichmentRequest } from "./enrichment-request.ts";

test("a topic is one request, cached under the topic", () => {
  assert.deepEqual(enrichmentRequest({ topic: "family" }), {
    cacheKey: "topic:family",
    paths: ["/api/enrichment?topic=family"],
  });
});

test("keys are deduplicated, sorted, encoded one by one and joined with a literal comma", () => {
  const request = enrichmentRequest({
    keys: ["w:pisică", "w:mamă", "w:da, sigur", "w:mamă"],
  });
  const keys = "w%3Ada%2C%20sigur,w%3Amam%C4%83,w%3Apisic%C4%83";
  assert.deepEqual(request, {
    cacheKey: `keys:${keys}`,
    paths: [`/api/enrichment?keys=${keys}`],
  });
  assert.deepEqual(
    request?.paths[0]?.split("=")[1]?.split(",").map(decodeURIComponent),
    ["w:da, sigur", "w:mamă", "w:pisică"],
  );
});

test("the same words in another order share one cache key", () => {
  assert.equal(
    enrichmentRequest({ keys: ["w:b", "w:a"] })?.cacheKey,
    enrichmentRequest({ keys: ["w:a", "w:b", "w:a"] })?.cacheKey,
  );
});

test("no keys means no request", () => {
  assert.equal(enrichmentRequest({ keys: [] }), null);
});

test("a key the API would refuse is left out of the request", () => {
  const long = `w:${"a".repeat(201)}`;
  assert.deepEqual(
    enrichmentRequest({ keys: ["w:", "w:mamă", long, "w:da.", "w:x\u0000"] }),
    enrichmentRequest({ keys: ["w:mamă"] }),
  );
  assert.equal(enrichmentRequest({ keys: ["w:", long] }), null);
});

test("more than 100 keys split into requests of at most 100", () => {
  const keys = Array.from({ length: 201 }, (_, index) => `w:k${String(index).padStart(3, "0")}`);
  const request = enrichmentRequest({ keys });
  const sizes = request?.paths.map((path) => path.split("=")[1]?.split(",").length);
  assert.deepEqual(sizes, [100, 100, 1]);
  assert.deepEqual(
    request?.paths.flatMap((path) => path.split("=")[1]?.split(",").map(decodeURIComponent)),
    keys,
  );
});

test("a plan is one request, cached under the plan", () => {
  assert.deepEqual(enrichmentRequest({ plan: "07b" }), {
    cacheKey: "plan:07b",
    paths: ["/api/enrichment?plan=07b"],
  });
  assert.deepEqual(enrichmentRequest({ plan: "07&topic=family" })?.paths, [
    "/api/enrichment?plan=07%26topic%3Dfamily",
  ]);
});
