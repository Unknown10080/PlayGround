#!/usr/bin/env bash
set -euo pipefail
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CAPTURE_URL="${CAPTURE_URL:?Set CAPTURE_URL to the exact preview URL}"
CAPTURE_DIR="${CAPTURE_DIR:?Set CAPTURE_DIR to an evidence output directory}"
case "$CAPTURE_DIR" in
  "$PROJECT_DIR"|"$PROJECT_DIR"/*) echo 'CAPTURE_DIR must be outside the project source.' >&2; exit 1 ;;
esac
/usr/bin/time -p mkdir -p "$CAPTURE_DIR"
/usr/bin/time -p node --input-type=module <<'NODE'
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';

const output = process.env.CAPTURE_DIR;
const url = process.env.CAPTURE_URL;
let parsed;
try { parsed = new URL(url); } catch { console.error('CAPTURE_URL is not a valid URL.'); process.exit(1); }
if (!['http:', 'https:'].includes(parsed.protocol)) { console.error('CAPTURE_URL must use HTTP or HTTPS.'); process.exit(1); }
const runtime = join(process.env.HOME, '.local/share/omgithub-playwright');
const require = createRequire(join(runtime, 'package.json'));
const timed = async (label, operation) => {
  const start = performance.now();
  try { return await operation(); }
  finally { console.log(`timing ${label}: ${((performance.now() - start) / 1000).toFixed(3)}s`); }
};
let chromium, config, browser;
try {
  ({ chromium } = require('playwright'));
  config = JSON.parse(readFileSync(join(runtime, process.platform === 'darwin' ? 'metal.json' : 'linux.json'), 'utf8'));
} catch (error) {
  console.error(`Browser setup is unavailable: ${error.message}`);
  process.exit(75);
}
if (process.platform === 'linux') {
  try { process.env.DISPLAY ||= ':' + readFileSync(join(runtime, 'display'), 'utf8').trim(); }
  catch (error) { console.error(`Browser display is unavailable: ${error.message}`); process.exit(75); }
}
let resultCode = 0;
try {
  browser = await timed('browser launch', () => chromium.launch({ ...config.browser.launchOptions, timeout: 30000 }));
  for (const [name, width, height] of [['desktop', 1280, 900], ['mobile', 390, 844]]) {
    const page = await timed(`${name} page creation`, () => browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 }));
    page.setDefaultTimeout(20000);
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    const response = await timed(`${name} navigation`, () => page.goto(url, { waitUntil: 'load', timeout: 45000 }));
    if (!response) throw Object.assign(new Error(`${name}: browser returned no navigation response.`), { exitCode: 75 });
    if (!response.ok()) throw Object.assign(new Error(`${name}: HTTP ${response.status()} for ${url}`), { exitCode: response.status() >= 500 || response.status() === 429 ? 75 : 1 });
    await timed(`${name} rendered-content wait`, async () => {
      await page.locator('body').waitFor({ state: 'visible' });
      await page.locator('.showcase').waitFor({ state: 'visible' });
      await page.locator('#pull-one').waitFor({ state: 'visible' });
      await page.evaluate(() => Promise.race([document.fonts.ready, new Promise(resolve => setTimeout(resolve, 6000))]));
      await page.waitForTimeout(600);
    });
    const appCheck = await page.evaluate(() => ({
      title: document.title,
      heading: document.querySelector('.banner-title')?.innerText || '',
      button: document.querySelector('#pull-one')?.innerText || '',
      size: document.querySelector('.showcase')?.getBoundingClientRect().toJSON()
    }));
    if (!appCheck.heading.trim() || !appCheck.button.trim() || appCheck.size.width < 100 || appCheck.size.height < 100) {
      throw new Error(`${name}: app did not render the expected gacha game UI (${JSON.stringify(appCheck)}).`);
    }
    if (pageErrors.length) throw new Error(`${name}: browser rendering error: ${pageErrors.join('; ')}`);
    const destination = join(output, `final-${name}.png`);
    await timed(`${name} screenshot`, () => page.screenshot({ path: destination, fullPage: false, timeout: 30000 }));
    console.log(`Rendered ${name}: ${appCheck.title}; ${appCheck.size.width}×${appCheck.size.height}; ${destination}`);
    await timed(`${name} page close`, () => page.close());
  }
} catch (error) {
  console.error(error);
  resultCode = error.exitCode || (error.name === 'TimeoutError' || /net::|browser|navigation/i.test(error.message) ? 75 : 1);
} finally {
  if (browser) {
    try { await timed('browser close', () => browser.close()); }
    catch (error) { console.error(`Browser close failed: ${error.message}`); resultCode ||= 75; }
  }
}
process.exitCode = resultCode;
NODE
