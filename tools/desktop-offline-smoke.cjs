const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {createHash,X509Certificate} = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright');
const {verifyOfflineAppearance} = require('./appearance-offline.cjs');

async function run() {
  const [, , option, binary, ...extra] = process.argv;
  assert.ok(!option || (option === '--executable' && binary && !extra.length),
    'Usage: node tools/desktop-offline-smoke.cjs [--executable <packaged executable>]');
  const executablePath = binary && path.resolve(binary);
  if (executablePath) await fs.access(executablePath);
  const localArgs = process.platform === 'linux' && !process.env.DISPLAY
    ? ['--headless','--ozone-platform=headless'] : [];
  const launchDesktop = async ({profile, cert, args, phase, temp}) => {
    const netLog = path.join(temp,phase + '-netlog.json');
    const key = new X509Certificate(cert).publicKey.export({type:'spki',format:'der'});
    const pin = createHash('sha256').update(key).digest('base64');
    const electron = await _electron.launch({
      executablePath,
      args:[...(executablePath ? [] : ['.']), ...args,...localArgs,
        '--user-data-dir=' + profile,
        '--log-net-log=' + netLog,
        '--ignore-certificate-errors-spki-list=' + pin],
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
      return {
        page, desktop, pid:electron.process().pid,
        close:()=>electron.close(),
        providerRequests: async url => {
          const log = JSON.parse(await fs.readFile(netLog,'utf8'));
          return log.events.map(event => event.params?.url).filter(value => typeof value === 'string' && value.startsWith(url+'/'));
        },
      };
    } catch (error) {
      await electron.close();
      throw error;
    }
  };

  const fixture = await fs.mkdtemp(path.join(os.tmpdir(),'acs-desktop-fixture-'));
  try {
    execFileSync(process.execPath,[path.join(__dirname,'appearance-fixture.cjs')],{
      cwd:fixture, env:{...process.env,ACS_ITEM_FIXTURE:'0',ACS_EFFECT_FIXTURE:'0'}, stdio:'inherit',
    });
    const assetsDir = path.join(fixture,'public','assets');
    const {races:[race]} = JSON.parse(await fs.readFile(path.join(assetsDir,'manifest.json'),'utf8'));
    const result = await verifyOfflineAppearance(race,race.bodies[0],{width:1280,height:850},{
      launchDesktop,assetsDir,verifyStorageLoss:true,
    });
    console.log(JSON.stringify({fixture:'synthetic',...result}));
  } finally {
    await fs.rm(fixture,{recursive:true,force:true,maxRetries:5});
  }
}

run().catch(error => {console.error(error);process.exitCode=1;});
