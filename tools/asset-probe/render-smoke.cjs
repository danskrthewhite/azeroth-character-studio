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
          if (body.customization?.targets?.length) {
            const {targets,sourceBuild,unavailable} = body.customization;
            item.nativeCustomization = {sourceBuild,race:body.customization.race,body:body.customization.body,
              targets,unavailable,orders:[]};
            await page.locator('#native-customization summary').click();
            const capturePose = async () => {
              await page.locator('#clip').selectOption({label:clips[0].name});
              await seek(0);
              return canvas.screenshot();
            };
            const waitForAppearance = async id => {
              const appearance = body.appearances.find(a => a.id === id);
              if (!appearance) throw new Error('Native combination unavailable: ' + id);
              const name = race.name + ' · ' + body.name + ' · ' + appearance.name;
              await page.waitForFunction(label => document.querySelector('#status').textContent.startsWith(label + ' · ') ||
                document.querySelector('#status').textContent.startsWith('Model load failed:'), name, {timeout:180000});
              if (!(await page.locator('#status').textContent()).startsWith(name + ' · ') ||
                  await page.locator('#appearance').inputValue() !== id) {
                throw new Error('Native appearance failed to load: ' + id);
              }
              for (const {optionID,choiceID} of appearance.customization) {
                const choice = page.locator('#native-options select[data-option-id="' + optionID + '"]');
                if (await choice.inputValue() !== String(choiceID)) throw new Error('Unexpected native option ' + optionID);
              }
            };
            const choose = ({optionID,alternate}) =>
              page.locator('#native-options select[data-option-id="' + optionID + '"]').selectOption(String(alternate));

            await waitForAppearance('default');
            const defaultImage = await capturePose();
            let combinedImage;
            const orders = targets.length === 2 ? [[0,1],[1,0]] : [[0]];
            for (const order of orders) {
              await choose(targets[order[0]]);
              await waitForAppearance('variant-' + (order[0] + 1));
              const singleImage = await capturePose();
              if (defaultImage.equals(singleImage)) throw new Error('Native option did not visibly change the default');
              if (order.length === 2) {
                await choose(targets[order[1]]);
                await waitForAppearance('combined');
                const image = await capturePose();
                if (image.equals(singleImage) || image.equals(defaultImage)) throw new Error('Combined appearance did not visibly change');
                if (combinedImage && !image.equals(combinedImage)) throw new Error('Combined pixels differ between selection orders');
                combinedImage = image;
              }
              await page.locator('#native-reset').click();
              await waitForAppearance('default');
              if (!defaultImage.equals(await capturePose())) throw new Error('Native default appearance did not restore exactly');
              item.nativeCustomization.orders.push(order.map(index => targets[index].optionID));
            }
            item.nativeDefaultRestored = true;
            if (combinedImage) item.nativeCombinedOrderIndependent = true;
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
