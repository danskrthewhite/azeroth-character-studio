const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
async function checkSupersededRestore(page, savedId, competingRestore) {
  const selector = page.locator('#character-library');
  const red = '**/fixture-red.glb';
  await page.evaluate(() => caches.delete('acs-models-v2'));
  let received, release;
  const intercepted = new Promise(resolve => { received = resolve; });
  const held = new Promise(resolve => { release = resolve; });
  await page.route(red, async route => {
    received();
    await held;
    if (competingRestore) await route.fulfill({status:503, body:'unavailable'});
    else await route.continue();
  });
  await selector.selectOption('red');
  const finished = page.evaluate(() => document.getElementById('character-load').onclick());
  try {
    await Promise.race([intercepted, finished.then(() => { throw new Error('Expected a pending Red GLB'); })]);
    await selector.selectOption(competingRestore ? savedId : '');
    if (competingRestore) {
      await page.locator('#character-load').click();
      await page.waitForFunction(()=>document.querySelector('#character-status').textContent === 'Character restored.');
    }
  } finally {
    release();
    await finished;
    await page.unrouteAll({behavior:'wait'});
  }
  assert.match(await page.locator('#status').textContent(), /Male · Blue ·/);
  assert.equal(await page.locator('#character-status').textContent(), competingRestore ? 'Character restored.' : '');
  assert.equal(await page.locator('#name').inputValue(), 'Blue ranger');
  assert.equal(await page.locator('#native-options select').inputValue(), '21');
  assert.equal(await page.locator('.gear-eye[data-slot="ranged"]').getAttribute('aria-pressed'), 'true');
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE_PATH,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
  for(const viewport of [{width:1200,height:900},{width:390,height:844}]){
   const page=await browser.newPage({viewport,acceptDownloads:true,hasTouch:viewport.width<700});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto('http://127.0.0.1:4173');
   await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Human · Male · Red ·'));
   assert.equal(await page.locator('#appearance-settings').isVisible(),true);
   assert.equal(await page.locator('#equipment-settings').isVisible(),false);
   await page.locator('#native-customization summary').click();
   await page.getByRole('button',{name:'Next Color',exact:true}).click();
   await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Human · Male · Blue ·'));
   await page.locator('#mode-editor').click();
   assert.equal(await page.locator('#appearance-settings').isVisible(),false);
   assert.equal(await page.locator('.gear-eye:visible').count(),14);
   await page.locator('#gear-weapons .gear-slot').filter({hasText:'Ranged'}).click();
   const rangedItem = page.locator('#outfit-slots label').filter({hasText:'Ranged'}).locator('input');
   const hasItems = await page.locator('#item-browser').isVisible();
   if (process.env.ACS_ITEM_FIXTURE !== undefined) {
     assert.equal(hasItems, process.env.ACS_ITEM_FIXTURE === '1', 'expected equipment fixture mode');
   }
   if (hasItems) {
     await page.locator('.item-result select').selectOption('1');
     await page.locator('.item-result button').click();
     await page.locator('#outfit-slots').evaluate(el => { el.closest('details').open = true; });
   } else {
     await rangedItem.fill('12345');
   }
   const eye=page.locator('.gear-eye[data-slot="ranged"]');
   await eye.click();
   assert.equal(await eye.getAttribute('aria-pressed'),'true');
   const mainPosition=page.locator('.weapon-toggle[data-slot="mainHand"]');
   const rangedPosition=page.locator('.weapon-toggle[data-slot="ranged"]');
   await mainPosition.click();
   assert.equal(await mainPosition.textContent(),'Drawn');
   assert.equal(await rangedPosition.textContent(),'Sheathed');
   await page.locator('select[data-weapon-slot="ranged"]').selectOption('back');
   assert.equal(await rangedPosition.textContent(),'back');
   assert.equal(await eye.getAttribute('aria-pressed'),'true');
   await page.locator('#outfit-name').fill('Test outfit');
   await page.locator('#outfit-save').click();
   await page.locator('#gear-show-all').click();
   assert.equal(await eye.getAttribute('aria-pressed'),'false');
   await page.locator('#sheathe-all').click();
   assert.equal(await mainPosition.textContent(),'Sheathed');
   await page.locator('#outfit-load').click();
   assert.equal(await mainPosition.textContent(),'Drawn');
   assert.equal(await rangedPosition.textContent(),'back');
   assert.equal(await eye.getAttribute('aria-pressed'),'true');
   assert.equal(await rangedItem.inputValue(), hasItems ? '42' : '12345');
   await page.locator('#mode-appearance').click();
   await page.locator('#name').fill('Blue ranger');
   await page.locator('#character-save').click();
   assert.equal(await page.locator('#character-status').textContent(), 'Character saved locally.');
   const saved = await page.evaluate(() => {
     const key = 'acs-character-presets-v1';
     const library = JSON.parse(localStorage.getItem(key));
     const entry = library.presets[0];
     library.presets.push({...entry, id:'missing', name:'Missing appearance', appearanceId:'missing'});
     library.presets.push({...entry, id:'red', name:'Red ranger', appearanceId:'default',
       customization:[{optionID:10, choiceID:20}], outfit:{...entry.outfit, hiddenSlots:[]}});
     localStorage.setItem(key, JSON.stringify(library));
     return entry;
   });
   assert.deepEqual(saved.customization, [{optionID:10, choiceID:21}]);
   if (hasItems) assert.deepEqual(saved.outfit.items.ranged,
     {source:'retail', itemId:42, appearanceId:101, displayId:201, modifierId:1});
   await page.locator('#appearance').selectOption('default');
   await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Male · Red ·'));
   await page.locator('#mode-editor').click();
   await page.locator('#outfit-new').click();
   await page.reload();
   await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Male · Red ·'));
   await page.locator('#character-library').selectOption('missing');
   await page.locator('#character-load').click();
   assert.match(await page.locator('#character-status').textContent(), /unavailable/i);
   assert.equal(await page.locator('#appearance').inputValue(), 'default');
   assert.equal(await eye.getAttribute('aria-pressed'), 'false');
   assert.equal(await rangedItem.inputValue(), '');
   await page.locator('#character-library').selectOption(saved.id);
   await page.locator('#character-load').click();
   await page.waitForFunction(()=>document.querySelector('#character-status').textContent === 'Character restored.');
   assert.match(await page.locator('#status').textContent(), /Male · Blue ·/);
   assert.equal(await page.locator('#name').inputValue(), 'Blue ranger');
   assert.equal(await page.locator('#native-options select').inputValue(), '21');
   assert.equal(await rangedItem.inputValue(), hasItems ? '42' : '12345');
   assert.equal(await eye.getAttribute('aria-pressed'), 'true');
   assert.equal(await mainPosition.textContent(), 'Drawn');
   assert.equal(await rangedPosition.textContent(), 'back');
   await checkSupersededRestore(page, saved.id, false);
   await checkSupersededRestore(page, saved.id, true);
   await page.locator('#mode-studio').click();
   assert.equal(await page.locator('.gear-eye:visible').count(),0);
   assert.equal(await page.locator('aside').isVisible(),false);
   await page.locator('#studio-controls').click();
   await page.locator('#capture-aspect').selectOption('3:4');
   await page.locator('#res').selectOption('1920');
   await page.locator('#thirds').check();
   await page.waitForFunction(()=>{const r=document.querySelector('#stage canvas').getBoundingClientRect();return Math.abs(r.width/r.height-.75)<.002});
   assert.equal(await page.locator('#composition-grid').isVisible(),true);
   await page.locator('#studio-controls').click();
   const downloadPromise=page.waitForEvent('download');
   await page.locator('#studio-shot').click();
   const download=await downloadPromise;
   const png=await fs.readFile(await download.path());
   assert.equal(png.readUInt32BE(16),1440);
   assert.equal(png.readUInt32BE(20),1920);
   await page.locator('#mode-editor').click();
   assert.equal(await eye.getAttribute('aria-pressed'),'true');
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({viewport,characterRestored:true,missingAppearanceRejected:true,hasItems,rangedVisibilityRestored:true,independentWeaponPositions:true,workspacePreserved:true,photo:[1440,1920],errors}));
   await page.close();
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
