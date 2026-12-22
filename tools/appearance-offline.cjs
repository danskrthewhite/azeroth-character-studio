const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { createReadStream } = require('node:fs');
const fs = require('node:fs/promises');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const appUrl = process.env.ACS_PREVIEW_URL || 'http://127.0.0.1:4173/';
const args = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

async function captureFrame(session, canvas = session.page.locator('#stage canvas')) {
  await session.page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  return session.capture ? session.capture(canvas) : canvas.screenshot();
}

function readWebGlFrame(canvas,withImage=false) {
  return canvas.evaluate(async (element,withImage) => {
    // Read the same drawing buffer submitted by the app's animation loop,
    // before Android composites the WebView and its transient UI surfaces.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const gl = element.getContext('webgl2');
    const {drawingBufferWidth:width,drawingBufferHeight:height} = gl;
    const pixels = new Uint8Array(width*height*4);
    gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    // Encode before yielding: the drawing buffer may be cleared after this frame.
    const png=withImage ? element.toDataURL('image/png').split(',')[1] : undefined;
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',pixels));
    let redPixels = 0;
    for (let i=0;i<pixels.length;i+=4) {
      if (pixels[i+3] && pixels[i] > 45 && pixels[i] > Math.max(pixels[i+1],pixels[i+2])*2) redPixels++;
    }
    return {width,height,redPixels,...(withImage?{png}:{}),sha256:Array.from(digest,byte=>byte.toString(16).padStart(2,'0')).join('')};
  },withImage);
}

async function captureEquippedFrame(session) {
  // Native runners can inspect the WebGL pixels even when Android overlays
  // temporarily replace the WebView in the compositor's accessibility tree.
  const readFrame = session.equippedFrame ?? session.frameDigest;
  return readFrame ? readFrame(session.page.locator('#stage canvas')) : captureFrame(session);
}

async function downloadStudioPng(page,button) {
  const [download] = await Promise.all([page.waitForEvent('download',{timeout:60000}),button.click()]);
  return fs.readFile(await download.path());
}

async function decodePhotoPixels(page,photo,side) {
  return page.evaluate(async ({data,side})=>{
    const bytes=Uint8Array.from(atob(data),char=>char.charCodeAt(0));
    const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
    const size=[bitmap.width,bitmap.height];
    const ctx=new OffscreenCanvas(side,side).getContext('2d',{willReadFrequently:true});
    ctx.drawImage(bitmap,0,0,side,side);
    bitmap.close();
    return {size,pixels:Array.from(ctx.getImageData(0,0,side,side).data)};
  },{data:photo.toString('base64'),side});
}

async function redBounds(page,png) {
  return page.evaluate(async data => {
    const bytes=Uint8Array.from(atob(data),char=>char.charCodeAt(0));
    const image=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
    const surface=new OffscreenCanvas(180,180);
    const ctx=surface.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(image,0,0,180,180);
    const {data:pixels}=ctx.getImageData(0,0,180,180);
    const bounds=[180,180,0,0];
    for(let y=0;y<180;y++) for(let x=0;x<180;x++) {
      const i=(y*180+x)*4;
      if(pixels[i]>45 && pixels[i]>2*Math.max(pixels[i+1],pixels[i+2])) {
        bounds[0]=Math.min(bounds[0],x);
        bounds[1]=Math.min(bounds[1],y);
        bounds[2]=Math.max(bounds[2],x);
        bounds[3]=Math.max(bounds[3],y);
      }
    }
    const size=[image.width,image.height];
    image.close();
    return {size,bounds};
  },png.toString('base64'));
}

async function verifyOfflinePhotos(session,capture,canvas,largePhoto) {
  const {page}=session;
  await page.locator('#mode-studio').click();
  await page.locator('#studio-controls').click();
  const quality=page.locator('#res');
  const limits=await canvas.evaluate(element=>{
    const gl=element.getContext('webgl2');
    return {viewport:[...gl.getParameter(gl.MAX_VIEWPORT_DIMS)],renderbuffer:gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),dpr:devicePixelRatio};
  });
  const result={limits,photos:[]};
  for (const [ratio,portrait] of [['16:9',false],['9:16',true]]) {
    await page.locator('#capture-aspect').selectOption(ratio);
    if (largePhoto) assert.ok(!await quality.locator('option[value="7680"]').evaluate(option=>option.disabled),'Expected 8K support on the desktop CI browser');
    const long=largePhoto?7680:1920;
    await quality.selectOption(String(long));
    const size=portrait?[long*9/16,long]:[long,long*9/16];
    if (!portrait) {
      await page.locator('#camera').click();
      await page.locator('#zoom-in').evaluate(button=>button.click());
      await page.locator('#move-right').evaluate(button=>button.click());
    } else {
      await page.locator('#zoom-out').evaluate(button=>{for(let i=0;i<3;i++) button.click();});
    }
    const button=page.locator('#studio-shot');
    await page.locator('#studio-controls').click();
    const before=await redBounds(page,await capture());
    assert.ok(before.bounds[2]-before.bounds[0]>15 && before.bounds[3]-before.bounds[1]>15,'Expected a visible model in the close-up');
    const image=await (session.capturePhoto ? session.capturePhoto(button,size) : downloadStudioPng(page,button));
    assert.equal(image.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    const exported=await redBounds(page,image);
    assert.deepEqual(exported.size,size);
    assert.ok(exported.bounds.every((coordinate,index)=>Math.abs(coordinate-before.bounds[index])<=4),
      JSON.stringify({preview:before,exported}));
    assert.deepEqual(await redBounds(page,await capture()),before,'PNG export changed the preview framing');
    result.photos.push({ratio,preview:before.size,exported:size,bounds:exported.bounds,bytes:image.length});
    await page.locator('#studio-controls').click();
  }
  if (largePhoto) {
    await page.locator('#studio-controls').click();
    const before=await redBounds(page,await capture());
    await page.evaluate(() => {
      const encode=HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob=function(callback,...args) {
        if(this.height===7680) return callback(null);
        return encode.call(this,callback,...args);
      };
    });
    await page.locator('#studio-shot').click();
    await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('A smaller photo size is selected'));
    assert.equal(await quality.inputValue(),'3840');
    assert.deepEqual(await redBounds(page,await capture()),before,'Resolution fallback changed the camera');
    result.failedEncodeFallback=[2160,3840];
    await page.locator('#studio-controls').click();
    await page.locator('#capture-aspect').selectOption('16:9');
    await quality.selectOption('7680');
  }
  await page.locator('#capture-aspect').selectOption('1:1');
  assert.equal(await quality.locator('option[value="7680"]').evaluate(option=>option.disabled),true,
    await page.locator('#photo-dimensions').textContent());
  if (largePhoto) assert.equal(await quality.inputValue(),'3840','An over-budget aspect must select a supported quality');
  await page.locator('#mode-appearance').click();
  return result;
}

