import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const directory = resolve(process.argv[2] ?? '.impeccable/arena-logo/round-2');
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
try {
  const sources = await Promise.all([1, 2].map((number) => readFile(`${directory}/candidate-${number}/proposal.svg`, 'utf8')));
  for (const dpr of [1, 2]) {
    const context = await browser.newContext({ viewport: { width: 1140, height: 720 }, deviceScaleFactor: dpr });
    const page = await context.newPage();
    const pixels = [];
    for (const source of sources) {
      await page.setViewportSize({ width: 16, height: 16 });
      await page.setContent(`<style>html,body{margin:0;width:16px;height:16px}svg{display:block;width:16px;height:16px}</style>${source}`);
      pixels.push((await page.screenshot()).toString('base64'));
    }
    await page.setViewportSize({ width: 1140, height: 720 });
    await page.setContent(`<style>*{box-sizing:border-box}body{margin:0;background:#f5f6f7;color:#242b30;font:15px Arial,sans-serif}header{padding:28px 32px;border-bottom:1px solid #e0e4e6}h1{font-size:24px;margin:0 0 8px}p{margin:0;color:#637078}.row{padding:24px 32px;background:#fff;border-bottom:1px solid #e0e4e6;display:flex;align-items:center;justify-content:space-between;gap:20px;min-height:260px}.cell{display:flex;flex-direction:column;gap:18px;align-items:center;min-width:48px}.label{font-size:12px;color:#637078}.candidate{width:100px;font-weight:bold}.zoom{image-rendering:pixelated}footer{padding:24px 32px;color:#637078;font-size:13px}</style><header><h1>Bună icon Arena · round 2 · DPR ${dpr}</h1><p>Native Figtree Regular ă. Actual CSS sizes, plus a labelled enlargement of the 16px raster.</p></header>${sources.map((source,index)=>`<section class=row><div class=candidate>Candidate ${index+1}</div>${[16,20,32,64,180].map(size=>`<div class=cell><img alt="Candidate ${index+1} at ${size}px" width=${size} height=${size} src="data:image/svg+xml,${encodeURIComponent(source)}"><span class=label>${size}px</span></div>`).join('')}<div class=cell><img class=zoom alt="16px raster enlarged" width=128 height=128 src="data:image/png;base64,${pixels[index]}"><span class=label>16px raster ×8</span></div></section>`).join('')}<footer>Both use whole, unchanged font outlines. No separate accent movement. Header remains plain bună.</footer>`);
    await page.waitForFunction(() => [...document.images].every(image => image.complete));
    await page.screenshot({ path: `${directory}/comparison-dpr${dpr}.png`, fullPage: true });
    await context.close();
  }
} finally { await browser.close(); }
