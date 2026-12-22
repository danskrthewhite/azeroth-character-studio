const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const { torsoBody, verifyOfflineAppearance, verifyHostedSavedLook } = require('./appearance-offline.cjs');
// Original geometry only; use the shipping editor and its public controls.
async function verifyCumulativeCatalog(browser) {
 const page = await browser.newPage({viewport:{width:1200,height:900}});
 const errors = [], requests = [];
 page.on('pageerror', error => errors.push(error.message));
 page.on('request', request => {
  if (/\.glb$/.test(new URL(request.url()).pathname)) requests.push(request.url());
 });
 const preview = process.env.ACS_MULTI_PREVIEW_URL || 'http://127.0.0.1:4173/';
 const base = new URL('assets/fixture-cumulative-catalog/',preview).href;
 const manifest = JSON.parse(await fs.readFile('public/assets/fixture-cumulative-catalog/manifest.json','utf8'));
 const initial = JSON.parse(await fs.readFile('public/assets/fixture-cumulative-catalog/initial.json','utf8'));
 assert.equal(initial.races.length,2);
 assert.equal(manifest.races.length,4);
 assert.deepEqual(manifest.races.slice(0,2),initial.races);
 assert.equal(new Set(manifest.races.flatMap(r=>r.bodies.flatMap(b=>b.appearances.map(a=>a.sha256)))).size,16);
 let revision = 'initial', catalogRequests = 0;
 await page.route(base+'manifest.json', async route => {
  catalogRequests++;
  if (revision === 'failed') return route.fulfill({status:503,body:'Synthetic unavailable'});
  const response = await route.fetch();
  await route.fulfill({response,json:revision==='initial'?initial:manifest});
 });
 const $ = id => page.locator('#'+id);
 const click = id => $(id).evaluate(button=>button.click());
 const settle = () => page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const capture = async () => { await settle(); return page.locator('#stage canvas').screenshot({animations:'disabled'}); };
 const waitModel = (race,body,appearance) => page.waitForFunction(label=>
  document.querySelector('#status').textContent === label,
  [race.name,body.name,appearance.name,'1 animations'].join(' · '));
 const refresh = async expected => {
  await click('character-catalog-load');
  await page.waitForFunction(expected=>document.querySelector('#character-catalog-status').textContent===expected,expected);
 };
 const assertFamilies = async count => {
  assert.deepEqual(await page.locator('#race option[value^="fixture:"]').evaluateAll(options=>options.map(o=>o.value)),
   manifest.races.slice(0,count).map(r=>r.id));
 };
 const save = async name => {
  await $('name').fill(name);
  await click('character-save');
  assert.equal(await $('character-status').textContent(),'Character saved locally.');
  return page.evaluate(name=>JSON.parse(localStorage.getItem('acs-character-presets-v1')).presets.find(p=>p.name===name),name);
 };
 const restore = async (look,label) => {
  await $('character-library').selectOption(look.preset.id);
  const start = performance.now();
  await click('character-load');
  await page.waitForFunction(()=>document.querySelector('#character-status').textContent==='Character restored.');
  const {race,body,preset,frame} = look;
  await waitModel(race,body,body.appearances[1]);
  await settle();
  const elapsedMs = performance.now()-start;
  assert.equal(await $('race').inputValue(),race.id);
  assert.equal(await $('body').inputValue(),body.id);
  assert.equal(await $('appearance').inputValue(),'alternate');
  assert.equal(await page.locator('#native-options select').inputValue(),'21');
  assert.equal(await $('play').textContent(),'Play');
  assert.equal(await $('clip').locator('option:checked').textContent(),preset.pose.clip);
  assert.equal(Number(await $('time').inputValue()),preset.pose.time);
  assert.ok(frame.equals(await capture()),'Restored composition/pose pixels differ: '+label);
  // Read the actual live composition through the normal Save action, not by
  // substituting the expected camera before capturing the frame.
  const actual = await save('Verification '+label);
  for (const key of ['source','raceId','bodyId','appearanceId','customization','pose'])
   assert.deepEqual(actual[key],preset[key],key);
  const distance = (a,b)=>Math.hypot(...a.map((n,i)=>n-b[i]));
  const cameraError = {position:distance(actual.camera.position,preset.camera.position),
   target:distance(actual.camera.target,preset.camera.target),fit:Math.abs(actual.camera.fit-preset.camera.fit)};
  assert.ok(Math.max(...Object.values(cameraError))<1e-6,JSON.stringify(cameraError));
  return {family:race.id,body:body.id,elapsedMs:Math.round(elapsedMs),cameraError};
 };
 const looks = [];
 const evidence = [];
 try {
  await page.goto(preview);
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Human · Male · Red ·'));
  await page.addStyleTag({content:'#status, #stage .view-tools { visibility:hidden !important; }'});
  await page.getByText('Character catalog',{exact:true}).click();
  await $('character-catalog-url').fill(base+'manifest.json');
  await refresh('Character catalog loaded.');
  await assertFamilies(2);
  async function exercise(race) {
   await $('race').selectOption(race.id);
   for (const body of race.bodies) {
    await $('body').selectOption(body.id);
    await waitModel(race,body,body.appearances[0]);
    await click('view-reset');
    const original = await capture();
    const choice = page.locator('#native-options select[data-option-id="10"]');
    await $('native-customization').evaluate(el=>el.open=true);
    await choice.selectOption('21');
    await waitModel(race,body,body.appearances[1]);
    assert.ok(!original.equals(await capture()),race.id+':'+body.id+' alternate pixels');
    await click('native-reset');
    await waitModel(race,body,body.appearances[0]);
    assert.equal(await choice.inputValue(),'20');
    assert.ok(original.equals(await capture()),race.id+':'+body.id+' reset pixels');
    await choice.selectOption('21');
    await waitModel(race,body,body.appearances[1]);
    await click('play');
    await page.waitForFunction(()=>Number(document.querySelector('#time').value)>0);
    await click('freeze-motion');
    const pose = .2+looks.length*.15;
    await $('time').evaluate((input,value)=>{input.value=String(value);input.dispatchEvent(new Event('input'));},pose);
    await click('zoom-in');
    if (body.id==='b') { await click('zoom-in'); await click('move-right'); }
    else { await click('move-left'); }
    const frame = await capture();
    const preset = await save(race.name+' '+body.name);
    assert.equal(preset.source,'fixture');
    assert.equal(preset.raceId,race.id);
    assert.equal(preset.bodyId,body.id);
    assert.equal(preset.appearanceId,'alternate');
    assert.deepEqual(preset.customization,[{optionID:10,choiceID:21}]);
    assert.equal(preset.pose.clip,'Walk');
    assert.ok(Math.abs(preset.pose.time-pose)<.001);
    looks.push({race,body,preset,frame});
   }
  }
  for (const race of manifest.races.slice(0,2)) await exercise(race);
  revision='full';
  await refresh('Character catalog loaded.');
  await assertFamilies(4);
  for (const [i,look] of looks.entries()) await restore(look,'after refresh '+i);
  for (const race of manifest.races.slice(2)) await exercise(race);
  revision='failed';
  await refresh('Using the last saved copy of this catalog.');
  await assertFamilies(4);
  await restore(looks[7],'after failed refresh');
  assert.equal(catalogRequests,3);
  // All models were actually loaded above; count network requests across
  // alternating body restores and cross-family return on the same page.
  const before = requests.length;
  for (let f=0;f<4;f++) {
   for (let i=0;i<4;i++) evidence.push(await restore(looks[f*2+i%2],f+' cycle '+i));
  }
  evidence.push(await restore(looks[0],'cross-family return'));
  assert.equal(requests.length-before,0,'Warm GLB network requests');
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({synthetic:true,families:4,bodies:8,distinctModels:16,exactResets:8,
   refreshRequests:catalogRequests,failedRefreshRetained:true,oldSavesRestored:4,
   warmModelRequests:requests.length-before,restores:evidence,errors}));
 } finally { await page.close(); }
}
(async()=>{
 if (process.env.ACS_LOOK_FIXTURE === '1') {
  const {races:[race]}=JSON.parse(await fs.readFile('public/assets/manifest.json','utf8'));
  const fixture=JSON.parse(await fs.readFile('public/assets/fixture-hosted-look.json','utf8'));
  console.log(JSON.stringify({hostedSavedLook:await verifyHostedSavedLook(race,race.bodies[0],{...fixture,exerciseRepair:true})}));
  console.log(JSON.stringify({skinnedSavedLook:await verifyHostedSavedLook(race,torsoBody(race.bodies[0]),{
   ...fixture,exerciseRepair:true,garment:true,
  })}));
  console.log(JSON.stringify({coveredSavedLook:await verifyHostedSavedLook(race,torsoBody(race.bodies[0],'covered'),{
   ...fixture,exerciseRepair:true,garment:true,coverage:true,transparent:true,multiBody:true,
  })}));
  return;
 }
 const browser=await chromium.launch({headless:true,downloadsPath:os.tmpdir(),executablePath:process.env.ACS_CHROMIUM || undefined,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
 try{
  if (process.env.ACS_MULTI_FIXTURE === '1') { await verifyCumulativeCatalog(browser); return; }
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
  const box = await canvas.boundingBox();
  await page.locator('#focus-detail').evaluate(button=>button.click());
  const point = [box.x+box.width/2,box.y+box.height/2];
  if (viewport.width<700) await page.touchscreen.tap(...point);
  else await page.mouse.click(...point);
  await page.waitForFunction(()=>document.querySelector('#focus-detail').getAttribute('aria-pressed')==='false');
  await page.locator('#zoom-in').evaluate(button=>{for(let i=0;i<5;i++) button.click();});
  await page.locator('#move-right').evaluate(button=>button.click());
  await settle();
  const closeRed = await capture();
  assert.ok(!red.equals(closeRed),'Close-up must change the full-character frame');
  await choice.selectOption('21');
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Human · Male · Blue ·'));
  await settle();
  assert.ok(!closeRed.equals(await capture()),'Close-up must show the changed appearance');
  await page.locator('#native-reset').click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Human · Male · Red ·'));
  await settle();
  assert.ok(closeRed.equals(await capture()),'Reapplying the original appearance must preserve the close-up pixels');
  await page.locator('#view-reset').evaluate(button=>button.click());
  await settle();
  assert.ok(red.equals(await capture()),'View reset must restore exact full-body pixels');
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
  console.log(JSON.stringify({viewport,appearanceChanged:true,detailFramingPreserved:true,fullBodyReset:true,unavailableRetained:true,defaultRestored:true,contentPackUpdatedWithoutRebuild:true,npcBrowsingAndCapture:true,errors}));
  await page.close();
  const manifest = JSON.parse(await fs.readFile('public/assets/manifest.json','utf8'));
  const [race] = manifest.races;
  console.log(JSON.stringify({offline:await verifyOfflineAppearance(race,race.bodies[0],viewport,{verifyStorageLoss:true,verifyPhotos:true})}));
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