async function verifyOfflineAppearance(race, body, viewport, {
  verifyStorageLoss = false, verifyPhotos = false, profileLoads = false, deferAnimations = false,
  launchApp, afterProviderStop, equippedPhoto, equipmentProvider, equipmentCert, assetsDir = 'public/assets',
} = {}) {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'acs-offline-'));
  let session;
  let host;
  try {
    const keyFile = path.join(temp,'key.pem');
    const certFile = path.join(temp,'cert.pem');
    execFileSync('openssl', ['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
      '-subj','/CN=localhost','-keyout',keyFile,'-out',certFile], {stdio:'ignore'});
    const files = new Map();
    const seenDigests = new Set();
    let modelBytes = 0;
    const appearances = [];
    for (const [index,appearance] of body.appearances.entries()) {
      const file = path.resolve(assetsDir, appearance.url);
      const size = (await fs.stat(file)).size;
      const sha256 = appearance.sha256 ?? createHash('sha256').update(await fs.readFile(file)).digest('hex');
      const url = '/model-' + index + '.glb';
      files.set(url, {file,size});
      appearances.push({...appearance,url,sha256});
      if (!seenDigests.has(sha256)) modelBytes += size;
      seenDigests.add(sha256);
    }
    const extra=[];
    let secondBytes=0;
    if (equippedPhoto?.multiBody) {
      const file=path.resolve(assetsDir,'covered-violet.glb');
      const data=await fs.readFile(file);
      secondBytes=data.length;
      const violet={...appearances[1],id:'violet',name:'Violet',url:'/violet.glb',
        sha256:createHash('sha256').update(data).digest('hex')};
      files.set(violet.url,{file,size:secondBytes});
      const customization=structuredClone(body.customization);
      customization.body=3;
      customization.options[0].choices[1].label=violet.name;
      extra.push({...body,id:'second',name:'Second body',customization,appearances:[appearances[0],violet]});
    }
    const manifest = () => JSON.stringify({version:1,races:[{
      ...race,bodies:[{...body,appearances},...(equippedPhoto?.coverage
        ? [{...body,id:'control',name:'Control body',appearances}] : []),...extra],
    }]});
    const requests = [];
    const cert = await fs.readFile(certFile);
    host = https.createServer({key:await fs.readFile(keyFile),cert}, (req,res) => {
      requests.push(req.url);
      res.setHeader('Access-Control-Allow-Origin','*');
      res.setHeader('Cache-Control','no-store');
      if (req.url === '/manifest.json') {
        res.setHeader('Content-Type','application/json');
        res.end(manifest());
      } else if (files.has(req.url)) {
        const {file,size} = files.get(req.url);
        res.setHeader('Content-Length',size);
        res.setHeader('Content-Type','model/gltf-binary');
        const stream = createReadStream(file);
        res.on('close', () => stream.destroy());
        stream.on('error', error => res.destroy(error));
        stream.pipe(res);
      } else {
        res.writeHead(404).end();
      }
    });
    await new Promise((resolve,reject) => host.once('error',reject).listen(0,'127.0.0.1',resolve));
    const hostUrl = 'https://127.0.0.1:' + host.address().port;
    const profile = path.join(temp,'profile');
    const launch = async phase => {
      if (launchApp) return launchApp({profile,cert,args,phase,temp,hostUrl,equipmentProvider,equipmentCert});
      const context = await chromium.launchPersistentContext(profile, {
        viewport, hasTouch:viewport.width < 700, ignoreHTTPSErrors:true, downloadsPath:temp, args,
        executablePath:process.env.ACS_CHROMIUM || undefined,
      });
      return {context,page:context.pages()[0],close:()=>context.close()};
    };
    const statusName = appearance => [race.name,body.name,appearance.name].join(' · ');
    const waitForModel = async (page,appearance) => {
      await page.waitForFunction(name => {
        const status = document.querySelector('#status').textContent;
        return status.startsWith(name + ' · ') || status.startsWith('Model load failed:');
      }, statusName(appearance), {timeout:launchApp ? 20000 : 180000});
      assert.ok((await page.locator('#status').textContent()).startsWith(statusName(appearance) + ' · '),
        await page.locator('#status').textContent());
      assert.equal(await page.locator('#race').inputValue(),race.id);
      assert.equal(await page.locator('#body').inputValue(),body.id);
      assert.equal(await page.locator('#appearance').inputValue(),appearance.id);
      const displayed = await page.evaluate(() => window.readCustomizationProbe?.().displayedPlayable);
      if (displayed) {
        assert.deepEqual([displayed.source,displayed.raceId,displayed.bodyId,displayed.appearanceId],
          [race.source,race.id,body.id,appearance.id]);
      }
      if (body.customization) {
        const choices = new Map(body.customization.defaults.map(entry => [entry.optionID,entry.choiceID]));
        for (const {optionID,choiceID} of appearance.customization) choices.set(optionID,choiceID);
        for (const [option,choice] of choices) {
          assert.equal(await page.locator(`#native-options select[data-option-id="${option}"]`).inputValue(),String(choice));
        }
      }
    };

    session = await launch('online');
    let page = session.page;
    const onlineSession = session;
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    if (!launchApp) await page.goto(appUrl);
    const storage = await page.evaluate(async () => ({
      protocol:location.protocol, secureContext:isSecureContext,
      cacheStorage:await globalThis.caches?.open('acs-offline-character-v1').then(() => true, error => error.message),
      webCrypto:typeof globalThis.crypto?.subtle?.digest === 'function',
    }));
    assert.equal(storage.cacheStorage,true,JSON.stringify(storage));
    assert.equal(storage.webCrypto,true,JSON.stringify(storage));
    await page.getByText('Character catalog',{exact:true}).click();
    await page.locator('#character-catalog-url').fill(hostUrl + '/manifest.json');
    await page.locator('#character-catalog-load').click();
    await page.waitForFunction(() => /^(Character catalog loaded\.|Could not load catalog:)/.test(
      document.querySelector('#character-catalog-status').textContent));
    assert.equal(await page.locator('#character-catalog-status').textContent(),'Character catalog loaded.');
    await page.locator('#race').selectOption(race.id);
    await page.locator('#body').selectOption(body.id);
    await waitForModel(page,appearances[0]);
    assert.ok(appearances.slice(1).every(appearance => !requests.includes(appearance.url)));
    await page.locator('#offline-character-install').click();
    await page.waitForFunction(() => document.querySelector('#offline-character-status').textContent.startsWith('Ready offline'), null, {timeout:180000});
    await waitForModel(page,appearances[0]);
    assert.ok(appearances.slice(1).every(appearance => requests.includes(appearance.url) ||
      appearance.sha256 === appearances[0].sha256));
    if (verifyStorageLoss) {
      const modelRequests = requests.filter(url => files.has(url)).length;
      appearances[0].name += ' Updated';
      await page.locator('#character-catalog-load').click();
      await waitForModel(page,appearances[0]);
      assert.ok(await page.locator('#offline-character-install').isEnabled(), 'Changed metadata must be installable');
      await page.locator('#offline-character-install').click();
      await page.waitForFunction(() => document.querySelector('#offline-character-status').textContent.startsWith('Ready offline'), null, {timeout:180000});
      assert.equal(requests.filter(url => files.has(url)).length,modelRequests,'Metadata update redownloaded a model');
    }
    modelBytes += (await equippedPhoto?.install(page,()=>captureEquippedFrame(session))) ?? 0;
    await session.close();
    session = null;
    if (onlineSession.providerRequests) {
      assert.ok((await onlineSession.providerRequests(hostUrl)).includes(hostUrl + '/model-1.glb'),
        'The first process network log must include the installed alternate');
      if (equipmentProvider) assert.ok((await onlineSession.providerRequests(equipmentProvider)).includes(equipmentProvider+'/weapon.glb'),
        'The first process network log must include the hosted sword');
    }
    host.closeAllConnections();
    await new Promise(resolve => host.close(resolve));
    await afterProviderStop?.(hostUrl);

    let startedAt = performance.now();
    session = await launch('offline');
    page = session.page;
    if (launchApp) assert.notEqual(session.pid,onlineSession.pid,'The restarted editor must be a new process');
    page.on('pageerror', error => errors.push(error.message));
    const offlineRequests = [];
    const characterProviderRequests = [];
    const equipmentProviderRequests = [];
    (session.context ?? page).on('request', request => {
      const url = request.url();
      if (url.startsWith(hostUrl+'/')) characterProviderRequests.push(url);
      if (equipmentProvider && url.startsWith(equipmentProvider+'/')) equipmentProviderRequests.push(url);
      if (url.startsWith(hostUrl+'/') || /\.glb(?:$|\?)/.test(url)) offlineRequests.push(url);
    });
    const cdp = profileLoads ? await session.context.newCDPSession(page) : null;
    // The app reports readiness; two animation frames later the renderer has presented it.
    if (profileLoads) await page.addInitScript(deferAnimations => {
      window.deferOfflineAnimations = deferAnimations;
      window.offlineTimings = [];
      let start = 0;
      document.addEventListener('change', event => {
        if (event.target.closest('#native-options, #appearance')) start = performance.now();
      }, true);
      document.addEventListener('click', event => {
        if (event.target.closest('#native-reset')) start = performance.now();
      }, true);
      window.reportModelLoad = ({startedAt, bytesAt, parsedAt, readyAt, deferredAnimations}) => {
        const id = document.querySelector('#appearance').value;
        const inputAt = start;
        requestAnimationFrame(() => requestAnimationFrame(() => {
          const presentedAt = performance.now();
          const ms = elapsed => Math.round(elapsed);
          window.offlineTimings.push({
            id, deferredAnimations, cacheReadAndIntegrityMs:ms(bytesAt - startedAt), parseMs:ms(parsedAt - bytesAt),
            sceneSetupMs:ms(readyAt - parsedAt), presentationMs:ms(presentedAt - readyAt),
            inputToFrameMs:ms(presentedAt - inputAt),
          });
        }));
      };
    }, deferAnimations);
    if (!launchApp) {
      startedAt = performance.now();
      await page.goto(appUrl);
    }
    let startupMs;
    if (extra.length) {
      await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Second body · Red · '));
      startupMs=Math.round(performance.now()-startedAt);
      assert.equal(await page.locator('#body').inputValue(),'second');
      assert.equal(await page.locator('#installed-body option').count(),3);
      assert.equal(await page.locator('#race option').evaluateAll(options=>new Set(options.map(o=>o.value)).size===options.length),true);
      await page.locator('#mode-appearance').click();
      await page.locator('#body').selectOption(body.id);
    }
    const baseline = appearances[0];
    await waitForModel(page,baseline);
    assert.ok(await page.locator('#offline-character-install').isDisabled());
    await page.addStyleTag({content:'#status, #stage .view-tools { visibility:hidden !important; }'});
    const canvas = page.locator('#stage canvas');
    const capture = () => captureFrame(session,canvas);
    const timings = [];
    const measure = async (appearance, run) => {
      if (!profileLoads) {
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        timings.push({run,name:appearance.name,inputToFrameMs:Math.round(performance.now()-startedAt)});
        return;
      }
      const index = timings.length;
      await page.waitForFunction(index => window.offlineTimings.length > index,index);
      const measured = await page.evaluate(index => window.offlineTimings[index],index);
      assert.equal(measured.id,appearance.id);
      assert.equal(measured.deferredAnimations,deferAnimations,'Expected loader mode was not used');
      if (cdp) {
        const {usedSize, backingStorageSize} = await cdp.send('Runtime.getHeapUsage');
        measured.jsHeapBytes = usedSize;
        measured.backingStorageBytes = backingStorageSize;
      }
      timings.push({...measured,run,name:appearance.name});
    };
    await measure(baseline,'startup');
    const original = await capture();
    const expectColor = async (frame,channel) => {
      const color = await page.evaluate(async ({base64,channel,android}) => {
        const bytes = Uint8Array.from(atob(base64),char=>char.charCodeAt(0));
        const image = await createImageBitmap(new Blob([bytes],{type:'image/png'}));
        const canvas = new OffscreenCanvas(image.width,image.height);
        const context = canvas.getContext('2d');
        context.drawImage(image,0,0);
        image.close();
        const dominates = (pixels,index) => pixels[index+channel] > 45
          && pixels[index+channel] > 2 * Math.max(pixels[index+1],pixels[index+2-channel]);
        const center = context.getImageData(canvas.width>>1,canvas.height>>1,1,1).data;
        if (!android) return {matches:dominates(center,0),center:[...center]};
        // Native viewport geometry can move the model away from the single center pixel.
        const pixels = context.getImageData(0,0,canvas.width,canvas.height).data;
        let count = 0;
        for (let i=0;i<pixels.length;i+=4) if (dominates(pixels,i)) count++;
        return {matches:count > pixels.length/1600,count,center:[...center]};
      },{base64:frame.toString('base64'),channel,android:Boolean(session.android)});
      assert.ok(color.matches,'Expected the ' + (channel===0?'red':'blue') + ' synthetic model: ' + JSON.stringify(color));
    };
    if (launchApp) await expectColor(original,0);
    const originalFrame = await session.frameDigest?.(canvas);
    if (originalFrame) assert.ok(originalFrame.redPixels > originalFrame.width*originalFrame.height/400,
      'Expected red model pixels in the original WebGL frame: ' + JSON.stringify(originalFrame));
    const alternates = [];
    if (body.customization) await page.locator('#native-customization summary').click();
    const variants = appearances.slice(1);
    const scenario = profileLoads ? [...variants,...variants] : variants;
    for (const [index,appearance] of scenario.entries()) {
      startedAt = performance.now();
      if (body.customization) {
        const defaults = new Map(body.customization.defaults.map(entry => [entry.optionID,entry.choiceID]));
        const changed = appearance.customization.filter(entry => defaults.get(entry.optionID) !== entry.choiceID);
        assert.equal(changed.length,1);
        await page.locator(`#native-options select[data-option-id="${changed[0].optionID}"]`).selectOption(String(changed[0].choiceID));
      } else {
        await page.locator('#appearance').selectOption(appearance.id);
      }
      await waitForModel(page,appearance);
      const repeat = index >= variants.length;
      await measure(appearance,repeat ? 'repeat' : 'first');
      const frame = await capture();
      if (launchApp) await expectColor(frame,2);
      if (repeat) assert.ok(frame.equals(alternates[index - variants.length]),'Repeat changed the appearance pixels');
      else {
        assert.ok(!frame.equals(original) && alternates.every(alternate => !frame.equals(alternate)),appearance.name + ' must render distinct pixels');
        alternates.push(frame);
      }
      startedAt = performance.now();
      if (body.customization) await page.locator('#native-reset').click();
      else await page.locator('#appearance').selectOption(baseline.id);
      await waitForModel(page,baseline);
      await measure(baseline,'reset');
      const restored = await capture();
      if (originalFrame) {
        await expectColor(restored,0);
        assert.deepEqual(await session.frameDigest(canvas), originalFrame,
          'Offline reset must restore exact WebGL pixels');
      } else {
        assert.ok(original.equals(restored), 'Offline reset must restore exact baseline pixels');
      }
    }
    const photos = equippedPhoto ? await equippedPhoto.capture(page,()=>captureEquippedFrame(session),session.capturePhoto) : verifyPhotos
      ? await verifyOfflinePhotos(session,capture,canvas,!launchApp && viewport.width>=700) : undefined;
    let fidelity;
    let retained;
    let firstWalkMs;
    if (cdp) {
      const digest = pixels => createHash('sha256').update(pixels).digest('hex');
      fidelity = Object.fromEntries(appearances.map(({id},index) => [id,digest(index ? alternates[index-1] : original)]));
      const walk = await page.locator('#clip option').evaluateAll(options =>
        options.find(option => /^Walk\b/i.test(option.textContent))?.value);
      if (walk !== undefined) {
        await page.locator('#clip').evaluate(element => {
          element.addEventListener('change',() => { window.walkStartedAt = performance.now(); },{capture:true,once:true});
        });
        await page.locator('#clip').selectOption(walk);
        await page.waitForFunction(() => !document.querySelector('#clip').hasAttribute('aria-busy')
          && Number(document.querySelector('#time').max) > 0);
        firstWalkMs = await page.evaluate(async () => {
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          return Math.round(performance.now()-window.walkStartedAt);
        });
        await page.locator('#time').evaluate(input => {
          if (!(Number(input.max) > 0)) throw new Error('Expected a nonzero Walk duration');
          input.value = String(Number(input.max) * 0.4);
          input.dispatchEvent(new Event('input',{bubbles:true}));
        });
        fidelity.walkPose = digest(await capture());
      }
      // Collect after timing so GC does not perturb the measured selections.
      await cdp.send('HeapProfiler.collectGarbage');
      const {usedSize,backingStorageSize} = await cdp.send('Runtime.getHeapUsage');
      retained = {jsHeapBytes:usedSize,backingStorageBytes:backingStorageSize};
    }
    const library = await page.evaluate(async () => {
      const cache = await caches.open('acs-offline-character-v1');
      const response=await cache.match('https://acs-cache.invalid/offline-character');
      const blob=await response.blob();
      const record=JSON.parse(await blob.text());
      return {bytes:blob.size,packs:(record.packs??[record]).map(pack=>new Blob([JSON.stringify(pack)]).size)};
    });
    assert.equal(library.packs.length,1+extra.length);
    const metadataBytes=library.packs[0];
    const status = await page.locator('#offline-character-status').textContent();
    assert.equal(Number(status.match(/Ready offline · (.+) bytes stored/)[1].replace(/\D/g,'')),modelBytes + metadataBytes);
    assert.deepEqual(offlineRequests, []);
    assert.deepEqual(equipmentProviderRequests, []);
    if (verifyStorageLoss) {
      await page.evaluate(async () => {
        await caches.delete('acs-models-v2');
        window.dispatchEvent(new Event('focus'));
      });
      await page.waitForFunction(() => document.querySelector('#offline-character-status').textContent.includes('missing'));
      assert.ok(await page.locator('#offline-character-install').isEnabled());
    }
    assert.deepEqual(errors,[]);
    const localBrowser = await page.evaluate(() => navigator.userAgent);
    const {desktop,android} = session;
    const measuredViewport = android
      ? await page.evaluate(() => ({width:innerWidth,height:innerHeight,dpr:devicePixelRatio}))
      : viewport;
    let providerAttempts, equipmentProviderAttempts, startupGlbAttempts;
    if (session.providerRequests || session.glbRequests) {
      const completedSession = session;
      await session.close();
      session = null;
      if (completedSession.providerRequests) {
        const attempts = await completedSession.providerRequests(hostUrl);
        providerAttempts = attempts.length;
        assert.deepEqual(attempts,[],'Character provider traffic observed after the restart');
        if (equipmentProvider) {
          const equipmentAttempts = await completedSession.providerRequests(equipmentProvider);
          equipmentProviderAttempts = equipmentAttempts.length;
          assert.deepEqual(equipmentAttempts,[],'Equipment provider traffic observed after the restart');
        }
      }
      if (completedSession.glbRequests) {
        const requests = await completedSession.glbRequests();
        startupGlbAttempts = requests.length;
        assert.deepEqual(requests,[],'Native network log recorded a GLB request after restart');
      }
    }
    return {viewport:measuredViewport,platform:os.platform()+' '+os.release()+' '+os.arch(),browser:localBrowser,
      storage, ...(launchApp ? {desktop,android,fullRestart:true,providerAttempts} : {}),
      modelBytes,metadataBytes,storedBytes:modelBytes + metadataBytes,firstFrameMs:startupMs??timings[0].inputToFrameMs,
      ...(extra.length?{library:{...library,uniquePayloadBytes:modelBytes+secondBytes,firstSwitchFromStartupMs:timings[0].inputToFrameMs}}:{}),
      alternateFrameMs:Object.fromEntries(timings.filter(timing=>timing.run==='first').map(timing=>[timing.name,timing.inputToFrameMs])),
      ...(profileLoads ? {timings,retained,fidelity,firstWalkMs} : {}),
      equipmentProviderAttempts,startupGlbAttempts,photos,...(equipmentProvider ? {characterProviderRequests:characterProviderRequests.length,
        equipmentProviderRequests:equipmentProviderRequests.length} : {}),exactReset:true,offlineModelRequests:offlineRequests.length,metadataUpdateVerified:verifyStorageLoss,storageLossDetected:verifyStorageLoss};
  } finally {
    await session?.close();
    if (host?.listening) {
      host.closeAllConnections();
      await new Promise(resolve => host.close(resolve));
    }
    await fs.rm(temp,{recursive:true,force:true,maxRetries:5});
  }
}

