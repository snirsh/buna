import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
const svg = await readFile(new URL('./icon.svg', import.meta.url), 'utf8');
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
try {
  for (const dpr of [1, 2]) {
    const page = await browser.newPage({ viewport: { width: 750, height: 360 }, deviceScaleFactor: dpr });
    await page.setContent(`<style>*{box-sizing:border-box}body{margin:0;padding:32px;background:#f5f6f7;color:#242b30;font:14px/18px Arial}.row{display:flex;gap:24px;align-items:flex-start}.cell{display:flex;flex-direction:column;align-items:center;gap:20px;width:100px;flex-shrink:0}.cell:last-child{width:180px}h1{font-size:22px;line-height:26px;margin:0 0 24px}p{margin:24px 0 0;color:#637078}</style><h1>Reviewed proposal · Figtree ă · DPR ${dpr}</h1><div class=row>${[16,20,32,64,180].map(size=>`<div class=cell><img width=${size} height=${size} src="data:image/svg+xml,${encodeURIComponent(svg)}"><span>${size}px</span></div>`).join('')}</div><p>Thumbnail only. The header stays plain bună.</p>`);
    await page.waitForFunction(() => [...document.images].every(image => image.complete));
    await page.screenshot({ path: new URL(`./verification-dpr${dpr}.png`, import.meta.url).pathname, fullPage: true });
    await page.close();
  }
  const page = await browser.newPage({ viewport: { width: 256, height: 256 }, deviceScaleFactor: 2 });
  await page.setContent(`<style>body{margin:0;background:#f5f6f7;display:grid;place-items:center;width:256px;height:256px}svg{width:180px;height:180px}</style>${svg}`);
  await page.screenshot({ path: new URL('./preview.png', import.meta.url).pathname });
  await page.close();
} finally { await browser.close(); }
