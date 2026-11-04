import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.CHROME_EXECUTABLE ??
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
try {
  const page = await browser.newPage();
  for (const [source, target, width, height, background] of [
    ["buna-logo.svg", "buna-logo.png", 516, 174, "transparent"],
    ["buna-icon.svg", "favicon-32.png", 32, 32, "transparent"],
    ["buna-icon.svg", "apple-touch-icon.png", 180, 180, "#f1d044"],
  ]) {
    const svg = await readFile(
      new URL(`../public/brand/${source}`, import.meta.url),
      "utf8",
    );
    await page.setViewportSize({ width, height });
    await page.setContent(
      `<style>html,body{margin:0;width:100%;height:100%;background:${background}}svg{display:block;width:100%;height:100%}</style>${svg}`,
    );
    await page.screenshot({
      path: new URL(`../public/brand/${target}`, import.meta.url).pathname,
      omitBackground: background === "transparent",
    });
  }
} finally {
  await browser.close();
}
