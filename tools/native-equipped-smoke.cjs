const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
(async()=>{
 const browser=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const manifest=JSON.parse(fs.readFileSync('public/assets/manifest.json'));
 const expected=JSON.parse(fs.readFileSync('public/assets/equipment-assets.json')).entries[0];
 const race=manifest.races[0],body=race.bodies[0];
 const report=[];
 try{
 for(const viewport of [{width:1200,height:900},{width:390,height:844}]){
 const page=await browser.newPage({viewport,hasTouch:viewport.width<700});
 const errors=[],requests=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url().endsWith('.glb'))requests.push(r.url());});
 await page.goto('http://127.0.0.1:4173');
 await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Default ·'),{},{timeout:180000});
 await page.locator('#mode-editor').click();
 assert.equal(await page.locator('#race').inputValue(),race.id);
 assert.equal(await page.locator('#body').inputValue(),body.id);
 await page.locator('#draw-all').evaluate(e=>{e.closest('details').open=true;});
 await page.locator('#draw-all').click();
 await page.locator('#gear-weapons .gear-slot').filter({hasText:/Main.hand/i}).click();
 await page.waitForFunction(()=>document.querySelector('#item-browser-status').textContent.includes('of 1 items'));
 assert.equal(await page.locator('#item-source').inputValue(),expected.item.source);
 await page.locator('.item-result button').click();
 await page.waitForFunction(()=>document.querySelector('#equipment-render-status').textContent.includes('1 / 1 equipment assets ready'),{},{timeout:120000});
 const options=await page.locator('#clip option').allTextContents();
 const index=options.findIndex(x=>/attack|walk|run/i.test(x));assert.ok(index>=0,'Native moving animation required');
 await page.locator('#clip').selectOption({index});
 await page.addStyleTag({content:'#status,#stage .view-tools,#gear-left,#gear-right,#gear-weapons{visibility:hidden!important}'});
 const canvas=page.locator('#stage canvas');
 const capture=async()=>{await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));return canvas.screenshot({animations:'disabled'});};
 const seek=async fraction=>page.locator('#time').evaluate((e,f)=>{e.value=String(Number(e.max)*f);e.dispatchEvent(new Event('input',{bubbles:true}));},fraction);
 await seek(.2);const equippedA=await capture();
 await page.locator('.gear-eye[data-slot="mainHand"]').evaluate(e=>e.click());
 const bareA=await capture();assert.ok(!equippedA.equals(bareA),'Authentic weapon must visibly render');
 await seek(.7);const bareB=await capture();
 await page.locator('.gear-eye[data-slot="mainHand"]').evaluate(e=>e.click());
 const equippedB=await capture();assert.ok(!bareB.equals(equippedB),'Weapon must render in second pose');
 assert.ok(!equippedA.equals(equippedB),'Native animation must change the equipped character');
 await seek(.2);assert.ok(equippedA.equals(await capture()),'Returning to frozen pose restores equipped pixels');
 assert.equal(requests.filter(u=>u.endsWith('/native-weapon.glb')).length,1);
 assert.deepEqual(errors,[]);
 report.push({race:race.id,body:body.id,viewport,item:expected.item,visibleWeapon:true,animationPoses:true,freezeRestored:true,weaponDownloads:1,errors});
 await page.close();
 }
 }finally{await browser.close();fs.writeFileSync('native-equipped-report.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));}
})().catch(e=>{console.error(e);process.exitCode=1;});
