const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const { verifyOfflineAppearance } = require('./appearance-offline.cjs');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.ACS_CHROMIUM || undefined,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
 try{
  for (const viewport of [{width:1200,height:900},{width:390,height:844}]) {
  const page=await browser.newPage({viewport,acceptDownloads:true,hasTouch:viewport.width<700});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:4173');
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Human · Male · Red ·'));
  await page.locator('#native-customization summary').click();
  const choice=page.locator('#native-options select[data-option-id="10"]');
  const canvas=page.locator('#stage canvas');
  // Playwright captures composited page pixels, including overlapping status text.
  // Hide only the overlay visually; its text remains available for state assertions.
  await page.addStyleTag({content:'#status, #stage .view-tools { visibility:hidden !important; }'});
  const capture=()=>canvas.screenshot({animations:'disabled'});
  const settle=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  await settle();
  const red=await capture();
  await choice.selectOption('21');
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Human · Male · Blue ·'));
  await settle();
  const blue=await capture();
  assert.ok(!red.equals(blue),'Expected visible appearance change');
  await choice.selectOption('22');
  await page.waitForFunction(()=>document.querySelector('#native-status').textContent.includes('not been exported'));
  await settle();
  assert.ok(blue.equals(await capture()),'Unavailable choice must not replace the rendered model');
  await page.locator('#native-reset').click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Human · Male · Red ·'));
  await settle();
  assert.ok(red.equals(await capture()),'Reset must restore exact default appearance');
  const catalogUrl = 'http://127.0.0.1:4173/assets/fixture-character-catalog/manifest.json';
  let includeNewVariant = false;
  await page.route(catalogUrl, async route => {
    const response = await route.fetch();
    const manifest = await response.json();
    if (!includeNewVariant) manifest.races[0].bodies[0].appearances.pop();
    await route.fulfill({ response, json:manifest });
  });
  await page.getByText('Character catalog', { exact:true }).click();
  await page.locator('#character-catalog-url').fill(catalogUrl);
  await page.locator('#character-catalog-load').click();
  await page.waitForFunction(() => document.querySelector('#character-catalog-status').textContent === 'Character catalog loaded.');
  assert.equal(await page.locator('#race option[value="npc:fixture-dryad"]').count(), 0);
  await choice.selectOption('21');
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('Human · Male · Blue ·'));
  await page.locator('#mode-npc').click();
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('Fixture dryads · Dryad · Red'));
  assert.equal(await page.locator('#appearance-settings').isVisible(), false);
  assert.equal(await page.locator('#equipment-settings').isVisible(), false);
  assert.equal(await page.locator('#native-customization').isVisible(), false);
  assert.equal(await page.locator('#npc-model optgroup option').count(), 1);
  assert.equal(await page.locator('#npc-next').isDisabled(), true);
  await page.locator('#mode-appearance').click();
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('Human · Male · Blue ·'));

  includeNewVariant = true;
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#character-catalog-status').textContent === 'Character catalog loaded.');
  assert.equal(await page.locator('#appearance-settings').isVisible(), true);
  await page.locator('#mode-npc').click();
  assert.equal(await page.locator('#npc-model optgroup option').count(), 2);
  await page.locator('#npc-search').fill('dryads blue');
  assert.equal(await page.locator('#npc-model optgroup option').count(), 1);
  await page.locator('#npc-next').click();
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('Fixture dryads · Dryad · Blue'));
  await page.locator('#npc-search').fill('');
  await page.locator('#npc-previous').click();
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('Fixture dryads · Dryad · Red'));
  await page.locator('#npc-model').selectOption({ label:'Dryad · Blue' });
  await page.waitForFunction(() => document.querySelector('#clip').selectedOptions[0]?.textContent === 'Slide');
  await page.locator('#play').click();
  await page.waitForFunction(() => Number(document.querySelector('#time').value) > 0);
  await page.locator('#freeze-motion').click();
  await page.locator('#studio-controls').click();
  assert.equal(await page.locator('aside').isVisible(), false);
  const exported = page.waitForEvent('download');
  await page.locator('#studio-shot').click();
  const download = await exported;
  assert.match(download.suggestedFilename(), /fixture.dryads.*\.png$/i);
  const png = await fs.readFile(await download.path());
  assert.equal(png.readUInt32BE(16), 1920);
  assert.equal(png.readUInt32BE(20), 1080);
  await page.locator('#mode-appearance').click();
  assert.equal(await page.locator('#race option[value="retail:human"]').count(), 1);

  await page.getByText('Character catalog', { exact:true }).click();
  await page.locator('#character-catalog-reset').click();
  await page.locator('#mode-npc').click();
  assert.equal(await page.locator('#npc-model optgroup option').count(), 0);
  assert.equal(await page.locator('#studio-shot').isDisabled(), true);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({viewport,appearanceChanged:true,unavailableRetained:true,defaultRestored:true,contentPackUpdatedWithoutRebuild:true,npcBrowsingAndCapture:true,errors}));
  await page.close();
  const manifest = JSON.parse(await fs.readFile('public/assets/manifest.json','utf8'));
  const [race] = manifest.races;
  console.log(JSON.stringify({offline:await verifyOfflineAppearance(race,race.bodies[0],viewport,{verifyStorageLoss:true})}));
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
