const assert = require('node:assert/strict');
const {execFile,execFileSync,spawnSync} = require('node:child_process');
const {createHash,X509Certificate} = require('node:crypto');
const fs = require('node:fs/promises');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const {promisify} = require('node:util');
const { _android } = require('playwright');
const {torsoBody,verifyOfflineAppearance,verifyHostedSavedLook,readWebGlFrame} = require('./appearance-offline.cjs');
const {appId} = require('../capacitor.config.json');

const runProcess = promisify(execFile);
const flagsPath = '/data/local/tmp/webview-command-line';

async function run(apk) {
  assert.ok(apk,'Usage: node tools/android-offline-smoke.cjs <debug APK>');
  const apkPath = path.resolve(apk);
  const apkSha256 = createHash('sha256').update(await fs.readFile(apkPath)).digest('hex');
  const devices = await _android.devices();
  assert.equal(devices.length,1,'Run against a single disposable emulator');
  const [device] = devices;
  const adb = async (...args) => (await runProcess('adb',['-s',device.serial(),...args],{timeout:30000})).stdout.trim();
  assert.match(device.serial(),/^emulator-/);
  const api = Number(await adb('shell','getprop','ro.build.version.sdk'));
  assert.equal(api,34);
  assert.match(await adb('shell','getprop','ro.build.type'),/^(userdebug|eng)$/,
    'Fixture certificate pinning requires a debuggable emulator image');
  const apkInstall = await adb('install',apkPath);
  assert.match(apkInstall,/Success/);
  const installedPath = await adb('shell','pm','path',appId);
  const installedApk = installedPath.split('\n').find(line=>line.endsWith('/base.apk'))?.slice('package:'.length);
  assert.ok(installedApk,'Expected an installed base APK');
  assert.equal((await adb('shell','sha256sum',installedApk)).split(/\s+/)[0],apkSha256);
  const android = {api,device:device.model(),apkSha256,package:appId};
  const fixture = await fs.mkdtemp(path.join(os.tmpdir(),'acs-android-fixture-'));
  const providers = new Map();
  let previousFlags = null;
  let flagWritten = false;
  const forceStop = async () => {
    await adb('shell','am','force-stop',appId);
    const pid = spawnSync('adb',['-s',device.serial(),'shell','pidof',appId],{encoding:'utf8',timeout:5000});
    assert.equal(pid.status,1,'Force-stop must end the installed app process');
    assert.equal(pid.stdout.trim(),'');
  };
  const launchApp = async ({cert,phase,temp,hostUrl,equipmentProvider,equipmentCert}) => {
    if (phase === 'online') {
      for (const origin of [hostUrl,equipmentProvider].filter(Boolean)) {
        const port = new URL(origin).port;
        await adb('reverse','tcp:' + port,'tcp:' + port);
        providers.set(origin,{port,attempts:[],probe:null});
      }
      if (!flagWritten) previousFlags = await adb('shell','cat',flagsPath).catch(() => null);
      const pins = [cert,equipmentCert].filter(Boolean).map(certificate=>{
        const key = new X509Certificate(certificate).publicKey.export({type:'spki',format:'der'});
        return createHash('sha256').update(key).digest('base64');
      });
      const flags = path.join(temp,'webview-command-line');
      await fs.writeFile(flags,'webview --ignore-certificate-errors-spki-list=' + pins.join(',') + '\n');
      flagWritten = true;
      await adb('push',flags,flagsPath);
      await forceStop();
    }
    const start = await adb('shell','am','start','-W','-n',appId + '/.MainActivity');
    assert.match(start,/Status: ok/);
    const webView = await device.webView({pkg:appId},{timeout:20000});
    const page = await webView.page();
    await page.waitForURL(url => url.protocol === 'https:' && url.hostname === 'localhost');
    let viewOrigin;
    const capture = async canvas => {
      // Capture the Android compositor rather than an offscreen WebView surface.
      await canvas.evaluate(() => window.scrollTo(0,0));
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      if (!viewOrigin) {
        const dump = '/data/local/tmp/acs-offline-window.xml';
        // Only retry discovery. Never retry a failed screenshot or pixel assertion.
        for(let attempt=1;attempt<=4 && !viewOrigin;attempt++){
          try {
            await adb('shell','uiautomator','dump',dump);
            const hierarchy=await adb('shell','cat',dump);
            const match=hierarchy.match(/<node [^>]*class="android\.webkit\.WebView"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
            if(!match || Number(match[3])<=Number(match[1]) || Number(match[4])<=Number(match[2]))
              throw Error('Missing or empty WebView bounds; hierarchy bytes='+hierarchy.length);
            viewOrigin={x:Number(match[1]),y:Number(match[2])};
          } catch(error) {
            console.warn('WebView bounds lookup',phase,attempt,'of 4:',error.message);
            if(attempt===4)throw error;
            await new Promise(resolve=>setTimeout(resolve,500));
          } finally {
            await adb('shell','rm','-f',dump);
          }
        }
      }
      const rect = await canvas.evaluate(element => {
        const {x,y,width,height} = element.getBoundingClientRect();
        const scale = devicePixelRatio;
        return {x:Math.round(x*scale),y:Math.round(y*scale),width:Math.round(width*scale),height:Math.round(height*scale)};
      });
      const screen = await device.screenshot();
      const clipped = await page.evaluate(async ({png,rect}) => {
        const encoded = Uint8Array.from(atob(png),char=>char.charCodeAt(0));
        const image = await createImageBitmap(new Blob([encoded],{type:'image/png'}));
        const {x,y,width,height} = rect;
        if (x < 0 || y < 0 || x + width > image.width || y + height > image.height) {
          throw new Error('Canvas exceeds the native screenshot: ' + JSON.stringify({rect,screen:[image.width,image.height]}));
        }
        const output = new OffscreenCanvas(width,height);
        output.getContext('2d').drawImage(image,x,y,width,height,0,0,width,height);
        image.close();
        const pngBlob = await output.convertToBlob({type:'image/png'});
        return new Promise((resolve,reject) => {
          const reader = new FileReader();
          reader.onerror = reject;
          reader.onload = () => resolve(reader.result.split(',')[1]);
          reader.readAsDataURL(pngBlob);
        });
      },{png:screen.toString('base64'),rect:{...rect,x:rect.x+viewOrigin.x,y:rect.y+viewOrigin.y}});
      return Buffer.from(clipped,'base64');
    };
    const capturePhoto = async (button,[width,height]) => {
      await button.click();
      const suffix = '-' + width + 'x' + height + '.png';
      for (let attempt=0;attempt<100;attempt++) {
        const files = await adb('shell','run-as',appId,'ls','cache');
        const name = files.split('\n').find(file=>/^[\w-]+\.png$/i.test(file) && file.endsWith(suffix));
        if (name) {
          const activities = await adb('shell','dumpsys','activity','activities');
          if (/ResumedActivity:.*(?:ChooserActivity|ResolverActivity)/i.test(activities)) {
            const {stdout:png} = await runProcess('adb',['-s',device.serial(),'exec-out','run-as',appId,'cat','cache/'+name],
              {encoding:'buffer',maxBuffer:24*1024*1024,timeout:30000});
            await adb('shell','input','keyevent','4');
            await page.waitForFunction(()=>!document.querySelector('#studio-shot').disabled);
            // The shown and hidden captures can have the same generated name.
            await adb('shell','run-as',appId,'rm','cache/'+name);
            return png;
          }
        }
        await new Promise(resolve=>setTimeout(resolve,250));
      }
      throw new Error('Android did not create the PNG and open the share sheet');
    };
    return {
      page,android,pid:webView.pid(),close:forceStop,capture,frameDigest:readWebGlFrame,capturePhoto,
      ...(phase === 'offline' ? {providerRequests:origin=>providers.get(origin).attempts.slice()} : {}),
    };
  };
  const afterProviderStop = async (...origins) => {
    // Listen before launch so even a failed startup request is counted.
    for (const origin of origins) {
      const fixtureProvider = providers.get(origin);
      const {port,attempts} = fixtureProvider;
      const probe = net.createServer(socket => {
        attempts.push('Offline provider TCP connection');
        socket.destroy();
      });
      fixtureProvider.probe = probe;
      await new Promise((resolve,reject) => probe.once('error',reject).listen(Number(port),'127.0.0.1',resolve));
      await adb('shell','printf x | nc -w 2 127.0.0.1 '+port).catch(()=>{});
      assert.equal(attempts.length,1,'Emulator-to-provider connection counter must detect a positive control for '+origin);
      attempts.length=0;
    }
  };
  const cleanProviders = async () => {
    for (const {port,probe} of providers.values()) {
      if (probe?.listening) await new Promise(resolve=>probe.close(resolve));
      await adb('reverse','--remove','tcp:'+port);
    }
    providers.clear();
  };
  const generateFixture = look => execFileSync(process.execPath,[path.join(__dirname,'appearance-fixture.cjs')],{
    cwd:fixture,env:{...process.env,ACS_ITEM_FIXTURE:'0',ACS_EFFECT_FIXTURE:'0',ACS_LOOK_FIXTURE:look?'1':'0'},stdio:'inherit',
  });
  const printResult = (fixture,result) => {
    result.android.webView = result.browser.match(/Chrome\/([\d.]+)/)?.[1];
    assert.ok(result.android.webView,'Expected a WebView version in the APK user agent');
    console.log(JSON.stringify({fixture,environment:'android-emulator',...result}));
  };
  try {
    generateFixture(false);
    const assetsDir = path.join(fixture,'public','assets');
    const {races:[race]} = JSON.parse(await fs.readFile(path.join(assetsDir,'manifest.json'),'utf8'));
    const result = await verifyOfflineAppearance(race,race.bodies[0],null,{
      launchApp,afterProviderStop,assetsDir,verifyStorageLoss:true,verifyPhotos:true,
    });
    printResult('synthetic',result);
    await cleanProviders();
    // Start the second scenario with only the dressed fixture installed.
    assert.equal(await adb('shell','pm','clear',appId),'Success');
    generateFixture(true);
    const {races:[dressedRace]}=JSON.parse(await fs.readFile(path.join(assetsDir,'manifest.json'),'utf8'));
    const hosted=JSON.parse(await fs.readFile(path.join(assetsDir,'fixture-hosted-look.json'),'utf8'));
    const savedLook=await verifyHostedSavedLook(dressedRace,dressedRace.bodies[0],{
      ...hosted,assetsDir,launchApp,afterProviderStop,
    });
    printResult('synthetic-hosted-saved-look',savedLook);
    await cleanProviders();
    assert.equal(await adb('shell','pm','clear',appId),'Success');
    const paired=await verifyHostedSavedLook(dressedRace,dressedRace.bodies[0],{
      ...hosted,assetsDir,launchApp,afterProviderStop,exerciseRepair:true,
    });
    printResult('synthetic-asymmetric-three-slot',paired);
    await cleanProviders();
    assert.equal(await adb('shell','pm','clear',appId),'Success');
    const fitted=await verifyHostedSavedLook(dressedRace,torsoBody(dressedRace.bodies[0]),{
      ...hosted,assetsDir,launchApp,afterProviderStop,exerciseRepair:true,garment:true,
    });
    printResult('synthetic-skinned-four-slot',fitted);
    await cleanProviders();
    assert.equal(await adb('shell','pm','clear',appId),'Success');
    const covered=await verifyHostedSavedLook(dressedRace,torsoBody(dressedRace.bodies[0],'covered'),{
      ...hosted,assetsDir,launchApp,afterProviderStop,exerciseRepair:true,garment:true,coverage:true,transparent:true,
    });
    printResult('synthetic-covered-four-slot',covered);
  } catch (error) {
    const logs = await adb('logcat','-d','-t','300','AndroidRuntime:E','chromium:E','DEBUG:E','libc:F','*:S').catch(()=>null);
    if (logs) console.error(logs);
    throw error;
  } finally {
    try {
      await forceStop();
      await cleanProviders();
      if (flagWritten) {
        if (previousFlags === null) await adb('shell','rm','-f',flagsPath);
        else {
          const savedFlags = path.join(fixture,'original-webview-command-line');
          await fs.writeFile(savedFlags,previousFlags+'\n');
          await adb('push',savedFlags,flagsPath);
        }
      }
    } finally {
      await device.close();
      await fs.rm(fixture,{recursive:true,force:true});
    }
  }
}

run(process.argv[2]).catch(error=>{console.error(error);process.exitCode=1;});
