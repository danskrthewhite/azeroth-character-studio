const { chromium } = require('playwright');
const fs = require('node:fs/promises');

(async () => {
  const report = { loaded: false, errors: [] };
  let browser;
  try {
    browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    page.on('pageerror', e => report.errors.push(e.message));
    await page.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !document.querySelector('#shot').disabled ||
      document.querySelector('#status').textContent.startsWith('Model load failed:'), { }, { timeout: 180000 });
    report.status = await page.locator('#status').innerText();
    if (await page.locator('#shot').isDisabled()) throw new Error(report.status);
    report.loaded = true;
    report.race = await page.locator('#race').inputValue();
    if (report.race !== 'npc:taunka') throw new Error('Wrong automatic race selection');
    report.animationCount = await page.locator('#clip option').count();
    if (report.animationCount < 1) throw new Error('No animation clips');
    const canvas = page.locator('#stage canvas');
    const before = await canvas.screenshot();
    await page.locator('#play').click();
    await page.waitForFunction(() => Number(document.querySelector('#time').value) > 0, {}, {timeout: 10000});
    await page.locator('#play').click();
    report.pausedTime = Number(await page.locator('#time').inputValue());
    await page.waitForTimeout(300);
    report.freezeVerified = Number(await page.locator('#time').inputValue()) === report.pausedTime;
    report.renderChanged = !before.equals(await canvas.screenshot());
    if (!report.freezeVerified) throw new Error('Animation did not freeze');
    if (!report.renderChanged) throw new Error('Rendered frame did not change');
    if (report.errors.length) throw new Error('Browser errors encountered');
  } catch (e) {
    report.errors.push(e.message);
    process.exitCode = 1;
  } finally {
    await browser?.close();
    await fs.writeFile('render-report.json', JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  }
})();
