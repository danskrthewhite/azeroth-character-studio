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
  let pass,scenario,phaseName,lastFrame,locator;
  const trace=(stage,detail={})=>console.log(JSON.stringify({
    at:new Date().toISOString(),pass,scenario,phase:phaseName,stage,...detail,
  }));
  // Only emit diagnostic categories and numeric summaries, never arbitrary
  // page text, command lines, provider URLs, asset buffers or logcat lines.
  const signals=text=>[...new Set(text.match(/OutOfMemoryError|low memory|oom_kill|SIG(?:SEGV|ABRT|KILL|BUS)|Fatal signal|crash|context lost|webgl|renderer|gfxstream|EGL_[A-Z_]+|GL_OUT_OF_MEMORY|GPU process|sandboxed_process|net::ERR_[A-Z_]+|[A-Za-z]+Error|ANR in|timeout|target closed|page closed/gi)??[])];
  const snapshot=async stage=>{
    const read=(...args)=>adb(...args).catch(()=>'');
    const [pid,memory,system,logs]=await Promise.all([
      read('shell','pidof',appId),read('shell','dumpsys','meminfo',appId),read('shell','cat','/proc/meminfo'),
      read('logcat','-d','-t','400','AndroidRuntime:E','chromium:W','DEBUG:E','libc:F','gfxstream:W',
        'EGL_emulation:W','ActivityManager:W','lmkd:I','*:S'),
    ]);
    trace(stage,{pid,webviews:device.webViews().filter(w=>w.pkg()===appId).map(w=>w.pid()),locator,lastFrame,
      memory:memory.match(/(?:TOTAL PSS|TOTAL RSS|Native Heap|Graphics):\s*\d+/g),
      availableKB:system.match(/MemAvailable:\s*(\d+)/)?.[1],logcat:signals(logs)});
  };
  device.on('webview',view=>{
    if(view.pkg()!==appId)return;
    const webViewPid=view.pid();
    trace('webview-added',{webViewPid});
    view.once('close',()=>trace('webview-removed',{webViewPid}));
  });
  const forceStop = async () => {
    await adb('shell','am','force-stop',appId);
    const pid = spawnSync('adb',['-s',device.serial(),'shell','pidof',appId],{encoding:'utf8',timeout:5000});
    assert.equal(pid.status,1,'Force-stop must end the installed app process');
    assert.equal(pid.stdout.trim(),'');
  };
  const launchApp = async ({cert,phase,temp,hostUrl,equipmentProvider,equipmentCert}) => {
    phaseName=phase;
    locator=lastFrame=null;
    await snapshot('before-launch');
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
    trace('app-started',{pid:await adb('shell','pidof',appId)});
    const webView = await device.webView({pkg:appId},{timeout:20000});
    const page = await webView.page();
    page.on('crash',()=>trace('renderer-crash',{locator,lastFrame}));
    page.on('close',()=>trace('page-closed',{locator,lastFrame}));
    page.on('pageerror',error=>trace('page-error',{signals:signals(error.message)}));
    page.on('console',message=>{
      const match=/^ACS_STAGE (click|change|webglcontextlost|webglcontextrestored) ([\w.#-]{1,80})$/.exec(message.text());
      if(match){
        locator=match[2];
        trace(match[1],{locator});
      }else if(message.type()==='error')trace('console-error',{signals:signals(message.text())});
    });
    await page.waitForURL(url => url.protocol === 'https:' && url.hostname === 'localhost');
    const url=new URL(page.url()).origin;
    try {
      const cdp=await page.context().newCDPSession(page);
      const {targetInfo}=await cdp.send('Target.getTargetInfo');
      const target=targetInfo.targetId;
      trace('target-attached',{target,url,webViewPid:webView.pid()});
      cdp.on('Inspector.targetCrashed',()=>trace('target-crash',{target,locator,lastFrame}));
      await cdp.send('Inspector.enable');
    } catch (error) {
      trace('target-diagnostics-unavailable',{url,webViewPid:webView.pid(),signals:signals(error.message)});
    }
    await page.evaluate(()=>{
      for(const type of ['click','change','webglcontextlost','webglcontextrestored']){
        document.addEventListener(type,event=>{
          const el=event.target;
          console.debug('ACS_STAGE '+type+' '+(el.id?'#'+el.id:el.localName+'.'+(el.classList?.[0]??'')));
        },true);
      }
    });
    await snapshot('target-ready');
    const frameDigest=async canvas=>{
      const frame=await readWebGlFrame(canvas);
      lastFrame={at:new Date().toISOString(),sha256:frame.sha256};
      return frame;
    };
    const close=async()=>{
      await snapshot('before-force-stop');
      await forceStop();
    };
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
      const frame=Buffer.from(clipped,'base64');
      lastFrame={at:new Date().toISOString(),sha256:createHash('sha256').update(frame).digest('hex')};
      return frame;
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
      page,android,pid:webView.pid(),close,capture,frameDigest,capturePhoto,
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
  const cases=[
    ['synthetic',null],
    ['synthetic-hosted-saved-look',{}],
    ['synthetic-asymmetric-three-slot',{exerciseRepair:true}],
    ['synthetic-skinned-four-slot',{exerciseRepair:true,garment:true}],
    ['synthetic-covered-four-slot',{exerciseRepair:true,garment:true,coverage:true,transparent:true,multiBody:true}],
  ];
  try {
    trace('apk-verified',{apkSha256,api});
    const assetsDir=path.join(fixture,'public','assets');
    // Keep the installed binary and emulator. Each scenario starts with clean data.
    for(pass=1;pass<=2;pass++){
      for(const [name,options] of cases){
        scenario=name;
        phaseName='setup';
        trace('case-start');
        assert.equal(await adb('shell','pm','clear',appId),'Success');
        generateFixture(Boolean(options));
        const {races:[race]}=JSON.parse(await fs.readFile(path.join(assetsDir,'manifest.json'),'utf8'));
        const body=race.bodies[0];
        const config={launchApp,afterProviderStop,assetsDir};
        const result=options
          ? await verifyHostedSavedLook(race,options.garment?torsoBody(body,options.coverage?'covered':'torso'):body,{
            ...JSON.parse(await fs.readFile(path.join(assetsDir,'fixture-hosted-look.json'),'utf8')),...config,...options,
          })
          : await verifyOfflineAppearance(race,body,null,{...config,verifyStorageLoss:true,verifyPhotos:true});
        result.android.webView=result.browser.match(/Chrome\/([\d.]+)/)?.[1];
        assert.ok(result.android.webView,'Expected a WebView version in the APK user agent');
        console.log(JSON.stringify({pass,fixture:name,environment:'android-emulator',...result}));
        await cleanProviders();
        await snapshot('case-complete');
      }
      trace('suite-complete',{apkSha256});
    }
  } catch (error) {
    await snapshot('failure');
    trace('failed-operation',{operation:error.message.match(/^[\w.]+(?=:)/)?.[0],
      selectors:error.message.match(/[#.][a-z][\w-]{2,40}/gi)?.slice(0,6),signals:signals(error.message)});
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

run(process.argv[2]).catch(error=>{
  const frames=error.stack?.match(/[\w-]+\.cjs:\d+:\d+/g);
  const reason=error.message.split('\n')[0].replace(/\S*(?:https?:|data:|blob:|file:|token=)\S*/gi,'[redacted]').slice(0,200);
  console.error(JSON.stringify({at:new Date().toISOString(),error:error.name,reason,frames}));
  process.exitCode=1;
});
