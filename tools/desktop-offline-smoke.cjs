const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {createHash,X509Certificate} = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright');
const {torsoBody,verifyOfflineAppearance,verifyHostedSavedLook,readWebGlFrame} = require('./appearance-offline.cjs');

async function run() {
  const [, , option, binary, ...extra] = process.argv;
  assert.ok(!option || (option === '--executable' && binary && !extra.length),
    'Usage: node tools/desktop-offline-smoke.cjs [--executable <packaged executable>]');
  const executablePath = binary && path.resolve(binary);
  if (executablePath) await fs.access(executablePath);
  const localArgs = process.platform === 'linux' && !process.env.DISPLAY
    ? ['--headless','--ozone-platform=headless'] : [];
  const launchApp = async ({profile, cert, args, phase, temp, equipmentCert}) => {
    const netLog = path.join(temp,phase + '-netlog.json');
    const pins = [cert,equipmentCert].filter(Boolean).map(certificate=>{
      const key = new X509Certificate(certificate).publicKey.export({type:'spki',format:'der'});
      return createHash('sha256').update(key).digest('base64');
    });
    const electron = await _electron.launch({
      executablePath,
      args:[...(executablePath ? [] : ['.']), ...args,...localArgs,
        '--user-data-dir=' + profile,
        '--log-net-log=' + netLog,
        '--ignore-certificate-errors-spki-list=' + pins.join(',')],
      timeout:30000,
    });
    try {
      const page = await electron.firstWindow();
      await page.waitForURL(url => url.protocol === 'file:' && url.pathname.endsWith('/dist/index.html'));
      const desktop = await electron.evaluate(({app,BrowserWindow}) => {
        const {contextIsolation,nodeIntegration,sandbox} = BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences();
        return {electron:process.versions.electron,chromium:process.versions.chrome,packaged:app.isPackaged,
          profile:app.getPath('userData'), contextIsolation,nodeIntegration,sandbox};
      });
      assert.equal(path.resolve(desktop.profile),path.resolve(profile));
      assert.equal(desktop.packaged,Boolean(executablePath));
      assert.equal(desktop.contextIsolation,true);
      assert.equal(desktop.nodeIntegration,false);
      assert.equal(desktop.sandbox,true);
      assert.equal(await page.evaluate(() => typeof globalThis.require),'undefined');
      delete desktop.profile;
      const capturePhoto = async button => {
        const file = path.join(temp,'desktop-photo.png');
        await fs.rm(file,{force:true});
        await electron.evaluate(({BrowserWindow},savePath) => {
          const session = BrowserWindow.getAllWindows()[0].webContents.session;
          session.once('will-download',(_event,item) => {
            item.setSavePath(savePath);
            item.once('done',(_event,state) => {globalThis.acsPhotoDownload = state;});
          });
          globalThis.acsPhotoDownload = null;
        },file);
        await button.click();
        await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('PNG generated'),null,{timeout:60000});
        for (let attempt=0;attempt<100;attempt++) {
          const state = await electron.evaluate(()=>globalThis.acsPhotoDownload);
          if (state) {
            assert.equal(state,'completed');
            return fs.readFile(file);
          }
          await new Promise(resolve=>setTimeout(resolve,100));
        }
        throw new Error('Electron did not finish saving the PNG');
      };
      let urls;
      const readUrls = () => urls ??= fs.readFile(netLog,'utf8').then(json=>JSON.parse(json).events
        .map(event=>event.params?.url).filter(value=>typeof value==='string'));
      return {
        page, desktop, capturePhoto, equippedFrame:readWebGlFrame, pid:electron.process().pid,
        close:()=>electron.close(),
        providerRequests: async url => (await readUrls()).filter(value=>value.startsWith(url+'/')),
        glbRequests: async () => (await readUrls()).filter(value=>/\.glb(?:$|\?)/.test(value)),
      };
    } catch (error) {
      await electron.close();
      throw error;
    }
  };

  const fixture = await fs.mkdtemp(path.join(os.tmpdir(),'acs-desktop-fixture-'));
  try {
    const generateFixture = look => execFileSync(process.execPath,[path.join(__dirname,'appearance-fixture.cjs')],{
      cwd:fixture, env:{...process.env,ACS_ITEM_FIXTURE:'0',ACS_EFFECT_FIXTURE:'0',ACS_LOOK_FIXTURE:look?'1':'0'}, stdio:'inherit',
    });
    generateFixture(false);
    const assetsDir = path.join(fixture,'public','assets');
    const {races:[race]} = JSON.parse(await fs.readFile(path.join(assetsDir,'manifest.json'),'utf8'));
    const result = await verifyOfflineAppearance(race,race.bodies[0],{width:1280,height:850},{
      launchApp,assetsDir,verifyStorageLoss:true,verifyPhotos:true,
    });
    console.log(JSON.stringify({fixture:'synthetic',...result}));
    if (executablePath) {
      generateFixture(true);
      const {races:[dressedRace]}=JSON.parse(await fs.readFile(path.join(assetsDir,'manifest.json'),'utf8'));
      const hosted=JSON.parse(await fs.readFile(path.join(assetsDir,'fixture-hosted-look.json'),'utf8'));
      const savedLook=await verifyHostedSavedLook(dressedRace,dressedRace.bodies[0],{...hosted,assetsDir,launchApp,
        viewport:{width:1280,height:850}});
      console.log(JSON.stringify({fixture:'synthetic-hosted-saved-look',...savedLook}));
      const paired=await verifyHostedSavedLook(dressedRace,dressedRace.bodies[0],{
        ...hosted,assetsDir,launchApp,exerciseRepair:true,viewport:{width:1280,height:850}});
      console.log(JSON.stringify({fixture:'synthetic-asymmetric-three-slot',...paired}));
      const fitted=await verifyHostedSavedLook(dressedRace,torsoBody(dressedRace.bodies[0]),{
        ...hosted,assetsDir,launchApp,exerciseRepair:true,garment:true,viewport:{width:1280,height:850}});
      console.log(JSON.stringify({fixture:'synthetic-skinned-four-slot',...fitted}));
      const covered=await verifyHostedSavedLook(dressedRace,torsoBody(dressedRace.bodies[0],'covered'),{
        ...hosted,assetsDir,launchApp,exerciseRepair:true,garment:true,coverage:true,transparent:true,multiBody:true,viewport:{width:1280,height:850}});
      console.log(JSON.stringify({fixture:'synthetic-covered-four-slot',...covered}));
    }
  } finally {
    await fs.rm(fixture,{recursive:true,force:true,maxRetries:5});
  }
}

run().catch(error => {console.error(error);process.exitCode=1;});