// Compare actual canvas pixels, not status text or projected fixture coordinates.
// The synthetic shoulders move in opposite directions above the two hand mounts.
async function changedRegions(page,before,after) {
  return page.evaluate(async images=>{
    const frames=await Promise.all(images.map(async data=>{
      const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:'image/png'}));
      const {width,height}=bitmap;
      const ctx=new OffscreenCanvas(width,height).getContext('2d');
      ctx.drawImage(bitmap,0,0);bitmap.close();
      return ctx.getImageData(0,0,width,height);
    }));
    const [a,b]=frames;
    if(a.width!==b.width||a.height!==b.height)throw Error('Viewport changed during dressing');
    const regions={left:0,right:0,other:0,leftY:0,rightY:0};
    for(let i=0;i<a.data.length;i+=4){
      if(a.data[i]===b.data[i]&&a.data[i+1]===b.data[i+1]&&a.data[i+2]===b.data[i+2])continue;
      const x=(i/4%a.width)/a.width,y=Math.floor(i/4/a.width)/a.height;
      const region=y<.30 && Math.abs(x-.5)>.08 ? (x<.5?'left':'right') : 'other';
      regions[region]++;
      if(region!=='other')regions[region+'Y']+=y;
    }
    for(const side of ['left','right'])regions[side+'Y']/=regions[side]||1;
    return regions;
  },[before,after].map(png=>png.toString('base64')));
}

