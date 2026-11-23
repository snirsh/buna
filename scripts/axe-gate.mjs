import assert from "node:assert/strict";
import AxeBuilder from "@axe-core/playwright";

const impacts = ["critical", "serious", "moderate", "minor"];
const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/**
 * axe-core across a browser check's screens. Serious and critical violations
 * fail the run in `report`, after every screen is scanned, so one run lists
 * them all. Every violation is printed with the counts.
 */
export function axeGate() {
  const rows = [];
  const blocking = [];
  let printed = false;
  function print() {
    if (printed || !rows.length) return;
    printed = true;
    const lines = ["axe (nodes by impact: critical/serious/moderate/minor):"];
    for (const { screen, width, counts, found } of rows)
      lines.push(
        `  ${screen} ${width}: ${impacts.map((impact) => counts[impact]).join("/")}` +
          (found.length ? ` — ${found.join("; ")}` : ""),
      );
    console.log(lines.join("\n"));
  }
  return {
    /** `exclude` skips one selector, for a screen with a known finding. */
    async scan(page, screen, width, { exclude } = {}) {
      const builder = new AxeBuilder({ page }).withTags(tags);
      if (exclude) builder.exclude(exclude);
      const { violations } = await builder.analyze();
      const counts = Object.fromEntries(impacts.map((impact) => [impact, 0]));
      const found = [];
      for (const violation of violations) {
        counts[violation.impact] += violation.nodes.length;
        const where = violation.nodes
          .map((node) => node.target.join(" "))
          .join(", ");
        const entry = `${violation.id} (${violation.impact}) at ${where}`;
        found.push(entry);
        if (violation.impact === "serious" || violation.impact === "critical")
          blocking.push(`${screen} ${width}: ${entry}`);
      }
      rows.push({
        screen: exclude ? `${screen} (without ${exclude})` : screen,
        width,
        counts,
        found,
      });
    },
    /** Prints the table; also safe in a `finally`, so a failed run still shows it. */
    print,
    report() {
      print();
      assert.deepEqual(blocking, [], "no serious or critical axe violations");
    },
  };
}
