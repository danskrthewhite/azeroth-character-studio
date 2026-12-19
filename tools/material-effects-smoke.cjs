const { chromium } = require('playwright');
const assert = require('node:assert/strict');

async function run() {
  const browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  try {
    for (const viewport of [{ width: 1200, height: 900 }, { width: 390, height: 844 }]) {
      const page = await browser.newPage({ viewport, hasTouch: viewport.width < 700 });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto('http://127.0.0.1:4173');
      await page.waitForFunction(() => document.querySelector('#status').textContent.includes('Human · Male · Red ·'));
      await page.locator('#native-customization summary').click();
      const choice = page.locator('#native-options select[data-option-id="10"]');
      await choice.selectOption('21');
      await page.waitForFunction(() => document.querySelector('#status').textContent.includes('Human · Male · Animated · 1'));

      await page.locator('#mode-studio').click();
      await page.locator('#studio-controls').click();
      await page.addStyleTag({ content: '#status, #stage .view-tools { visibility:hidden !important; }' });
      const pose = page.locator('#time');
      const effect = page.locator('#effect-time');
      const scrub = value => effect.evaluate((slider, time) => {
        slider.value = time;
        slider.dispatchEvent(new Event('input', { bubbles: true }));
      }, value);
      const capture = async () => {
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        return page.locator('#stage canvas').screenshot({ animations: 'disabled' });
      };

      assert.equal(await effect.getAttribute('max'), '2');
      await scrub('0');
      const first = await capture();
      await scrub('1.5');
      const second = await capture();
      assert.ok(!first.equals(second), 'Scrubbing should visibly change the emissive texture');
      assert.equal(await pose.inputValue(), '0');
      await scrub('0');
      assert.ok(first.equals(await capture()), 'Returning to frame zero should restore its pixels');

      await scrub('2');
      await page.getByRole('button', { name: 'Play effects' }).click();
      await page.waitForFunction(() => Number(document.querySelector('#effect-time').value) < 1);
      assert.equal(await pose.inputValue(), '0');
      await page.locator('#play').click();
      await page.waitForFunction(() => Number(document.querySelector('#time').value) > 0);
      await page.locator('#freeze-motion').click();
      const frozen = [await pose.inputValue(), await effect.inputValue()];
      const frozenPixels = await capture();
      assert.ok(frozenPixels.equals(await capture()), 'Freeze should keep the rendered frame fixed');
      assert.deepEqual([await pose.inputValue(), await effect.inputValue()], frozen);
      assert.equal(await page.locator('#play').textContent(), 'Play');
      assert.equal(await page.locator('#effect-play').textContent(), 'Play effects');

      await page.locator('#mode-appearance').click();
      await choice.selectOption('20');
      await page.waitForFunction(() => document.querySelector('#status').textContent.includes('Human · Male · Red ·'));
      assert.ok(await effect.isDisabled(), 'A static model should clear the previous effects');
      assert.equal(await effect.inputValue(), '0');
      assert.deepEqual(errors, []);
      await page.close();
      console.log(JSON.stringify({ viewport, textureFrames: true, independentPlayback: true, frozenFrame: true, staticSwap: true }));
    }
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
