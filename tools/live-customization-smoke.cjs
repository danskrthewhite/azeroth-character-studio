const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
 for(const viewport of [{width:1200,height:900},{width:390,height:844}]){
 const page=await browser.newPage({viewport,hasTouch:viewport.width<700});
 const errors=[],requests=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url().endsWith('.glb'))requests.push(r.url());});
 await page.goto('http://127.0.0.1:4173');
 await page.waitForFunction(()=>document.querySelector('#native-status').textContent.includes('Live customization ready'));
 await page.addStyleTag({content:'#status, #stage .view-tools { visibility:hidden !important; }'});
 const canvas=page.locator('#stage canvas');
 const capture=async()=>{await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));return canvas.screenshot({animations:'disabled'});};
 const red=await capture();
 await page.locator('[data-range-option-id="10"]').evaluate(e=>{e.value='1';e.dispatchEvent(new Event('input',{bubbles:true}));});
 const blue=await capture();assert.ok(!red.equals(blue),'slider input must update live before release');
 await page.getByRole('tab',{name:'Jewelry',exact:true}).click();
 await page.locator('[data-option-id="11"]').selectOption('31');
 const combined=await capture();assert.ok(!blue.equals(combined),'independent jewelry visibility must change pixels');
 await page.getByRole('tab',{name:'Face & body',exact:true}).click();
 await page.locator('[data-option-id="10"]').selectOption('22');
 assert.ok(combined.equals(await capture()),'unavailable choice retains entire previous render');
 await page.locator('#native-reset').click();assert.ok(red.equals(await capture()),'exact default reset');
 assert.equal(requests.length,1);assert.deepEqual(errors,[]);
 console.log(JSON.stringify({viewport,liveSlider:true,composedOptions:true,atomicFallback:true,defaultRestored:true,modelDownloads:requests.length,errors}));
 await page.close();
 }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
