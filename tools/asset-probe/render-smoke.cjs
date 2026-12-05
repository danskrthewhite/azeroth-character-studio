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
          await page.addStyleTag({content:'#status, #stage .view-tools { visibility:hidden !important; }'});
          // Select a moving clip explicitly; the first exported sequence may be static.
          const clips = await page.locator('#clip option').evaluateAll(options =>
            options.map(o => ({ value: o.value, name: o.textContent })));
          const moving = clips.filter(c => /walk|run|dance|attack|swim|jump/i.test(c.name));
          const candidates = [...moving.slice(0, 6), ...clips.slice(0, 6)]
            .filter((c, i, all) => all.findIndex(x => x.value === c.value) === i);
          item.motionAttempts = [];
          item.renderChanged = false;
          const settle = () => page.evaluate(() => new Promise(resolve =>
            requestAnimationFrame(() => requestAnimationFrame(resolve))));
          const seek = async fraction => {
            await page.locator('#time').evaluate((input, f) => {
              input.value = String(Number(input.max) * f);
              input.dispatchEvent(new Event('input', { bubbles: true }));
            }, fraction);
            await settle();
          };
          if (body.customization && body.appearances.length > 1) {
            // Compare the same camera and animation pose, excluding UI overlays.
            await page.locator('#native-customization summary').click();
            await page.locator('#clip').selectOption(clips[0].value);
            await seek(0);
            const defaultImage = await canvas.screenshot();
            const variant = body.appearances.find(a => a.id === 'variant');
            const change = body.customization.variant;
            if (!variant || !change) throw new Error('Missing native variant test metadata');
            const choice = page.locator('#native-options select[data-option-id="' + change.optionID + '"]');
            // Native dependencies may require multiple selections; set their actual exported choices.
            for (const selected of variant.customization) {
              const input = page.locator('#native-options select[data-option-id="' + selected.optionID + '"]');
              if (await input.inputValue() !== String(selected.choiceID)) await input.selectOption(String(selected.choiceID));
            }
            const variantName = race.name + ' · ' + body.name + ' · ' + variant.name;
            await page.waitForFunction(name => document.querySelector('#status').textContent.startsWith(name + ' · ') ||
              document.querySelector('#status').textContent.startsWith('Model load failed:'), variantName, {timeout:180000});
            if (!(await page.locator('#status').textContent()).startsWith(variantName + ' · ')) throw new Error('Native variant failed to load');
            if (await choice.inputValue() !== String(change.choiceID)) throw new Error('Native choice was not retained');
            await page.locator('#clip').selectOption(clips[0].value);
            await seek(0);
            item.nativeVariantChanged = !defaultImage.equals(await canvas.screenshot());
            if (!item.nativeVariantChanged) throw new Error('Native customization did not visibly change rendered model');
            await page.locator('#native-reset').click();
            await page.waitForFunction(name => document.querySelector('#status').textContent.startsWith(name + ' · '), expected, {timeout:180000});
            await page.locator('#clip').selectOption(clips[0].value);
            await seek(0);
            item.nativeDefaultRestored = defaultImage.equals(await canvas.screenshot());
            if (!item.nativeDefaultRestored) throw new Error('Native default appearance did not restore exactly');
          }
          for (const clip of candidates) {
            await page.locator('#clip').selectOption(clip.value);
            await settle();
            const duration = Number(await page.locator('#time').getAttribute('max'));
            if (!Number.isFinite(duration) || duration <= 0.05) continue;
            const attempt = { clip: clip.name, duration, changed: false };
            item.motionAttempts.push(attempt);
            await seek(0);
            const before = await canvas.screenshot();
            for (const fraction of [0.2, 0.45, 0.7, 0.9]) {
              await seek(fraction);
              if (!before.equals(await canvas.screenshot())) {
                attempt.changed = true;
                attempt.motionFraction = fraction;
                break;
              }
            }
            if (attempt.changed) {
              item.renderChanged = true;
              item.motionClip = clip.name;
              break;
            }
          }
          if (!item.renderChanged) throw new Error('No visible pose change across sampled native animation clips');
          // Independently verify that real-time playback advances and that pausing
          // holds both the timeline and the rendered pose, not just the input value.
          await seek(0);
          await page.locator('#play').click();
          await page.waitForFunction(() => Number(document.querySelector('#time').value) > 0, {}, {timeout: 10000});
          await page.locator('#play').click();
          await settle();
          item.pausedTime = Number(await page.locator('#time').inputValue());
          const frozen = await canvas.screenshot();
          await page.waitForTimeout(500);
          await settle();
          item.freezeVerified = Number(await page.locator('#time').inputValue()) === item.pausedTime &&
            frozen.equals(await canvas.screenshot());
          if (!item.freezeVerified) throw new Error('Animation timeline or visible pose did not freeze');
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