async function liveDressing(page,capture,equipped) {
  const shoulders=page.locator('.gear-slot[data-label="Shoulders"]');
  const eye=page.locator('.gear-eye[data-slot="shoulders"]');
  const main=page.locator('select[data-weapon-slot="mainHand"]');
  const off=page.locator('select[data-weapon-slot="offHand"]');
  const pick=async index=>{
    await shoulders.click();
    await page.locator('.item-result select').selectOption(String(index));
    await page.locator('.item-result button').click();
    await equipped(page);
  };
  const requirePair=async (a,b)=>{
    const regions=await changedRegions(page,a,b);
    assert.ok(regions.left>100 && regions.right>100 && !regions.other,JSON.stringify(regions));
    return regions;
  };
  // Keep the clickable controls out of composited canvas screenshots.
  const style=await page.addStyleTag({content:'.gear-column,#gear-weapons,#status,#stage .view-tools{opacity:0!important}'});
  const bare=await capture();
  await pick(0);
  const original=await capture();
  const offEye=page.locator('.gear-eye[data-slot="offHand"]');
  await offEye.click();
  const single=await capture();
  assert.ok(!single.equals(original),'Off-hand must contribute pixels');
  await offEye.click();
  const added=await requirePair(bare,original);
  await eye.click();assert.ok(bare.equals(await capture()),'Both pads hide without affecting weapons');
  await eye.click();assert.ok(original.equals(await capture()),'Both pads return');
  await pick(1);
  const swapped=await requirePair(original,await capture());
  await shoulders.click();await page.locator('#item-clear').click();
  assert.ok(bare.equals(await capture()),'Clearing must remove both pads only');
  await pick(0);
  assert.ok(original.equals(await capture()),'Re-equipping must restore exact pixels');
  const scrub=value=>page.locator('#time').evaluate((input,t)=>{
    input.value=String(t);input.dispatchEvent(new Event('input',{bubbles:true}));
  },value);
  // Compare paired vs bare at two times, cancelling the moving body from each sample.
  await scrub(1.6);
  const later=await capture();
  await eye.click();const laterBare=await capture();await eye.click();
  const motion=await requirePair(laterBare,later);
  assert.ok(motion.leftY>added.leftY+.01 && motion.rightY<added.rightY-.01,'Both animated nodes must move');
  await scrub(.8);
  assert.ok(original.equals(await capture()),'Pose reset changed frame');
  await offEye.click();
  assert.ok(single.equals(await capture()),'Off-hand toggle must leave both pads and main hand intact');
  await offEye.click();
  await main.selectOption('drawn');
  assert.equal(await off.inputValue(),'sheathed');
  const weapon=await changedRegions(page,original,await capture());
  assert.ok(weapon.other>100 && !weapon.left && !weapon.right,JSON.stringify(weapon));
  await main.selectOption('sheathed');
  assert.ok(original.equals(await capture()),'Placement reset changed frame');
  await style.evaluate(el=>el.remove());
  return {added,swapped,motion,weapon};
}

// Decode the actual exported image. Independent colors catch swapped mounts;
// the smaller inverted cyan part must not be a copy of the large magenta one.
function verifyPadPixels({pixels}) {
  const side=Math.sqrt(pixels.length/4);
  const counts={left:0,right:0,reversed:0};
  for(let y=0;y<side*.35;y++)for(let x=0;x<side;x++){
    const i=4*(y*side+x);
    const [r,g,b]=pixels.slice(i,i+3);
    const magenta=r>150 && g<80 && b>150;
    const cyan=r<80 && g>150 && b>150;
    if(magenta || cyan)counts[(x<side/2)===magenta?(magenta?'left':'right'):'reversed']++;
  }
  assert.ok(counts.left>counts.right*1.3 && counts.right>=8 && !counts.reversed,
    'Asymmetric shoulder colors, sizes or sides differ: '+JSON.stringify(counts));
  return counts;
}

// The white garment has a pinned lower edge and a blended apex. A rigid
// in-plane transform cannot shrink its area while leaving that edge fixed.
function garmentMask({pixels}){
  const side=Math.sqrt(pixels.length/4);
  let count=0,bottom=0,top=side,left=side,right=0;
  for(let i=0;i<pixels.length;i+=4){
    if(Math.min(pixels[i],pixels[i+1],pixels[i+2])<225)continue;
    const x=i/4%side,y=Math.floor(i/4/side);
    if(y>bottom){bottom=y;left=side;right=0;}
    left=Math.min(left,x);right=Math.max(right,x);
    top=Math.min(top,y);count++;
  }
  return {count,bottom,top,left,right};
}
async function bendGarment(page,capture,capturePhoto){
  const style=await page.addStyleTag({content:'.gear-column,#gear-weapons,#status,#stage .view-tools{opacity:0!important}'});
  const seek=t=>page.locator('#time').evaluate((input,t)=>{
    input.value=String(t);input.dispatchEvent(new Event('input',{bubbles:true}));
  },t);
  const original=await capture();
  const measure=async t=>{
    await seek(t);
    const image=capturePhoto ? await capturePhoto(page.locator('#studio-shot'),[1920,1080]) : await capture();
    const decoded=await decodePhotoPixels(page,image,256);
    if(capturePhoto)assert.deepEqual(decoded.size,[1920,1080]);
    return garmentMask(decoded);
  };
  const rest=await measure(0),bend=await measure(1.6);
  assert.ok(bend.count>100 && bend.count<rest.count*.85 && bend.top>rest.top+5 &&
    ['left','right','bottom'].every(k=>Math.abs(rest[k]-bend[k])<=2),JSON.stringify({rest,bend}));
  await seek(.8);
  assert.deepEqual(original,await capture(),'Garment seek reset changed frame');
  await style.evaluate(el=>el.remove());
  return {rest,bend};
}

