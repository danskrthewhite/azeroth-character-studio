const assert = require('node:assert/strict');
const {execFile,execFileSync,spawnSync} = require('node:child_process');
const {createHash,X509Certificate} = require('node:crypto');
const fs = require('node:fs/promises');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const {promisify} = require('node:util');
const { _android } = require('playwright');
const {verifyOfflineAppearance} = require('./appearance-offline.cjs');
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
  assert.ok(api > 0);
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
  let port;
  let probe;
  const attempts = [];
  let previousFlags = null;
  let flagWritten = false;
  const forceStop = async () => {
    await adb('shell','am','force-stop',appId);
    const pid = spawnSync('adb',['-s',device.serial(),'shell','pidof',appId],{encoding:'utf8',timeout:5000});
    assert.equal(pid.status,1,'Force-stop must end the installed app process');
    assert.equal(pid.stdout.trim(),'');
  };
  const launchApp = async ({cert,phase,temp,hostUrl}) => {
    if (phase === 'online') {
      port = new URL(hostUrl).port;
      await adb('reverse','tcp:' + port,'tcp:' + port);
      previousFlags = await adb('shell','cat',flagsPath).catch(() => null);
      const key = new X509Certificate(cert).publicKey.export({type:'spki',format:'der'});
      const pin = createHash('sha256').update(key).digest('base64');
      const flags = path.join(temp,'webview-command-line');
      await fs.writeFile(flags,'webview --ignore-certificate-errors-spki-list=' + pin + '\n');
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
        await adb('shell','uiautomator','dump',dump);
        try {
          const hierarchy = await adb('shell','cat',dump);
          const webView = hierarchy.match(/<node [^>]*class="android\.webkit\.WebView"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
          assert.ok(webView,'Expected native WebView bounds in the Android hierarchy');
          viewOrigin = {x:Number(webView[1]),y:Number(webView[2])};
        } finally {
          await adb('shell','rm','-f',dump);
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
    const frameDigest = canvas => canvas.evaluate(async element => {
      // Read the same drawing buffer submitted by the app's animation loop,
      // before Android composites the WebView and its transient UI surfaces.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const gl = element.getContext('webgl2');
      const {drawingBufferWidth:width,drawingBufferHeight:height} = gl;
      const pixels = new Uint8Array(width*height*4);
      gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',pixels));
      let redPixels = 0;
      for (let i=0;i<pixels.length;i+=4) {
        if (pixels[i+3] && pixels[i] > 45 && pixels[i] > Math.max(pixels[i+1],pixels[i+2])*2) redPixels++;
      }
      return {width,height,redPixels,sha256:Array.from(digest,byte=>byte.toString(16).padStart(2,'0')).join('')};
    });
    const capturePhoto = async (button,[width,height]) => {
      await button.click();
      const suffix = '-' + width + 'x' + height + '.png';
      for (let attempt=0;attempt<100;attempt++) {
        const files = await adb('shell','run-as',appId,'ls','cache');
        const name = files.split('\n').find(file=>file.endsWith(suffix));
        if (name) {
          const activities = await adb('shell','dumpsys','activity','activities');
          if (/ResumedActivity:.*(?:ChooserActivity|ResolverActivity)/i.test(activities)) {
            const {stdout:png} = await runProcess('adb',['-s',device.serial(),'exec-out','run-as',appId,'cat','cache/'+name],
              {encoding:'buffer',maxBuffer:24*1024*1024,timeout:30000});
            await adb('shell','input','keyevent','4');
            return png;
          }
        }
        await new Promise(resolve=>setTimeout(resolve,250));
      }
      throw new Error('Android did not create the PNG and open the share sheet');
    };
    return {
      page,android,pid:webView.pid(),close:forceStop,capture,frameDigest,capturePhoto,
      ...(phase === 'offline' ? {providerRequests:()=>attempts.slice()} : {}),
    };
  };
  const afterProviderStop = async () => {
    // The TLS server is down. Count attempts from before launch without serving
    // either TLS or HTTP. The emulator's existing reverse mapping stays in place.
    probe = net.createServer(socket => {
      attempts.push('Offline provider TCP connection');
      socket.destroy();
    });
    await new Promise((resolve,reject) => probe.once('error',reject).listen(Number(port),'127.0.0.1',resolve));
    await adb('shell',"printf x | nc -w 2 127.0.0.1 " + port).catch(() => {});
    assert.equal(attempts.length,1,'Emulator-to-provider connection counter must detect a positive control');
    attempts.length = 0;
  };
  try {
    execFileSync(process.execPath,[path.join(__dirname,'appearance-fixture.cjs')],{
      cwd:fixture,env:{...process.env,ACS_ITEM_FIXTURE:'0',ACS_EFFECT_FIXTURE:'0'},stdio:'inherit',
    });
    const assetsDir = path.join(fixture,'public','assets');
    const {races:[race]} = JSON.parse(await fs.readFile(path.join(assetsDir,'manifest.json'),'utf8'));
    const result = await verifyOfflineAppearance(race,race.bodies[0],null,{
      launchApp,afterProviderStop,assetsDir,verifyStorageLoss:true,verifyPhotos:true,
    });
    result.android.webView = result.browser.match(/Chrome\/([\d.]+)/)?.[1];
    assert.ok(result.android.webView,'Expected a WebView version in the APK user agent');
    console.log(JSON.stringify({fixture:'synthetic',environment:'android-emulator',...result}));
  } finally {
    try {
      await forceStop();
      if (port) await adb('reverse','--remove','tcp:' + port);
      if (flagWritten) {
        if (previousFlags === null) await adb('shell','rm','-f',flagsPath);
        else {
          const savedFlags = path.join(fixture,'original-webview-command-line');
          await fs.writeFile(savedFlags,previousFlags+'\n');
          await adb('push',savedFlags,flagsPath);
        }
      }
    } finally {
      if (probe) await new Promise(resolve => probe.close(resolve));
      await device.close();
      await fs.rm(fixture,{recursive:true,force:true});
    }
  }
}

run(process.argv[2]).catch(error=>{console.error(error);process.exitCode=1;});
