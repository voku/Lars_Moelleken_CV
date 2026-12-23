// Draws public/og-image.png, the picture shown when the CV is shared. Run: node scripts/og-image.mjs
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(`<!doctype html><meta charset="utf-8"><style>
  body { margin: 0; width: 1200px; height: 630px; box-sizing: border-box; padding: 84px 88px; background: #0f172a; color: #f8fafc;
    font-family: Inter, "Liberation Sans", Arial, sans-serif; display: flex; flex-direction: column; justify-content: space-between; }
  h1 { margin: 0; font-size: 96px; line-height: 1.05; letter-spacing: -2px; }
  h2 { margin: 24px 0 0; font-size: 42px; font-weight: 500; color: #38bdf8; }
  p { margin: 0; font-size: 32px; color: #cbd5e1; }
  p + p { margin-top: 20px; color: #94a3b8; font-size: 28px; }
</style>
<div><h1>Lars Moelleken</h1><h2>Senior PHP Developer &amp; Software Architect</h2></div>
<div><p>PHP 8 · PHPStan max · Legacy Modernization · Agent Engineering</p><p>voku.github.io/Lars_Moelleken_CV</p></div>`);
await page.screenshot({ path: fileURLToPath(new URL("../public/og-image.png", import.meta.url)) });
await browser.close();
