const {chromium}=require('playwright');
const fs=require('node:fs');
const assert=require('node:assert/strict');
(async()=>{
 const manifest=JSON.parse(fs.readFileSync('public/assets/manifest.json'));
 const browser=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const report=[];
 try{
 for(const race of manifest.races)for(const body of race.bodies){
 const page=await browser.newPage({viewport:{width:1200,height:900}});
 const requests=[],errors=[];
 page.on('request',r=>{if(r.url().endsWith('.glb'))requests.push(r.url());});page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:4173');
 await page.waitForFunction(()=>document.querySelector('#native-status').textContent.includes('Live customization ready'),{},{timeout:180000});
 await page.addStyleTag({content:'#status, #stage .view-tools { visibility:hidden !important; }'});
 const canvas=page.locator('#stage canvas');
 const capture=async()=>{await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));return canvas.screenshot();};
 const change=body.customization.variant;
 await page.locator('#clip').selectOption({index:0});
 await page.locator('#time').evaluate(e=>{e.value=String(Number(e.max)*.35);e.dispatchEvent(new Event('input',{bubbles:true}));});
 const time=await page.locator('#time').inputValue(),before=await capture();
 const count=requests.length;
 const slider=page.locator('[data-range-option-id="'+change.optionID+'"]');
 const index=body.customization.options.find(o=>o.id===change.optionID).choices.findIndex(c=>c.id===change.choiceID);
 await slider.evaluate((e,value)=>{e.value=String(value);e.dispatchEvent(new Event('input',{bubbles:true}));},index);
 assert.ok(!before.equals(await capture()),'Native appearance change must visibly alter character');
 assert.equal(await page.locator('#time').inputValue(),time);
 if(body.customization.combinations){
  const current=await capture();
  const combined=body.customization.combinations.find(c=>c.suffix==='-VariantAB');
  for(const c of combined.choices){const input=page.locator('[data-option-id="'+c.optionID+'"]');if(await input.inputValue()!==String(c.choiceID))await input.evaluate((e,v)=>{e.value=String(v);e.dispatchEvent(new Event('change',{bubbles:true}));},c.choiceID);}
  assert.ok(!current.equals(await capture()),'Combined native choices must visibly change pixels');
  assert.equal(await page.locator('#time').inputValue(),time);
 }
 await page.locator('#native-reset').click();
 assert.ok(before.equals(await capture()),'Native default must restore exact pixels');
 assert.equal(requests.length,count);assert.deepEqual(errors,[]);
 report.push({race:race.id,body:body.id,nativeLiveChanged:true,liveBeforeRelease:true,defaultRestored:true,posePreserved:true,additionalDownloads:requests.length-count,errors});
 await page.close();
 }
 }finally{await browser.close();fs.writeFileSync('native-live-report.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));}
})().catch(e=>{console.error(e);process.exitCode=1;});