// Count the authored orange patch and mint control, not the underlying body.
function regionsIn({pixels}){
  let patch=0,control=0;
  for(let i=0;i<pixels.length;i+=4){
    const [r,g,b]=pixels.slice(i,i+3);
    if(r>235 && g>48 && g<105 && b<25)patch++;
    if(r<25 && g>235 && b>110 && b<160)control++;
  }
  return {patch,control};
}

// Browser screenshots are already PNGs. For package digests, sample the same
// frozen WebGL composition and require the bytes to match before decoding.
async function coverageSample(page,capture){
  const frame=await capture();
  let bytes=frame;
  if(!Buffer.isBuffer(frame)){
    const {png,...digest}=await readWebGlFrame(page.locator('#stage canvas'),true);
    assert.deepEqual(digest,frame,'Coverage changed before PNG sampling');
    bytes=Buffer.from(png,'base64');
  }
  const image=await decodePhotoPixels(page,bytes,256);
  return {frame,mask:{...regionsIn(image),white:garmentMask(image).count}};
}

async function verifyCoverage(page,capture,equipped,slotEye,transparent){
  const style=await page.addStyleTag({content:'.gear-column,#gear-weapons,#status,#stage .view-tools{opacity:0!important}'});
  const chest=page.locator('.gear-slot[data-label="Chest"]');
  const pick=async index=>{
    await chest.click();
    await page.locator('.item-result select').selectOption(String(index));
    await page.locator('.item-result button').click();
    if(index!==2)return equipped(page);
    const status=page.locator('#equipment-render-status');
    await status.waitFor({state:'visible'});
    await page.waitForFunction(()=>document.querySelector('#equipment-render-status').textContent
      .startsWith('3 / 4 equipment assets ready · 1 attachment errors'));
    return status.textContent();
  };
  const seek=t=>page.locator('#time').evaluate((input,t)=>{
    input.value=String(t);input.dispatchEvent(new Event('input',{bubbles:true}));
  },t);
  const original=await capture();
  const results=[];
  for(const time of [0,1.6]){
    await seek(time);
    const {frame:dressed,mask:covered}=await coverageSample(page,capture);
    await chest.click();await page.locator('#item-clear').click();
    const {frame:bare,mask:bareMask}=await coverageSample(page,capture);
    if(transparent){
      await pick(2);
      assert.deepEqual(await capture(),bare,'Rejected transparent vest must leave the entire bare frame intact');
      await pick(0);
      assert.deepEqual(await capture(),dressed,'Valid vest must recover after the transparent variant');
    }
    await pick(1);
    const {mask:unmasked}=await coverageSample(page,capture);
    await pick(0);
    assert.deepEqual(await capture(),dressed,'Swap back must restore covered pixels');
    await slotEye(page,'chest');
    assert.deepEqual(await capture(),bare,'Hidden chest must restore every bare pixel');
    await slotEye(page,'chest');
    assert.deepEqual(await capture(),dressed,'Toggle back must restore every dressed pixel');
    // Antialiased edges blend against different backing colors in the unmasked variant.
    assert.ok(bareMask.patch>30 && bareMask.control>30 && covered.patch===0 &&
      Math.abs(unmasked.patch-bareMask.patch)<=bareMask.patch*.05 && covered.control===bareMask.control &&
      unmasked.control===bareMask.control && covered.white>unmasked.white && unmasked.white>100,
      JSON.stringify({bareMask,covered,unmasked}));
    results.push({time,transparentRejected:transparent,bare:bareMask,covered,unmasked});
  }
  await seek(.8);
  assert.deepEqual(await capture(),original,'Coverage test changed framing or pose');
  await style.evaluate(el=>el.remove());
  return results;
}

