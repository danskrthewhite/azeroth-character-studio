const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
 const context=await browser.newContext({viewport:{width:1200,height:900}});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:4173');
 await page.waitForFunction(()=>document.querySelector('#provider-status').textContent.includes('connected'));
 await page.waitForFunction(()=>document.querySelector('#native-status').textContent.includes('Live customization ready'));
 await page.locator('#mode-editor').click();
 await page.locator('#gear-weapons .gear-slot').filter({hasText:'Ranged'}).click();
 await page.waitForFunction(()=>document.querySelector('#item-browser-status').textContent.includes('of 1 items'));
 await page.route(/fixture-(provider\.json|retail\.json|forever\.json|live\.glb)/,r=>r.abort());
 await page.reload();
 await page.waitForFunction(()=>document.querySelector('#provider-status').textContent.includes('cached offline'));
 await page.waitForFunction(()=>document.querySelector('#native-status').textContent.includes('Live customization ready'));
 await page.locator('#mode-editor').click();
 await page.locator('#gear-weapons .gear-slot').filter({hasText:'Ranged'}).click();
 await page.waitForFunction(()=>document.querySelector('#item-browser-status').textContent.includes('cached offline'));
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({providerOffline:true,characterOffline:true,catalogOffline:true,errors}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
