const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
(async()=>{
 const browser=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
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
   await page.locator('#outfit-slots label').filter({hasText:'Ranged'}).locator('input').fill('12345');
   const eye=page.locator('.gear-eye[data-slot="ranged"]');
   await eye.click();
   assert.equal(await eye.getAttribute('aria-pressed'),'true');
   await page.locator('#outfit-name').fill('Test outfit');
   await page.locator('#outfit-save').click();
   await page.locator('#gear-show-all').click();
   assert.equal(await eye.getAttribute('aria-pressed'),'false');
   await page.locator('#outfit-load').click();
   assert.equal(await eye.getAttribute('aria-pressed'),'true');
   assert.equal(await page.locator('#outfit-slots label').filter({hasText:'Ranged'}).locator('input').inputValue(),'12345');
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
   console.log(JSON.stringify({viewport,rangedVisibilityRestored:true,workspacePreserved:true,photo:[1440,1920],errors}));
   await page.close();
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
