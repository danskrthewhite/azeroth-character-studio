const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
 try{
  const page=await browser.newPage({viewport:{width:1200,height:900}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:4173');
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Human · Male · Red ·'));
  assert.equal(await page.locator('#native-categories').isVisible(),true);
  assert.equal(await page.locator('#native-categories button svg').count(),2);
  await page.getByRole('tab',{name:'Jewelry',exact:true}).click();
  assert.equal(await page.locator('[data-option-id="11"]').isVisible(),true);
  assert.equal(await page.locator('[data-option-id="10"]').isVisible(),false);
  await page.getByRole('tab',{name:'Face & body',exact:true}).click();
  const choice=page.locator('#native-options select[data-option-id="10"]');
  const canvas=page.locator('#stage canvas');
  // Playwright captures composited page pixels, including overlapping status text.
  // Hide only the overlay visually; its text remains available for state assertions.
  await page.addStyleTag({content:'#status, #stage .view-tools { visibility:hidden !important; }'});
  const capture=()=>canvas.screenshot({animations:'disabled'});
  const settle=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  await settle();
  const red=await capture();
  await page.locator('[data-range-option-id="10"]').fill('1');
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
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({appearanceChanged:true,unavailableRetained:true,defaultRestored:true,errors}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
