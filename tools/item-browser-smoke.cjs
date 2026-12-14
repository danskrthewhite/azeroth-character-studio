const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE_PATH,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
 for(const viewport of [{width:1200,height:900},{width:390,height:844}]){
 const page=await browser.newPage({viewport,hasTouch:viewport.width<700});
 let models=0;page.on('request',req=>{if(req.url().endsWith('.glb'))models++;});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:4173');
 await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Human · Male · Red ·'));
 await page.locator('#race').selectOption('forever:skyborne');
 await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Fixture Skyborne · Male · Red ·'));
 await page.locator('#mode-editor').click();
 await page.locator('#gear-weapons .gear-slot').filter({hasText:'Ranged'}).click();
 await page.waitForFunction(()=>document.querySelector('#item-browser-status').textContent.includes('of 1 items'));
 assert.equal(await page.locator('.item-result').count(),1);
 assert.equal(await page.locator('.item-result strong').textContent(),'Fixture bow');
 await page.locator('#item-view').selectOption('list');
 assert.equal(await page.locator('#item-results').evaluate(e=>e.classList.contains('item-gallery')),false);
 await page.getByText('Equipment filters',{exact:true}).click();
 const acquisition=page.locator('select[data-filter=acquisition]');
 const variants=page.locator('.item-result select option');
 const variantLabels=()=>variants.allTextContents();
 assert.equal((await variantLabels()).length,3);
 const mapped=page.locator('#item-mapped');
 const mapping=page.locator('.mapping-status');
 assert.equal(await mapped.isChecked(),false);
 const baseline=models;
 assert.match(await mapping.textContent(),/^Not mapped/);
 await page.locator('.item-result select').selectOption('1');
 assert.match(await mapping.textContent(),/^Mapped · rendering not verified/);
 await mapped.check();
 assert.deepEqual(await variantLabels(),['Appearance 101 · modifier 1 · display 201']);
 await acquisition.selectOption('bazaar');
 assert.equal(await variants.count(),0);
 assert.match(await page.locator('#item-browser-status').textContent(),/^No mapped/);
 await acquisition.selectOption('trading-post');
 assert.deepEqual(await variantLabels(),['Appearance 101 · modifier 1 · display 201']);
 assert.equal(models,baseline,'Filtering must not fetch models');
 await mapped.uncheck();
 await acquisition.selectOption('bazaar');
 assert.deepEqual(await variantLabels(),['Appearance 100 · modifier 0 · display 200']);
 await acquisition.selectOption('unknown');
 assert.deepEqual(await variantLabels(),['Appearance 103 · modifier 2 · display 203']);
 await acquisition.selectOption('trading-post');
 assert.deepEqual(await variantLabels(),['Appearance 101 · modifier 1 · display 201']);
 await page.locator('#item-source').selectOption('forever');
 await page.waitForFunction(()=>document.querySelector('.item-result strong')?.textContent==='Forever bow');
 assert.equal(await acquisition.isVisible(),false);
 await page.locator('#item-source').selectOption('retail');
 await page.waitForFunction(()=>document.querySelector('.item-result select')?.options.length===3);
 assert.equal(await acquisition.inputValue(),'');
 await acquisition.selectOption('trading-post');
 assert.deepEqual(await variantLabels(),['Appearance 101 · modifier 1 · display 201']);
 await page.locator('.item-result button').click();
 await page.waitForFunction(()=>document.querySelector('#equipment-render-status').textContent.includes('1 / 1 equipment assets ready'));
 await page.addStyleTag({content:'#status, #stage .view-tools, #gear-left, #gear-right, #gear-weapons { visibility:hidden !important; }'});
 const canvas=page.locator('#stage canvas');
 const capture=async()=>{await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));return canvas.screenshot({animations:'disabled'});};
 const sheathed=await capture();
 await page.locator('.weapon-toggle[data-slot="ranged"]').evaluate(e=>e.click());
 const drawn=await capture();assert.ok(!sheathed.equals(drawn),'drawn weapon pixels must move');
 await page.locator('.gear-eye[data-slot="ranged"]').evaluate(e=>e.click());
 const hidden=await capture();assert.ok(!drawn.equals(hidden),'hiding weapon must change pixels');
 await page.locator('.gear-eye[data-slot="ranged"]').evaluate(e=>e.click());
 assert.ok(drawn.equals(await capture()),'show restores weapon pixels');
 await page.locator('.weapon-toggle[data-slot="ranged"]').evaluate(e=>e.click());
 assert.ok(sheathed.equals(await capture()),'sheathe restores placement');
 await page.addStyleTag({content:'#status, #stage .view-tools, #gear-left, #gear-right, #gear-weapons { visibility:visible !important; }'});
 await page.locator('#outfit-name').fill('Retail variant');
 await page.locator('#outfit-save').click();
 let saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('acs-outfits-v1')).entries[0].outfit.items.ranged);
 assert.deepEqual(saved,{source:'retail',itemId:42,appearanceId:101,displayId:201,modifierId:1});
 await page.locator('#gear-weapons .gear-slot').filter({hasText:'Ranged'}).click();
 await page.locator('#item-source').selectOption('forever');
 await page.waitForFunction(()=>document.querySelector('.item-result strong')?.textContent==='Forever bow');
 await page.locator('.item-result button').click();
 await page.locator('#outfit-name').fill('Forever variant');await page.locator('#outfit-save').click();
 saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('acs-outfits-v1')).entries.find(e=>e.name==='Forever variant').outfit.items.ranged);
 assert.deepEqual(saved,{source:'forever',itemId:42,appearanceId:300,displayId:400,modifierId:0});
 await page.locator('#outfit-library').selectOption('Retail variant');await page.locator('#outfit-load').click();
 await page.locator('#outfit-name').fill('Restored retail');await page.locator('#outfit-save').click();
 saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('acs-outfits-v1')).entries.find(e=>e.name==='Restored retail').outfit.items.ranged);
 assert.deepEqual(saved,{source:'retail',itemId:42,appearanceId:101,displayId:201,modifierId:1});
 await page.waitForFunction(()=>document.querySelector('#equipment-render-status').textContent.includes('1 / 1 equipment assets ready'));
 // Publish two snapshots at the same endpoint, with stable source and GLB URLs.
 let revision='r1';
 const base='http://127.0.0.1:4173/assets/';
 await page.route(base+'runtime-equipment.json',async route=>{
  if (revision==='bad') {
   await route.fulfill({json:{version:1,revision,items:{version:1,sources:[]},equipment:{version:2}}});
   return;
  }
  await route.fulfill({response:await route.fetch({url:base+'equipment-'+revision+'.json'})});
 });
 await page.route(base+'runtime-retail.json',async route=>{
  const file=revision==='r1'?'fixture-retail.json':'fixture-retail-updated.json';
  await route.fulfill({response:await route.fetch({url:base+file})});
 });
 let weaponRequests=0;
 await page.route(base+'runtime-weapon.glb',async route=>{
  weaponRequests++;
  const file=revision==='r1'?'fixture-weapon.glb':'fixture-weapon-updated.glb';
  await route.fulfill({response:await route.fetch({url:base+file})});
 });
 await page.getByText('Equipment catalog',{exact:true}).click();
 await page.locator('#equipment-catalog-url').fill(base+'runtime-equipment.json');
 const refresh=async expected=>{
  await page.locator('#equipment-catalog-load').click();
  await page.waitForFunction(text=>document.querySelector('#equipment-catalog-status').textContent.includes(text),expected);
  await page.waitForFunction(()=>document.querySelector('#equipment-render-status').textContent.includes('1 / 1 equipment assets ready'));
 };
 const runtimeCapture=async()=>{
  const style=await page.addStyleTag({content:'#status, #stage .view-tools, #gear-left, #gear-right, #gear-weapons { visibility:hidden !important; }'});
  try {return await capture();} finally {await style.evaluate(el=>el.remove());}
 };
 await refresh('loaded · r1');
 const openBow=()=>page.locator('#gear-weapons .gear-slot').filter({hasText:'Ranged'}).click();
 const tradingPostVariants=async count=>{
  await openBow();
  await page.waitForFunction(()=>document.querySelector('select[data-filter=acquisition] option[value=trading-post]'));
  await acquisition.selectOption('trading-post');
  assert.equal((await variantLabels()).length,count);
  await page.locator('#item-close').click();
 };
 await tradingPostVariants(1);
 const firstAttachment=await runtimeCapture();
 await openBow();
 await mapped.check();
 assert.equal((await variantLabels()).length,1);
 revision='r2';
 await refresh('loaded · r2');
 await page.waitForFunction(()=>document.querySelector('.item-result select')?.options.length===2);
 await page.locator('#item-close').click();
 const updatedAttachment=await runtimeCapture();
 assert.equal(weaponRequests,2);
 assert.ok(!firstAttachment.equals(updatedAttachment),'refresh updates the equipped GLB at the same URL');
 await tradingPostVariants(2);
 revision='bad';
 await refresh('Could not load catalog');
 assert.equal(weaponRequests,2);
 assert.ok(updatedAttachment.equals(await runtimeCapture()),'a malformed refresh preserves the displayed outfit');
 await tradingPostVariants(2);
 await openBow();
 await acquisition.selectOption('trading-post');
 const changeBody=async (id,count)=>{
  await page.locator('#mode-appearance').click();
  await page.locator('#race').selectOption(id);
  await page.waitForFunction(count=>document.querySelector('.item-result select')?.options.length===count,count);
  await page.locator('#mode-editor').click();
  assert.equal(await mapped.isChecked(),true);
 };
 await changeBody('retail:human',1);
 await changeBody('forever:skyborne',2);
 await mapped.uncheck();
 await page.locator('.item-result select').selectOption({label:'Appearance 104 · modifier 3 · display 204'});
 await page.locator('.item-result button').click();
 await page.locator('#outfit-name').fill('Hosted variant');
 await page.locator('#outfit-save').click();
 saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('acs-outfits-v1')).entries.find(e=>e.name==='Hosted variant').outfit.items.ranged);
 assert.deepEqual(saved,{source:'retail',itemId:42,appearanceId:104,displayId:204,modifierId:3});
 await page.locator('#equipment-catalog-reset').click();
 assert.equal(await page.locator('#equipment-catalog-url').inputValue(),'');
 await openBow();
 await page.waitForFunction(()=>document.querySelector('#item-source option[value=forever]')&&
  document.querySelector('.item-result select')?.options.length===3);

 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({viewport,mappedFilter:true,bodyRefresh:true,runtimeEquipmentRefresh:true,malformedRefreshPreserved:true,acquisitionFilter:true,acquisitionSourceReset:true,sharedSkyborneAttachment:true,slotFilter:true,exactVariant:true,sourceCollisionSafe:true,renderedAttachment:true,drawSheathePixels:true,visibilityPixels:true,restored:true,errors}));
 await page.close();
 }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
