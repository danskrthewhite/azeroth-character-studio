const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
 try{
  const page=await browser.newPage({viewport:{width:1200,height:900}});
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
  await page.locator('#race option[value="npc:fixture-dryad"]').waitFor({ state:'attached' });
  await page.locator('#race').selectOption('npc:fixture-dryad');
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('Fixture dryads · Dryad · Red'));
  assert.equal(await page.locator('#body-label').textContent(), 'Model');
  assert.equal(await page.locator('#native-customization').isVisible(), false);
  assert.equal(await page.locator('#appearance option').count(), 1);

  includeNewVariant = true;
  await page.reload();
  await page.locator('#race option[value="npc:fixture-dryad"]').waitFor({ state:'attached' });
  await page.locator('#race').selectOption('npc:fixture-dryad');
  assert.equal(await page.locator('#appearance option').count(), 2);
  await page.locator('#appearance').selectOption('blue');
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('Fixture dryads · Dryad · Blue'));
  assert.equal(await page.locator('#race option[value="retail:human"]').count(), 1);

  await page.getByText('Character catalog', { exact:true }).click();
  await page.locator('#character-catalog-reset').click();
  assert.equal(await page.locator('#race option[value="npc:fixture-dryad"]').count(), 0);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({appearanceChanged:true,unavailableRetained:true,defaultRestored:true,contentPackUpdatedWithoutRebuild:true,errors}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
