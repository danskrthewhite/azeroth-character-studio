const { chromium } = require('playwright');
const fs = require('node:fs/promises');

(async () => {
  const report = { models: [], errors: [] };
  let browser;
  try {
    browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    const manifest = JSON.parse(await fs.readFile('public/assets/manifest.json', 'utf8'));
    for (const race of manifest.races) {
      for (const body of race.bodies) {
        const item = { race: race.id, body: body.id, name: body.name, loaded: false };
        report.models.push(item);
        // Fresh page per body bounds memory and prevents stale model false positives.
        const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
        page.on('pageerror', e => report.errors.push(e.message));
        try {
          await page.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
          await page.waitForFunction(id => [...document.querySelector('#race').options].some(o => o.value === id && !o.textContent.includes('unavailable')), race.id);
          await page.locator('#race').selectOption(race.id);
          await page.locator('#body').selectOption(body.id);
          const expected = race.name + ' · ' + body.name + ' · ' + body.appearances[0].name;
          await page.waitForFunction(name => document.querySelector('#status').textContent.startsWith(name + ' · ') ||
            document.querySelector('#status').textContent.startsWith('Model load failed:'), expected, { timeout: 180000 });
          item.status = await page.locator('#status').innerText();
          if (!item.status.startsWith(expected + ' · ') || await page.locator('#shot').isDisabled()) throw new Error(item.status);
          item.loaded = true;
          item.animationCount = await page.locator('#clip option').count();
          if (item.animationCount < 1 || await page.locator('#play').isDisabled()) throw new Error('No playable animation clips');
          const canvas = page.locator('#stage canvas');
          const before = await canvas.screenshot();
          await page.locator('#play').click();
          await page.waitForFunction(() => Number(document.querySelector('#time').value) > 0, {}, {timeout: 10000});
          await page.locator('#play').click();
          item.pausedTime = Number(await page.locator('#time').inputValue());
          await page.waitForTimeout(300);
          item.freezeVerified = Number(await page.locator('#time').inputValue()) === item.pausedTime;
          item.renderChanged = !before.equals(await canvas.screenshot());
          if (!item.freezeVerified || !item.renderChanged) throw new Error('Playback or freeze check failed');
        } catch (e) {
          item.error = e.message;
          report.errors.push(race.id + '/' + body.id + ': ' + e.message);
        } finally {
          await page.close();
        }
      }
    }
    if (report.errors.length || !report.models.length) throw new Error('Rendering smoke test failed');
  } catch (e) {
    report.errors.push(e.message);
    process.exitCode = 1;
  } finally {
    await browser?.close();
    await fs.writeFile('render-report.json', JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  }
})();