async function verifyHostedSavedLook(race,body,{asset,source,assetsDir='public/assets',exerciseRepair=false,garment=false,coverage=false,multiBody=false,transparent=false,launchApp,afterProviderStop,viewport={width:1200,height:800}}) {
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'acs-gear-'));
  let provider;
  const onlineRequests=[];
  const label='Hosted offline look';
  const outfitName=garment?'Synthetic fitted set':'Synthetic paired set';
  const incomplete=garment?'3 / 4':'2 / 3';
  const complete=garment?'4 / 4':exerciseRepair?'3 / 3':'1 / 1';
  const slotEye=(page,slot)=>page.locator('.gear-eye[data-slot="'+slot+'"]').evaluate(button=>button.click());
  const placement=(page,slot)=>page.locator('select[data-weapon-slot="'+slot+'"]');
  const switchPose=async (page,slot,value)=>{
    await placement(page,slot).evaluate((select,value)=>{
      select.value=value;
      select.dispatchEvent(new Event('change',{bubbles:true}));
    },value);
    assert.equal(await placement(page,slot).inputValue(),value);
    assert.equal(await placement(page,slot==='offHand'?'mainHand':'offHand').inputValue(),'sheathed');
  };
  const variations=new Map();
  async function checkSlots(page,capture,offline) {
    const baseline=await capture();
    for(const slot of [...(garment?['chest']:[]),'shoulders','offHand','mainHand']){
      const change=async (pose,action,reset)=>{
        await action();
        const frame=await capture();
        const key=slot+':'+pose;
        assert.notDeepEqual(baseline,frame,'Expected a visible change for '+key);
        if(offline)assert.deepEqual(variations.get(key),frame,'Offline mismatch: '+key);
        else variations.set(key,frame);
        await reset();
        assert.deepEqual(baseline,await capture(),'Reset mismatch: '+key);
      };
      const toggle=()=>slotEye(page,slot);
      await change('hidden',toggle,toggle);
      if(slot==='mainHand'||slot==='offHand')await change('drawn',()=>switchPose(page,slot,'drawn'),()=>switchPose(page,slot,'sheathed'));
    }
  }
  const waitGear=(page,count)=>page.waitForFunction(label=>document.querySelector('#equipment-render-status').textContent.startsWith(label),
    count+' equipment assets ready',{timeout:120000});
  const equipped=page=>waitGear(page,complete);
  const visibility=page=>page.locator('.gear-eye[data-slot="mainHand"]');
  const toggle=page=>visibility(page).evaluate(button=>button.click());
  const hideOverlays=page=>page.addStyleTag({content:'#status,#stage .view-tools{visibility:hidden!important}'});
  const expectSaved=page=>page.waitForFunction(()=>document.querySelector('#saved-look-status').textContent.startsWith('Installed:'),
    null,{timeout:180000});
  const readPreset=(page,name)=>page.evaluate(name=>{
    const {presets}=JSON.parse(localStorage.getItem('acs-character-presets-v1'));
    const {id,name:label,...look}=presets.find(entry=>entry.name===name);
    return look;
  },name);
  const saveCharacter=async (page,name)=>{
    await page.locator('#mode-appearance').click();
    await page.locator('#name').fill(name);
    await page.locator('#character-save').click();
    assert.equal(await page.locator('#character-status').textContent(),'Character saved locally.');
  };
  const prepareStudio=async page=>{
    await page.locator('#mode-studio').click();
    await page.locator('#studio-controls').click();
    await page.locator('#backdrop').selectOption('black');
    await page.locator('#capture-aspect').selectOption('16:9');
    await page.locator('#res').selectOption('1920');
    await page.locator('#studio-controls').click();
    // Never reset the live camera before comparing the saved framing.
  };
  const stop = async () => {
    if (!provider?.listening) return;
    provider.closeAllConnections();
    await new Promise(resolve=>provider.close(resolve));
  };
  try {
    const bundled=JSON.parse(await fs.readFile(path.join(assetsDir,'equipment-assets.json'),'utf8'));
    assert.equal(bundled.entries.length,0,'The hosted-look app must have an empty bundled equipment index');
    const itemSources=JSON.parse(await fs.readFile(path.join(assetsDir,'item-sources.json'),'utf8'));
    assert.equal(itemSources.sources.length,0,'The hosted-look app must have an empty bundled item-source index');
    const file=path.resolve(assetsDir,asset.url);
    const bytes=await fs.readFile(file);
    const sha256=createHash('sha256').update(bytes).digest('hex');
    assert.equal(asset.sha256 ?? sha256,sha256);
    const keyFile=path.join(temp,'key.pem'), certFile=path.join(temp,'cert.pem');
    execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
      '-subj','/CN=localhost','-keyout',keyFile,'-out',certFile],{stdio:'ignore'});
    const catalog=(revision,entries)=>JSON.stringify({version:1,revision,
      items:{version:1,sources:[{source:source.source,url:'/items.json'}]},equipment:{version:1,entries}});
    const attachment={...asset,url:'/weapon.glb',sha256};
    const offhandBytes=exerciseRepair ? await fs.readFile(path.join(assetsDir,'fixture-hosted-offhand.glb')) : null;
    if(exerciseRepair)attachment.poses={
      drawn:{...attachment.poses.drawn,translation:[0,-.52,0]},
      sheathed:{...attachment.poses.sheathed,translation:[0,-.12,0]},
    };
    const refreshedMain={...attachment,poses:{drawn:attachment.poses.drawn}};
    const offhand=offhandBytes && {...attachment,slot:'offHand',url:'/offhand.glb',
      sha256:createHash('sha256').update(offhandBytes).digest('hex'),
      poses:{sheathed:{node:'fixture-hand',scale:[.22,.22,.22]},drawn:attachment.poses.drawn}};
    const items=exerciseRepair ? {...source,items:source.items.map(item=>({...item,slots:['mainHand','offHand']}))} : source;
    const resources=new Map([
      ['/catalog.json',catalog('saved-look-test',[attachment])],
      ['/items.json',JSON.stringify(items)],
      ['/weapon.glb',bytes],
    ]);
    const pads=[],vests=[];
    let live,chest,clothBytes=0,storedPadBytes=0;
    const deformation=garment?{}:undefined;
    if(exerciseRepair){
      const read=async name=>fs.readFile(path.join(assetsDir,name));
      const digest=data=>createHash('sha256').update(data).digest('hex');
      const previewBytes=await read('fixture-live-offhand.glb');
      const preview={...offhand,url:'/live-offhand.glb',sha256:digest(previewBytes),
        item:{...asset.item,appearanceId:702,displayId:802}};
      resources.set(preview.url,previewBytes);
      items.items[0].appearances.push({appearanceId:702,displayId:802,modifierId:0});
      const shoulders={id:100,name:'Fixture pads',slots:['shoulders'],appearances:[]};
      for(const i of [0,1]){
        const data=await read('fixture-pads-'+i+'.glb');
        const url='/pads-'+i+'.glb';
        const variant={appearanceId:710+i,displayId:810+i,modifierId:i};
        shoulders.appearances.push(variant);
        pads.push({body:asset.body,slot:'shoulders',item:{source:source.source,itemId:100,...variant},
          url,sha256:digest(data),poses:{default:['fixture-left','fixture-right'].map((node,side)=>({
            node,scale:[.105,.105,.105],...(i===0?{part:side?'RightCap':'LeftCap'}:{})
          }))}});
        resources.set(url,data);
        if(!i)storedPadBytes=data.length;
      }
      items.items.push(shoulders);
      if(garment){
        const data=await read('torso-cloth.glb');
        const variant={appearanceId:720,displayId:820,modifierId:0};
        items.items.push({id:101,name:'Fixture vest',slots:['chest'],appearances:[variant]});
        chest={body:asset.body,slot:'chest',item:{source:source.source,itemId:101,...variant},
          url:'/cloth.glb',sha256:digest(data),binding:{space:'model',joints:[
            {joint:'ClothBase',bone:'TorsoBase'},{joint:'ClothTop',bone:'TorsoTop'},
          ]}};
        vests.push(chest);
        if(coverage){
          const alternate={...variant,appearanceId:721,displayId:821};
          items.items.at(-1).appearances.push(alternate);
          vests.push({...chest,item:{...chest.item,...alternate}});
          chest.covers=['TorsoPatch'];
          if(transparent){
            const invalid={...variant,appearanceId:722,displayId:822};
            const bytes=await read('torso-transparent.glb');
            const url='/transparent.glb';
            items.items.at(-1).appearances.push(invalid);
            vests.push({...chest,item:{...chest.item,...invalid},url,sha256:digest(bytes)});
            resources.set(url,bytes);
          }
        }
        resources.set(chest.url,data);
        clothBytes=data.length;
      }
      resources.set('/items.json',JSON.stringify(items));
      resources.set('/catalog.json',catalog('saved-look-test',[attachment,preview,...pads,...vests]));
    }
    const cert=await fs.readFile(certFile);
    provider=https.createServer({key:await fs.readFile(keyFile),cert},(req,res)=>{
      onlineRequests.push(req.url);
      res.setHeader('Access-Control-Allow-Origin','*');
      res.setHeader('Cache-Control','no-store');
      const resource=resources.get(req.url);
      if (resource === undefined) {res.writeHead(404).end();return;}
      res.setHeader('Content-Type',req.url.endsWith('.glb')?'model/gltf-binary':'application/json');
      res.end(resource);
    });
    await new Promise((resolve,reject)=>provider.once('error',reject).listen(0,'127.0.0.1',resolve));
    const host='https://127.0.0.1:'+provider.address().port;
    let expected, shown, hidden, onlinePng, second, secondShown;
    const secondName='Violet unmasked';
    const equippedPhoto={
      coverage,multiBody,
      async install(page,capture) {
        assert.ok(await page.locator('#saved-look-restore').isDisabled(),'A body-only install has no saved look');
        const appearance=body.appearances[1];
        await page.locator('#appearance').selectOption(appearance.id);
        await page.waitForFunction(name=>document.querySelector('#status').textContent.includes(' · '+name+' · '),
          appearance.name,{timeout:180000});
        await page.locator('#mode-editor').click();
        await page.getByText('Equipment catalog',{exact:true}).click();
        await page.locator('#equipment-catalog-url').fill(host+'/catalog.json');
        await page.locator('#equipment-catalog-load').click();
        const catalogStatus=page.locator('#equipment-catalog-status');
        await page.waitForFunction(()=>/^(Equipment catalog loaded|Could not load catalog:)/.test(
          document.querySelector('#equipment-catalog-status').textContent));
        assert.match(await catalogStatus.textContent(),/saved-look-test/);
        await page.locator('#draw-all').evaluate(button=>{button.closest('details').open=true;});
        const selectWeapon=async (slot,variant=0)=>{
          const label=slot==='mainHand'?/Main.hand/i:/Off.hand/i;
          await page.locator('select[data-weapon-slot="'+slot+'"]').selectOption(exerciseRepair?'sheathed':'drawn');
          await page.locator('#gear-weapons .gear-slot').filter({hasText:label}).click();
          await page.locator('.item-result select').selectOption(String(variant));
          await page.locator('.item-result button').click();
        };
        await selectWeapon('mainHand');
        if (exerciseRepair) {
          await selectWeapon('offHand',1);
          await page.waitForFunction(()=>document.querySelector('#equipment-render-status').textContent.startsWith('2 / 2 equipment assets ready'));
        } else await equipped(page);
        const clip=page.locator('#clip');
        const walk=await clip.locator('option').evaluateAll(options=>options.find(option=>/^Walk\b/.test(option.textContent))?.textContent);
        assert.ok(walk,'Expected a native or fixture Walk clip');
        await clip.selectOption({label:walk});
        await page.locator('#time').evaluate(input=>{
          input.value=String(Number(input.max)*.4);
          input.dispatchEvent(new Event('input',{bubbles:true}));
        });
        await page.locator('#freeze-motion').click();
        if(exerciseRepair){
          const camera=async name=>{
            await saveCharacter(page,name);
            const saved=await readPreset(page,name);
            await page.locator('#mode-editor').click();
            return saved.camera;
          };
          const before=await camera('Before dressing');
          if(launchApp){
            // Packaged tests use WebGL digests rather than desktop overlay screenshots.
            await page.locator('.gear-slot[data-label="Shoulders"]').click();
            await page.locator('.item-result button').click();
            await waitGear(page,'3 / 3');
          }else live=await liveDressing(page,capture,()=>waitGear(page,'3 / 3'));
          if(garment){
            await page.locator('.gear-slot[data-label="Chest"]').click();
            await page.locator('.item-result button').click();
            await equipped(page);
            if(!launchApp)Object.assign(deformation,await bendGarment(page,capture));
            if(coverage)deformation.coverage=await verifyCoverage(page,capture,equipped,slotEye,transparent);
          }
          assert.deepEqual(await camera('After dressing'),before,'Live dressing changed camera');
          // The original off-hand choice is deliberately absent until repair.
          await selectWeapon('offHand');
          const partial=()=>waitGear(page,incomplete);
          await partial();
          await page.locator('#outfit-name').fill(outfitName);
          await page.locator('#outfit-save').click();
          assert.equal(await page.locator('#outfit-status').textContent(),'Outfit plan saved locally.');
          await slotEye(page,'shoulders');
          await switchPose(page,'mainHand','drawn');
          await page.locator('.gear-slot[data-label="Shoulders"]').click();
          await page.locator('#item-clear').click();
          await page.locator('#outfit-library').selectOption({label:outfitName});
          await page.locator('#outfit-load').click();
          await partial();
          assert.equal(await page.locator('#outfit-status').textContent(),'Outfit loaded.');
          assert.equal(await placement(page,'mainHand').inputValue(),'sheathed');
          assert.equal(await page.locator('.gear-eye[data-slot="shoulders"]').getAttribute('aria-pressed'),'false');
        }
        await page.evaluate(() => {
          document.querySelector('#zoom-in').click();
          document.querySelector('#move-right').click();
        });
        await saveCharacter(page,label);
        await page.locator('#saved-look-install').click();
        await expectSaved(page);
        if (exerciseRepair) {
          const preset=await readPreset(page,label);
          const install=page.locator('#saved-look-install');
          const reopen=page.locator('#saved-look-restore');
          const reopenIncomplete=async()=>{
            await reopen.click();
            await page.waitForFunction(count=>document.querySelector('#character-status').textContent==='Installed look restored offline.' &&
              document.querySelector('#equipment-render-status').textContent.includes(count+' visible gear ready offline'),incomplete);
          };
          assert.match(await page.locator('#saved-look-status').textContent(),/offHand \(unavailable\)/);
          assert.ok(await install.isDisabled(),'An unchanged look has nothing new to install before refresh');
          await reopenIncomplete();
          const secondGear=multiBody?[attachment,offhand,pads[0],vests[1]]
            .map(entry=>({...entry,body:race.id+':second'})):[];
          resources.set('/catalog.json',catalog('saved-look-repair',[refreshedMain,offhand,...pads,...vests,...secondGear]));
          await page.locator('#mode-editor').click();
          await page.locator('#equipment-catalog-load').click();
          await page.waitForFunction(()=>document.querySelector('#equipment-catalog-status').textContent.includes('saved-look-repair'));
          await page.locator('#mode-appearance').click();
          assert.ok(await install.isEnabled(),'An unchanged preset can now gain the verified attachment');
          await install.click();
          await page.waitForFunction(()=>document.querySelector('#saved-look-status').textContent.startsWith('Could not install:'));
          await reopenIncomplete();
          assert.ok(await install.isEnabled(),'Failed reinstall must leave the retry available');
          resources.set('/offhand.glb',offhandBytes);
          await install.click();
          await expectSaved(page);
          assert.deepEqual(await readPreset(page,label),preset,'Gear repair must preserve the unchanged saved preset');
          await reopen.click();
          await equipped(page);
          assert.ok(await install.isDisabled(),'The repaired look is fully stored');
        }
        assert.match(await page.locator('#saved-look-status').textContent(),new RegExp(complete+' visible'));
        const initialGearRequests=onlineRequests.filter(url=>url==='/weapon.glb').length;
        assert.ok(initialGearRequests>0 && onlineRequests.includes('/catalog.json') && onlineRequests.includes('/items.json'));
        if (exerciseRepair) {
          assert.equal(initialGearRequests,1,'Repair must reuse the installed main-hand bytes');
          const mappings=await page.evaluate(async ()=>{
            const cache=await caches.open('acs-offline-character-v1');
            const meta=await cache.match('https://acs-cache.invalid/offline-character');
            return (await meta.json()).look.attachments.entries;
          });
          assert.equal(onlineRequests.filter(url=>url===pads[0].url).length,1,'One shoulder download including repair');
          assert.deepEqual(mappings.find(m=>m.slot==='shoulders').poses.default.map(t=>[t.node,t.part]),
            [['fixture-left','LeftCap'],['fixture-right','RightCap']]);
          if(chest){
            assert.equal(onlineRequests.filter(url=>url===chest.url).length,1);
            assert.deepEqual(mappings.find(m=>m.slot==='chest').binding,chest.binding);
            if(coverage)assert.deepEqual(mappings.find(m=>m.slot==='chest').covers,chest.covers);
          }
          assert.deepEqual(mappings.filter(m=>m.slot!=='shoulders' && m.slot!=='chest').map(({slot,sha256,poses})=>[slot,sha256,poses.sheathed.node]),[
            ['mainHand',sha256,attachment.poses.sheathed.node],['offHand',offhand.sha256,offhand.poses.sheathed.node],
          ]);
        } else {
          await page.locator('#mode-editor').click();
          await toggle(page);
          page.once('dialog',dialog=>dialog.accept());
          await saveCharacter(page,label);
          assert.ok(await page.locator('#saved-look-install').isEnabled(),'Changed outfit must be installable');
          await page.locator('#saved-look-install').click();
          await expectSaved(page);
          assert.match(await page.locator('#saved-look-status').textContent(),/0 \/ 0 visible/);
          assert.equal(onlineRequests.filter(url=>url==='/weapon.glb').length,initialGearRequests,'Outfit metadata changes fetched verified bytes again');
        }
        expected=await readPreset(page,label);
        assert.equal(expected.appearanceId,appearance.id);
        assert.deepEqual(expected.outfit.items.mainHand,asset.item);
        assert.equal(expected.outfit.weaponPositions.mainHand,exerciseRepair?'sheathed':'drawn');
        if (exerciseRepair) {
          assert.equal(expected.outfit.weaponPositions.offHand,'sheathed');
          if(chest)assert.deepEqual(expected.outfit.items.chest,chest.item);
          assert.deepEqual(expected.outfit.items.shoulders,pads[0].item);
          assert.deepEqual(expected.outfit.items.offHand,offhand.item);
        }
        assert.deepEqual(expected.outfit.hiddenSlots,exerciseRepair?[]:['mainHand']);
        assert.ok(expected.pose.time>0);
        const {position,target,fit} = expected.camera;
        assert.ok(Math.abs(Math.hypot(...position.map((v,i)=>v-target[i]))/fit-0.8)<1e-6);
        await hideOverlays(page);
        await prepareStudio(page);
        if (exerciseRepair) {
          await checkSlots(page,capture,false);
          await toggle(page);
        }
        hidden=await capture();
        await toggle(page);
        shown=await capture();
        assert.notDeepEqual(shown,hidden,'Expected visible sword pixels before restart');
        if (!launchApp) onlinePng = await downloadStudioPng(page,page.locator('#studio-shot'));
        if(coverage){
          await page.locator('#mode-appearance').click();
          // Reopen the full hosted catalog after the single-body installed snapshot.
          await page.locator('#race').selectOption(race.id);
          await page.locator('#body').selectOption('control');
          await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Control body · Red'));
          const {mask:control}=await coverageSample(page,capture);
          assert.ok(control.patch>30 && control.control>30,JSON.stringify(control));
          assert.ok(await page.locator('#saved-look-restore').isDisabled());
          assert.doesNotMatch(await page.locator('#offline-character-status').textContent(),/Ready offline/);
          await page.locator('#body').selectOption(body.id);
          await page.locator('#saved-look-restore').click();
          await equipped(page);
          await prepareStudio(page);
          assert.deepEqual(await capture(),shown,'Switching back must restore the exact covered frame');
          deformation.otherBody=control;
        }
        if(multiBody){
          await page.locator('#mode-appearance').click();
          await page.locator('#body').selectOption('second');
          await page.locator('#appearance').selectOption('violet');
          await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Second body · Violet · '));
          await page.locator('#mode-editor').click();
          await page.locator('.gear-slot[data-label="Chest"]').click();
          await page.locator('.item-result select').selectOption('1');
          await page.locator('.item-result button').click();
          await equipped(page);
          await clip.selectOption({label:walk});
          await page.locator('#time').evaluate(input=>{
            input.value=String(Number(input.max)*.65);
            input.dispatchEvent(new Event('input',{bubbles:true}));
          });
          await page.locator('#freeze-motion').click();
          await page.evaluate(()=>document.querySelector('#move-left').click());
          await saveCharacter(page,secondName);
          second=await readPreset(page,secondName);
          assert.notEqual(second.pose.time,expected.pose.time);
          assert.notDeepEqual(second.camera,expected.camera);
          assert.deepEqual(second.outfit.items,{...expected.outfit.items,chest:vests[1].item});
          await page.locator('#saved-look-install').click();
          await expectSaved(page);
          await prepareStudio(page);
          secondShown=await capture();
          assert.notDeepEqual(secondShown,shown);
          await saveCharacter(page,'Rejected replacement');
          await page.evaluate(()=>{
            const put=Cache.prototype.put;
            Cache.prototype.put=function(key,response){
              if(String(key).endsWith('/offline-character')){
                Cache.prototype.put=put;
                throw new DOMException('Synthetic quota limit','QuotaExceededError');
              }
              return put.call(this,key,response);
            };
          });
          assert.match(await page.locator('#saved-look-install').textContent(),/Replace installed look/);
          await page.locator('#saved-look-install').click();
          await page.waitForFunction(()=>document.querySelector('#saved-look-status').textContent.includes('Synthetic quota limit'));
          assert.equal(await page.locator('#installed-body option').count(),3);
        }
        // The single-mount package case saves the main hand hidden.
        return bytes.byteLength+(offhandBytes?.byteLength ?? 0)+storedPadBytes+clothBytes;
      },
      async capture(page,capture,capturePhoto=button=>downloadStudioPng(page,button)) {
        const saved=page.locator('#character-library');
        await saved.selectOption({label});
        await page.locator('#character-load').evaluate(button => {
          button.addEventListener('click',() => {
            window.lookRestoreStart = performance.now();
          },{once:true,capture:true});
        });
        await page.locator('#character-load').click();
        await page.waitForFunction(()=>document.querySelector('#character-status').textContent==='Installed look restored offline.',
          null,{timeout:180000});
        await equipped(page);
        const equippedFrameMs = await page.evaluate(() => new Promise(resolve =>
          requestAnimationFrame(() => requestAnimationFrame(() =>
            resolve(Math.round(performance.now()-window.lookRestoreStart))))));
        assert.equal(await page.locator('#appearance').inputValue(),expected.appearanceId);
        assert.equal(await visibility(page).getAttribute('aria-pressed'),String(!exerciseRepair));
        await saveCharacter(page,'Restored look verification');
        const restored=await readPreset(page,'Restored look verification');
        const coordinates = c => [...c.position,...c.target,c.fit];
        const cameraError = Math.max(...coordinates(expected.camera).map((v,i)=>Math.abs(v-coordinates(restored.camera)[i])));
        assert.ok(cameraError<1e-6,'Saved composition changed after restart');
        assert.deepEqual({...restored,camera:expected.camera},expected,'Appearance, exact equipment and frozen pose must survive restart');
        if(exerciseRepair){
          await prepareStudio(page);
          assert.deepEqual(shown,await capture(),'Installed character alone must restore the full frame');
          await page.locator('#mode-editor').click();
          await slotEye(page,'shoulders');
          if(garment)await slotEye(page,'chest');
          await switchPose(page,'offHand','drawn');
          await page.locator('#outfit-library').selectOption({label:outfitName});
          await page.locator('#outfit-load').click();
          assert.equal(await page.locator('#outfit-status').textContent(),'Outfit loaded.');
          await equipped(page);
          assert.equal(await placement(page,'offHand').inputValue(),'sheathed');
        }
        await prepareStudio(page);
        if (exerciseRepair) {
          assert.deepEqual(await capture(),shown,'All stored slots must render after restart');
          if(garment && launchApp)Object.assign(deformation,await bendGarment(page,capture,capturePhoto));
          await checkSlots(page,capture,true);
          if(garment)assert.equal(variations.size,6);
          await toggle(page);
        }
        const before=await capture();
        assert.deepEqual(before,hidden,'Restored hidden-sword frame must match online pixels exactly');
        const button=page.locator('#studio-shot');
        const hiddenPng=await capturePhoto(button,[1920,1080]);
        assert.deepEqual(await capture(),before,'Saving PNG changed the restored look');
        await toggle(page);
        const visible=await capture();
        assert.deepEqual(visible,shown,'The cached hosted sword must restore its exact shown pixels');
        const shownPng=await capturePhoto(button,[1920,1080]);
        if (onlinePng) assert.ok(onlinePng.equals(shownPng),'Saved framing changed the full-resolution PNG after restart');
        const [a,b]=await Promise.all([decodePhotoPixels(page,hiddenPng,128),decodePhotoPixels(page,shownPng,128)]);
        assert.deepEqual(a.size,[1920,1080]);
        assert.deepEqual(b.size,a.size);
        const sidePixels=exerciseRepair ? verifyPadPixels(b) : undefined;
        if(garment){
          const mask=garmentMask(b);
          await slotEye(page,'chest');
          const uncovered=await decodePhotoPixels(page,await capturePhoto(button,[1920,1080]),128);
          assert.deepEqual(uncovered.size,[1920,1080]);
          const bare=garmentMask(uncovered);
          if(coverage){
            const dressed=regionsIn(b),hidden=regionsIn(uncovered);
            assert.ok(dressed.patch===0 && hidden.patch>5 && dressed.control>5 &&
              dressed.control===hidden.control,JSON.stringify({dressed,hidden}));
            deformation.offlineCoverage={dressed,hidden};
          }
          assert.ok(mask.count>50 && bare.count===0,JSON.stringify({mask,bare}));
          await slotEye(page,'chest');
          Object.assign(deformation,{exportPixels:mask.count,hiddenPixels:bare.count,clothBytes});
        }
        const weaponPixels=b.pixels.filter((value,index)=>index%4!==3 && Math.abs(value-a.pixels[index])>16).length;
        assert.ok(weaponPixels>30,'Decoded shown/hidden PNGs must contain visibly different sword pixels');
        await toggle(page);
        assert.deepEqual(await capture(),before,'Shown/hidden export changed the saved pose or camera');
        if (exerciseRepair) await toggle(page);
        if(multiBody){
          const switches=[];
          for(const [name,preset,frame] of [[secondName,second,secondShown],[label,expected,shown]]){
            await page.locator('#mode-appearance').click();
            const start=performance.now();
            await page.locator('#installed-body').selectOption(JSON.stringify([race.source,race.id,preset.bodyId]));
            await page.locator('#saved-look-restore').click();
            await page.waitForFunction(name=>document.querySelector('#name').value===name &&
              document.querySelector('#character-status').textContent==='Installed look restored offline.',name);
            await equipped(page);
            await prepareStudio(page);
            assert.deepEqual(await capture(),frame,'Installed frame changed for '+name);
            const ms=Math.round(performance.now()-start);
            if(preset===second){
              const photo=async()=>{
                const image=await decodePhotoPixels(page,await capturePhoto(button,[1920,1080]),128);
                assert.deepEqual(image.size,[1920,1080]);
                return {...regionsIn(image),cloth:garmentMask(image).count};
              };
              const dressed=await photo();
              await slotEye(page,'chest');
              const bare=await photo();
              assert.ok(dressed.cloth>50 && !bare.cloth && dressed.patch>5 && bare.patch>5 &&
                dressed.control>5 && dressed.control===bare.control,JSON.stringify({dressed,bare}));
              await slotEye(page,'chest');
              assert.deepEqual(await capture(),frame);
              deformation.unmasked={dressed,bare};
            }
            const proof='Restart '+preset.bodyId;
            await saveCharacter(page,proof);
            const actual=await readPreset(page,proof);
            const error=Math.max(...coordinates(preset.camera).map((v,i)=>Math.abs(v-coordinates(actual.camera)[i])));
            assert.ok(error<1e-6);
            assert.deepEqual({...actual,camera:preset.camera},preset);
            switches.push({body:preset.bodyId,appearance:preset.appearanceId,pose:preset.pose,ms,cameraError:error});
          }
          deformation.multiBody={failedReplacementPreserved:true,switches};
        }
        return {size:a.size,sidePixels,deformation,item:expected.outfit.items.mainHand,appearance:expected.appearanceId,
          choices:expected.customization,weaponPose:expected.outfit.weaponPositions.mainHand,hiddenSlots:expected.outfit.hiddenSlots,
          pose:expected.pose,cameraError,exactOnlinePng:!!onlinePng,equippedFrameMs,weaponChannelDifferences:weaponPixels,exactHidden:true,exactShown:true,
          frameMethod:Buffer.isBuffer(before)?'screenshot':'webgl-digest',
          onlineEquipmentRequests:onlineRequests.length,...(exerciseRepair ? {live,namedOutfit:outfitName,offlineVariants:[...variations.keys()],unchangedLookRepaired:true,failedReinstallPreserved:true,preservedMainHand:true,repairedOffHand:true} : {})};
      }
    };
    return await verifyOfflineAppearance(race,body,viewport,{
      equippedPhoto, equipmentProvider:host, equipmentCert:cert, assetsDir, launchApp,
      afterProviderStop: async characterHost=>{
        await stop();
        await afterProviderStop?.(characterHost,host);
      },
    });
  } finally {
    await stop();
    await fs.rm(temp,{recursive:true,force:true,maxRetries:5});
  }
}

function torsoBody(body, prefix='torso'){
  const torso=structuredClone(body);
  torso.appearances.forEach((a,i)=>{a.url=prefix+(i?'-blue.glb':'-red.glb');});
  return torso;
}

module.exports = { torsoBody, verifyOfflineAppearance, downloadStudioPng, decodePhotoPixels, verifyHostedSavedLook, readWebGlFrame };
