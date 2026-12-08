const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { createReadStream } = require('node:fs');
const fs = require('node:fs/promises');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const appUrl = 'http://127.0.0.1:4173/';
const args = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

async function verifyOfflineAppearance(race, body, viewport, {
  verifyStorageLoss = false, profileLoads = false, deferAnimations = false,
  launchApp, afterProviderStop, assetsDir = 'public/assets',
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
    const manifest = () => JSON.stringify({version:1,races:[{
      ...race,bodies:[{...body,appearances}],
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
      if (launchApp) return launchApp({profile,cert,args,phase,temp,hostUrl});
      const context = await chromium.launchPersistentContext(profile, {
        viewport, hasTouch:viewport.width < 700, ignoreHTTPSErrors:true, args,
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
    await session.close();
    session = null;
    if (onlineSession.providerRequests) assert.ok((await onlineSession.providerRequests(hostUrl)).includes(hostUrl + '/model-1.glb'),
      'The first process network log must include the installed alternate');
    host.closeAllConnections();
    await new Promise(resolve => host.close(resolve));
    await afterProviderStop?.(hostUrl);

    let startedAt = performance.now();
    session = await launch('offline');
    page = session.page;
    if (launchApp) assert.notEqual(session.pid,onlineSession.pid,'The restarted editor must be a new process');
    page.on('pageerror', error => errors.push(error.message));
    const offlineRequests = [];
    page.on('request', request => {
      if (request.url().startsWith(hostUrl + '/') || /\.glb(?:$|\?)/.test(request.url())) offlineRequests.push(request.url());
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
    const baseline = appearances[0];
    await waitForModel(page,baseline);
    assert.ok(await page.locator('#offline-character-install').isDisabled());
    await page.addStyleTag({content:'#status, #stage .view-tools { visibility:hidden !important; }'});
    const canvas = page.locator('#stage canvas');
    const capture = async () => {
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      return session.capture ? session.capture(canvas) : canvas.screenshot();
    };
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
    const metadataBytes = await page.evaluate(async () => {
      const cache = await caches.open('acs-offline-character-v1');
      return (await (await cache.match('https://acs-cache.invalid/offline-character')).arrayBuffer()).byteLength;
    });
    const status = await page.locator('#offline-character-status').textContent();
    assert.equal(Number(status.match(/Ready offline · (.+) bytes stored/)[1].replace(/\D/g,'')),modelBytes + metadataBytes);
    assert.deepEqual(offlineRequests, []);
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
    let providerAttempts;
    if (session.providerRequests) {
      const completedSession = session;
      await session.close();
      session = null;
      const attempts = await completedSession.providerRequests(hostUrl);
      providerAttempts = attempts.length;
      assert.deepEqual(attempts,[],'Provider traffic observed after the restart');
    }
    return {viewport:measuredViewport,platform:os.platform()+' '+os.release()+' '+os.arch(),browser:localBrowser,
      storage, ...(launchApp ? {desktop,android,fullRestart:true,providerAttempts} : {}),
      modelBytes,metadataBytes,storedBytes:modelBytes + metadataBytes,firstFrameMs:timings[0].inputToFrameMs,
      alternateFrameMs:Object.fromEntries(timings.filter(timing=>timing.run==='first').map(timing=>[timing.name,timing.inputToFrameMs])),
      ...(profileLoads ? {timings,retained,fidelity,firstWalkMs} : {}),
      exactReset:true,offlineModelRequests:offlineRequests.length,metadataUpdateVerified:verifyStorageLoss,storageLossDetected:verifyStorageLoss};
  } finally {
    await session?.close();
    if (host?.listening) {
      host.closeAllConnections();
      await new Promise(resolve => host.close(resolve));
    }
    await fs.rm(temp,{recursive:true,force:true,maxRetries:5});
  }
}

module.exports = { verifyOfflineAppearance };
