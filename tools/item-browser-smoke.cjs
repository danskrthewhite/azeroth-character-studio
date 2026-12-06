const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE_PATH,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
 for(const viewport of [{width:1200,height:900},{width:390,height:844}]){
 const page=await browser.newPage({viewport,hasTouch:viewport.width<700});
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
 await page.locator('.item-result select').selectOption('1');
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
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({viewport,sharedSkyborneAttachment:true,slotFilter:true,exactVariant:true,sourceCollisionSafe:true,renderedAttachment:true,drawSheathePixels:true,visibilityPixels:true,restored:true,errors}));
 await page.close();
 }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
