const { verifyOfflineAppearance, downloadStudioPng, decodePhotoPixels, verifyHostedSavedLook } = require('../appearance-offline.cjs');
const { chromium } = require('playwright');
const fs = require('node:fs/promises');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');

async function customizationFrameState(page) {
  return page.evaluate(() => {
    const {view,player,displayedPlayable,model} = window.readCustomizationProbe();
    const canvas = view.renderer.domElement;
    const rect = canvas.getBoundingClientRect();
    const {camera} = view;
    const bones = [];
    model.traverse(node => { if (node.isBone) bones.push(...node.matrixWorld.elements); });
    return {displayedPlayable,clip:player.action.getClip().name,time:player.time,playing:player.playing,
      camera:{world:camera.matrixWorld.toArray(),projection:camera.projectionMatrix.toArray(),
        target:view.controls.target.toArray()},
      canvas:{width:canvas.width,height:canvas.height,rect:rect.toJSON(),dpr:window.devicePixelRatio},
      frame:view.renderer.info.render.frame,bones};
  });
}

async function compareCustomizationPixels(page, baseline, restored) {
  return page.evaluate(async ([first,second]) => {
    async function read(base64) {
      const image = await createImageBitmap(await (await fetch('data:image/png;base64,'+base64)).blob());
      const canvas = new OffscreenCanvas(image.width,image.height);
      const context = canvas.getContext('2d',{willReadFrequently:true});
      context.drawImage(image,0,0);
      return context.getImageData(0,0,canvas.width,canvas.height);
    }
    const [a,b] = await Promise.all([read(first),read(second)]);
    if (a.width!==b.width || a.height!==b.height) return {sizeChanged:true,first:[a.width,a.height],second:[b.width,b.height]};
    let count=0,minX=a.width,minY=a.height,maxX=-1,maxY=-1,maxChannelDelta=0;
    for (let i=0;i<a.data.length;i+=4) {
      const delta = Math.max(...[0,1,2,3].map(channel=>Math.abs(a.data[i+channel]-b.data[i+channel])));
      if (!delta) continue;
      const x=(i/4)%a.width,y=Math.floor(i/4/a.width);
      count++;
      minX=Math.min(minX,x); minY=Math.min(minY,y);
      maxX=Math.max(maxX,x); maxY=Math.max(maxY,y);
      maxChannelDelta=Math.max(maxChannelDelta,delta);
    }
    return {count,bounds:count?[minX,minY,maxX,maxY]:null,maxChannelDelta};
  },[baseline.toString('base64'),restored.toString('base64')]);
}

function summarizeRestores(samples) {
  const values = samples.map(sample => sample.displayMs).sort((a,b) => a-b);
  const mid = Math.floor(values.length/2);
  return {medianMs:(values[mid]+values[values.length-1-mid])/2,worstMs:values.at(-1)};
}

async function retainedResources(page, cdp) {
  await cdp.send('HeapProfiler.collectGarbage');
  const {usedSize,backingStorageSize} = await cdp.send('Runtime.getHeapUsage');
  const renderer = await page.evaluate(() => {
    const {info} = window.readCustomizationProbe().view.renderer;
    return {...info.memory,programs:info.programs.length};
  });
  return {heap:usedSize,backing:backingStorageSize,renderer};
}

async function verifySavedSwitches(browser, race, result, profile, baseline = false) {
  const page = await browser.newPage({viewport:{width:1200,height:800}});
  const cdp = profile && await page.context().newCDPSession(page);
  await page.addInitScript(baseline => {
    window.disableLookReuse = baseline;
    window.reportModelLoad = sample => {
      const timing = window.lastModelLoad = sample;
      requestAnimationFrame(() => requestAnimationFrame(() => { timing.displayedAt = performance.now(); }));
    };
  },baseline);
  const measurement = async click => {
    await page.waitForFunction(() => window.lastModelLoad?.displayedAt);
    const {startedAt,bytesAt,parsedAt,readyAt,displayedAt,reused,decodedCost,budget,idleCost} = await page.evaluate(() => window.lastModelLoad);
    const input = click ?? startedAt;
    assert.ok(startedAt >= input,'Expected a new model load for this restore');
    return {inputMs:Math.round(startedAt-input),cacheAndVerifyMs:Math.round(bytesAt-startedAt),
      parseMs:Math.round(parsedAt-bytesAt),scenePoseMs:Math.round(readyAt-parsedAt),
      presentationMs:Math.round(displayedAt-readyAt),displayMs:Math.round(displayedAt-input),reused:!!reused,decodedCost,budget,idleCost};
  };
  const modelRequests = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname.endsWith('.glb')) modelRequests.push(request.url());
  });
  const bodyInput = page.locator('#body');
  const appearanceInput = page.locator('#appearance');
  const clipInput = page.locator('#clip');
  const choiceInput = optionId => page.locator('#native-options select[data-option-id="'+optionId+'"]');
  const settle = () => page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())))));
  const editorCamera = () => page.evaluate(() => {
    const {view:{camera,controls}} = window.readCustomizationProbe();
    return {position:camera.position.toArray(),target:controls.target.toArray(),
      distance:camera.position.distanceTo(controls.target),aspect:camera.aspect,fov:camera.fov};
  });
  const capture = async camera => {
    if (!camera) {
      await page.locator('#view-reset').evaluate(button => button.click());
      await settle();
      camera = await page.evaluateHandle(() => window.readCustomizationProbe().view.camera.clone());
    }
    // Only the native-default control comparison uses a fixed camera.
    const png = await page.evaluate(camera => {
      const {view} = window.readCustomizationProbe();
      view.renderer.render(view.scene,camera === 'live' ? view.camera : camera);
      return view.renderer.domElement.toDataURL('image/png').split(',')[1];
    },camera);
    return {camera,pixels:Buffer.from(png,'base64'),state:await customizationFrameState(page)};
  };
  const requireMatch = async (before, after, body, stage) => {
    if (before.pixels.equals(after.pixels)) return;
    const {bones:beforeBones,...baseline} = before.state;
    const {bones:afterBones,...restored} = after.state;
    result.firstMismatch = {body:body.id,stage,baseline,restored,
      bonesEqual:beforeBones.length === afterBones.length && beforeBones.every((bone,index) => bone === afterBones[index]),
      pixels:await compareCustomizationPixels(page,before.pixels,after.pixels)};
    throw new Error(body.id+' '+stage+' did not restore exact pixels');
  };
  const waitForAppearance = async (body, appearance) => {
    const modelName = race.name+' · '+body.name+' · '+appearance.name+' · ';
    await page.waitForFunction(expected => {
      const loaded = window.readCustomizationProbe().displayedPlayable;
      const status = document.querySelector('#status').textContent;
      return status.startsWith('Model load failed:') ||
        (status.startsWith(expected.modelName) && loaded?.source === expected.source &&
         loaded.raceId === expected.raceId && loaded.bodyId === expected.bodyId &&
         loaded.appearanceId === expected.appearanceId);
    }, {modelName,source:race.source,raceId:race.id,bodyId:body.id,appearanceId:appearance.id}, {timeout:180000});
    const status = await page.locator('#status').textContent();
    assert.ok(status.startsWith(modelName),status);
    assert.equal(await page.locator('#race').inputValue(),race.id);
    assert.equal(await bodyInput.inputValue(),body.id);
    assert.equal(await appearanceInput.inputValue(),appearance.id);
    for (const {optionID,choiceID} of appearance.customization) {
      assert.equal(await choiceInput(optionID).inputValue(),String(choiceID),body.id+' option '+optionID);
    }
  };

  try {
    await page.goto('http://127.0.0.1:4173/',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(id => [...document.querySelector('#race').options].some(o => o.value === id),race.id);
    await page.locator('#race').selectOption(race.id);
    await page.addStyleTag({content:'#status, #stage .view-tools { visibility:hidden !important; }'});
    await page.locator('#native-customization summary').click();
    const saved = [];
    for (const body of race.bodies) {
      const [target] = body.customization.targets;
      const original = body.appearances.find(appearance => appearance.id === 'default');
      const alternate = body.appearances.find(appearance => appearance.id === 'variant-1');
      await bodyInput.selectOption(body.id);
      await waitForAppearance(body,original);
      result.firstLoad ??= await measurement();
      const names = await clipInput.locator('option').allTextContents();
      const clip = names.find(name => names.indexOf(name) === names.lastIndexOf(name));
      assert.ok(clip,'Expected a uniquely named native clip that can be saved');
      await clipInput.selectOption({label:clip});
      const defaultFrame = await capture();

      await choiceInput(target.optionID).selectOption(String(target.alternate));
      await waitForAppearance(body,alternate);
      await clipInput.selectOption({label:clip});
      const time = await page.locator('#time').evaluate(input => {
        input.value = String(Number(input.max) * 0.25);
        input.dispatchEvent(new Event('input',{bubbles:true}));
        return window.readCustomizationProbe().player.time;
      });
      await page.locator('#view-reset').evaluate(button => button.click());
      await page.evaluate(direction => {
        const {view} = window.readCustomizationProbe();
        const {camera,controls} = view;
        camera.position.sub(controls.target).applyAxisAngle(camera.up,direction*0.32).add(controls.target);
        controls.update();
        view.zoomBy(direction > 0 ? 0.58 : 0.67);
        view.panBy(direction,2);
      },saved.length ? -1 : 1);
      await settle();
      const alternateFrame = await capture('live');
      const name = race.name+' '+body.name+' probe';
      await page.locator('#name').fill(name);
      await page.locator('#character-save').click();
      assert.equal(await page.locator('#character-status').textContent(),'Character saved locally.');
      saved.push({body,original,alternate,name,clip,time,defaultFrame,alternateFrame,target,savedView:await editorCamera()});
    }

    assert.deepEqual(saved.map(({body}) => body.id),['male','female']);
    const warmRequestCount = modelRequests.length;
    const restore = page.locator('#character-load');
    const timings = result.timings = [];
    result.sourceBuild = saved[0].body.customization.sourceBuild;
    result.race = saved[0].body.customization.race;
    result.comparison = 'live close-up and fixed native default';
    result.frames = saved.map(({alternateFrame}) => createHash('sha256').update(alternateFrame.pixels).digest('hex'));
    assert.notEqual(result.frames[0],result.frames[1],'Close-ups must have distinct pixels');
    const distance = (a,b) => Math.hypot(...a.map((value,index) => value-b[index]));
    const cycles = profile ? 4 : 2;
    result.retained = [];
    result.firstLoadRequests = warmRequestCount;
    for (let index = 0; index < cycles*2; index++) {
      const {body,alternate,name,clip,time,alternateFrame,target,savedView} = saved[index%2];
      const before = await editorCamera();
      await page.locator('#character-library').selectOption({label:name});
      await restore.evaluate(button => button.addEventListener('click',() => {
        button.dataset.probeRestoreStarted = String(performance.now());
      }, {capture:true,once:true}));
      await restore.click();
      await page.waitForFunction(() => document.querySelector('#character-status').textContent === 'Character restored.',
        null,{timeout:180000});
      const startedAt = Number(await restore.getAttribute('data-probe-restore-started'));
      const phases = await measurement(startedAt);
      const restored = await editorCamera();
      await waitForAppearance(body,alternate);
      assert.equal(await clipInput.locator('option:checked').textContent(),clip);
      assert.equal(await page.evaluate(() => window.readCustomizationProbe().player.time),time);
      const evidence = {body:body.id,nativeBody:body.customization.body,option:target.optionID,
        choice:target.alternate,clip,time,...phases,
        camera:{before,savedView,restored,positionError:distance(savedView.position,restored.position),
          targetError:distance(savedView.target,restored.target),distanceError:Math.abs(savedView.distance-restored.distance),
          positionDelta:distance(before.position,restored.position),
          targetDelta:distance(before.target,restored.target)},exactAlternate:false};
      timings.push(evidence);
      assert.ok(Math.max(evidence.camera.positionError,evidence.camera.targetError,evidence.camera.distanceError,
        Math.abs(savedView.aspect-restored.aspect),Math.abs(savedView.fov-restored.fov)) < 1e-6,'Live camera error');
      await requireMatch(alternateFrame,await capture('live'),body,'live saved alternate');
      evidence.exactAlternate = true;
      if (profile && index%2 === 1) result.retained.push(await retainedResources(page,cdp));
    }
    if (profile && !baseline) {
      // The parked Male scene must not bypass a missing verified response.
      const [other,current] = saved;
      const library = page.locator('#character-library');
      await library.selectOption({label:other.name});
      await restore.evaluate(async button => {
        const fetch = window.fetch;
        const match = Cache.prototype.match;
        try {
          Cache.prototype.match = async () => undefined;
          window.fetch = async () => new Response(null,{status:503});
          await button.onclick();
        } finally {
          window.fetch = fetch;
          Cache.prototype.match = match;
        }
      });
      assert.match(await page.locator('#character-status').textContent(),/Saved model unavailable.*503/);
      await requireMatch(current.alternateFrame,await capture(current.alternateFrame.camera),current.body,'failed switch');
      // Release a genuine SHA result only after the superseding restore settles.
      await restore.evaluate(button => {
        const digest = crypto.subtle.digest.bind(crypto.subtle);
        crypto.subtle.digest = async (...args) => {
          delete crypto.subtle.digest;
          const hash = await digest(...args);
          await new Promise(resolve => { window.releaseHash = resolve; });
          return hash;
        };
        window.pendingRestore = button.onclick();
      });
      await page.waitForFunction(() => window.releaseHash !== undefined);
      await library.selectOption({label:current.name});
      await restore.evaluate(button => button.onclick());
      await page.evaluate(() => { window.releaseHash(); return window.pendingRestore; });
      await waitForAppearance(current.body,current.alternate);
      await requireMatch(current.alternateFrame,await capture(current.alternateFrame.camera),current.body,'late cancelled switch');
      result.failedAndCancelled = true;
      await page.setViewportSize({width:960,height:750});
      await settle();
      await restore.evaluate(button => button.onclick());
      await settle();
      const resized = await editorCamera();
      assert.notEqual(resized.aspect,current.savedView.aspect);
      assert.ok(distance(resized.position,current.savedView.position)<1e-6 &&
        distance(resized.target,current.savedView.target)<1e-6,'Resize moved the saved focus or zoom');
      result.resizedAspect = resized.aspect;
      await page.setViewportSize({width:1200,height:800});
      await settle();
      await requireMatch(current.alternateFrame,await capture('live'),current.body,'viewport round trip');
    }
    // Reset each body outside the timed sequence so loading defaults cannot
    // displace one of the two alternates before the last measured switch.
    for (const {body,original,name,clip,defaultFrame} of [...saved].reverse()) {
      if (await bodyInput.inputValue() !== body.id) {
        await page.locator('#character-library').selectOption({label:name});
        await restore.click();
        await page.waitForFunction(() => document.querySelector('#character-status').textContent === 'Character restored.',
          null,{timeout:180000});
      }
      await page.locator('#native-reset').evaluate(button => button.click());
      await waitForAppearance(body,original);
      await clipInput.selectOption({label:clip});
      await requireMatch(defaultFrame,await capture(defaultFrame.camera),body,'native default');
      if (profile) {
        await page.locator('#view-reset').evaluate(button => button.click());
        await settle();
        await requireMatch(defaultFrame,await capture('live'),body,'live full-body reset');
      }
      result.resets ??= [];
      result.resets.push(body.id);
    }
    result.repeated = summarizeRestores(timings.slice(2));
    const warmModelRequests = modelRequests.length-warmRequestCount;
    result.warmModelRequests = warmModelRequests;
    assert.equal(warmModelRequests,0,'Warm restores must serve the verified models from cache');
  } finally {
    await page.close();
  }
}

async function verifySkyborneAnimation(page, evidence, race, body, seek) {
  if (evidence.mode === 'blocked') return evidence;
  const canvas = page.locator('#stage canvas');
  const menu = page.locator('#clip');
  const select = name => menu.selectOption({label:name});
  const names = () => menu.locator('option').allTextContents();
  assert.deepEqual(await names(),evidence.nativeClips);
  assert.equal(body.appearances[0].sha256,evidence.baselineDigest);
  await select(evidence.baseline);
  await seek(0);
  const original = await canvas.screenshot();
  const openAppearance = async appearance => {
    await page.locator('#appearance').selectOption(appearance.id);
    await page.waitForFunction(label => document.querySelector('#status').textContent.startsWith(label + ' · '),
      race.name + ' · ' + body.name + ' · ' + appearance.name,{timeout:180000});
  };
  if (evidence.mode === 'donor') {
    const probe = body.appearances.find(appearance => appearance.id==='donor-probe');
    assert.equal(probe?.sha256,evidence.probeDigest);
    await openAppearance(probe);
    assert.deepEqual(await names(),[...evidence.nativeClips,evidence.clip]);
  } else {
    assert.ok(!body.appearances.some(appearance=>appearance.id==='donor-probe'),'Native-only comparison must carry no donor');
  }
  await select(evidence.clip);
  const matrices = () => page.evaluate(indices => {
    const {model} = window.readWeaponProbe();
    const skins = new Set();
    model.traverse(node=>{if (node.isSkinnedMesh) skins.add(node.skeleton);});
    const [skin] = skins;
    if (skins.size!==1) throw new Error('Expected the verified native skin');
    model.updateWorldMatrix(true,true);
    return indices.map(index=>skin.bones[index].matrixWorld.toArray());
  },evidence.joints);
  const poses = [];
  for (const fraction of [0.2,0.7]) {
    await seek(fraction);
    poses.push({matrices:await matrices(),pixels:await canvas.screenshot()});
  }
  const movingJoints = evidence.joints.filter((_,index)=>poses[0].matrices[index].some((value,axis)=>
    Math.abs(value-poses[1].matrices[index][axis])>1e-5));
  assert.ok(movingJoints.length,'Expected motion on a selected clip joint');
  assert.ok(!poses[0].pixels.equals(poses[1].pixels),'Expected a visible pose change');
  if (evidence.mode==='donor') await openAppearance(body.appearances[0]);
  assert.deepEqual(await names(),evidence.nativeClips);
  await select(evidence.baseline);
  await seek(0);
  assert.ok(original.equals(await canvas.screenshot()),'Original native pose pixels must restore exactly');
  return {mode:evidence.mode,sequence:evidence.sequence,clip:evidence.clip,
    samples:[0.2,0.7],movingJoints,exactNativeReset:true,donorAdded:evidence.mode==='donor'};
}

async function equippedSurface(page,canvas,capture) {
  const hide = page.locator('.gear-eye[data-slot="mainHand"]');
  const visible = await capture();
  await hide.evaluate(button=>button.click());
  const hidden = await capture();
  await hide.evaluate(button=>button.click());
  assert.ok(visible.equals(await capture()),'Showing the sword again changed the frozen frame');
  const rect = await canvas.boundingBox();
  return page.evaluate(async ({shown,hidden,rect}) => {
    const {view,equipment,Raycaster,Vector2} = window.readWeaponProbe();
    const sword = equipment.active.get('mainHand').object;
    const pixels = async data => {
      const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,'+data)).blob());
      const {width,height} = bitmap;
      const ctx = new OffscreenCanvas(width,height).getContext('2d',{willReadFrequently:true});
      ctx.drawImage(bitmap,0,0);
      bitmap.close();
      return ctx.getImageData(0,0,width,height);
    };
    const [a,b] = await Promise.all([pixels(shown),pixels(hidden)]);
    const ray = new Raycaster();
    sword.updateWorldMatrix(true,true);
    const candidates = [];
    for (let y=4;y<a.height-4;y++) for (let x=4;x<a.width-4;x++) {
      const i=(y*a.width+x)*4;
      const strength = Math.max(...[0,1,2].map(channel=>Math.abs(a.data[i+channel]-b.data[i+channel])));
      if (strength>24) candidates.push({x,y,strength});
    }
    const cx=candidates.reduce((sum,p)=>sum+p.x,0)/candidates.length;
    const cy=candidates.reduce((sum,p)=>sum+p.y,0)/candidates.length;
    candidates.sort((a,b)=>Math.hypot(a.x-cx,a.y-cy)-Math.hypot(b.x-cx,b.y-cy));
    for (const {x,y} of candidates.slice(0,300)) {
      const nx=(x+.5)/a.width, ny=(y+.5)/a.height;
      ray.setFromCamera(new Vector2(2*nx-1,1-2*ny),view.camera);
      const hit = ray.intersectObject(sword,true)[0];
      if (hit && nx>.06 && nx<.90 && ny>.06 && ny<.90) {
        return {click:[rect.x+nx*rect.width,rect.y+ny*rect.height],world:hit.point.toArray(),
          local:sword.worldToLocal(hit.point.clone()).toArray(),weaponPixels:candidates.length};
      }
    }
    throw new Error('No visible interior sword landmark matched the weapon geometry');
  },{shown:visible.toString('base64'),hidden:hidden.toString('base64'),rect});
}

async function verifyEquippedCloseup(page,evidence,seek,settle) {
  const canvas = page.locator('#stage canvas');
  const appearance = page.locator('#appearance');
  const ready = () => page.waitForFunction(() => {
    const item = window.readWeaponProbe().equipment.active.get('mainHand');
    return item?.pose==='drawn' && item.object?.visible;
  },null,{timeout:120000});
  const select = async id => {
    await appearance.evaluate((select,id) => {
      select.value = id;
      select.dispatchEvent(new Event('change',{bubbles:true}));
    },id);
    await page.waitForFunction(id => {
      const {player} = window.readWeaponProbe();
      return document.querySelector('#appearance').value===id &&
        document.querySelector('#status').textContent.includes(id==='default'?' · Default · ':' · Swept · ') && player?.action;
    },id,{timeout:180000});
    await page.locator('#clip').selectOption({label:walk});
    await seek(.2);
    await ready();
  };
  const button = id => page.locator('#'+id).evaluate(element=>element.click());
  const capture = async () => {await settle();return canvas.screenshot();};
  const measure = local => page.evaluate(local => {
    const {view,equipment,player} = window.readWeaponProbe();
    const {camera,controls} = view;
    const sword = equipment.active.get('mainHand').object;
    const point = sword.localToWorld(sword.position.clone().fromArray(local));
    const depth = -point.clone().applyMatrix4(camera.matrixWorldInverse).z;
    return {camera:camera.position.toArray(),target:controls.target.toArray(),position:point.toArray(),
      projected:point.project(camera).toArray(),depth,near:camera.near,time:player.time,playing:player.playing};
  },local);
  const closeEnough = (a,b,tolerance=1e-5) => a.every((value,i)=>Math.abs(value-b[i])<tolerance);
  const checkVisible = sample => {
    assert.ok(Math.abs(sample.projected[0])<.9 && Math.abs(sample.projected[1])<.9 && sample.depth>sample.near);
    assert.equal(sample.playing,false);
  };
  await page.locator('select[data-weapon-slot="mainHand"]').selectOption('drawn');
  await ready();
  const walk = await page.locator('#clip option').evaluateAll(options=>options.find(option=>/^Walk(?: |$)/.test(option.textContent)).textContent);
  await page.locator('#clip').selectOption({label:walk});
  await seek(.2);
  const overlay = await page.addStyleTag({content:'#gear-left,#gear-right,#gear-weapons{visibility:hidden!important}'});
  try {
    await button('view-reset');
    const full = await capture();
    const landmark = await equippedSurface(page,canvas,capture);
    const fullState=await measure(landmark.local);
    await button('focus-detail');
    await page.mouse.click(...landmark.click);
    await page.waitForFunction(() => document.querySelector('#focus-detail').getAttribute('aria-pressed')==='false');
    const focused = await measure(landmark.local);
    assert.ok(closeEnough(focused.target,landmark.world,0.008),'Camera pivot did not match the visible sword hit');
    for(let i=0;i<5;i++) await button('zoom-in');
    await settle();
    const zoomed=await measure(landmark.local);
    checkVisible(zoomed);
    assert.ok(zoomed.depth < focused.depth*.4,'Expected a close weapon detail');
    const bounds=await canvas.boundingBox();
    const x=bounds.x+bounds.width/2,y=bounds.y+bounds.height/2;
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x+12,y+4);
    await page.mouse.up();
    // Pan buttons settle orbit inertia before moving the pivot.
    await button('move-right');
    await settle();
    const close = await measure(landmark.local);
    checkVisible(close);
    assert.ok(!closeEnough(close.camera,zoomed.camera) && !closeEnough(close.target,zoomed.target));
    const framed = await capture();
    assert.ok(!full.equals(framed),'Close camera must change the rendered framing');
    const eye = page.locator('.gear-eye[data-slot="mainHand"]');
    await eye.evaluate(button=>button.click());
    const weaponHidden = await capture();
    await eye.evaluate(button=>button.click());
    assert.ok(!framed.equals(weaponHidden) && framed.equals(await capture()),'Weapon detail must visibly render at the close orbit');
    await select('swept');
    const swept = await measure(landmark.local);
    checkVisible(swept);
    assert.ok(closeEnough(close.camera,swept.camera) && closeEnough(close.target,swept.target),
      'Same-body appearance switch changed the camera');
    assert.ok(closeEnough(close.position,swept.position),'Frozen sword landmark moved on hairstyle selection');
    await select('default');
    assert.ok(framed.equals(await capture()),'Original hairstyle must restore the exact close-up');
    await button('view-reset');
    assert.ok(closeEnough(fullState.camera,(await measure(landmark.local)).camera));
    assert.ok(full.equals(await capture()),'View reset must restore exact full-body pixels');
    return {clip:walk,poseFraction:.2,controls:['focus','zoom','mouse orbit','horizontal pan','reset'],
      item:evidence.item,appearanceChange:evidence.appearanceChange,weaponPixels:landmark.weaponPixels,
      full:fullState,focused,zoomed,close,swept,exactCloseReset:true,exactFullReset:true};
  } finally {
    await overlay.evaluate(element=>element.remove());
  }
}

function equippedOfflinePhoto(evidence) {
  const waitForSword = page => page.waitForFunction(() => {
    const weapon = window.readWeaponProbe().equipment.active.get('mainHand');
    return weapon?.pose === 'drawn' && weapon.object?.visible;
  },null,{timeout:120000});
  const assertItem = async page => {
    const actual = await page.evaluate(() => window.readWeaponProbe().equipment.outfit.items.mainHand);
    assert.deepEqual(actual,evidence.item);
  };
  return {
    async install(page) {
      await page.locator('#mode-editor').click();
      await page.locator('#draw-all').evaluate(button=>{button.closest('details').open=true;});
      await page.locator('select[data-weapon-slot="mainHand"]').selectOption('drawn');
      await page.locator('#gear-weapons .gear-slot').filter({hasText:/Main.hand/i}).click();
      await page.locator('.item-result button').click();
      await waitForSword(page);
      await assertItem(page);
      await page.locator('#outfit-name').fill('Offline Skyborne sword');
      await page.locator('#outfit-save').click();
    },
    async capture(page,capture) {
      const canvas = page.locator('#stage canvas');
      await page.locator('#mode-editor').click();
      await page.locator('#outfit-library').selectOption('Offline Skyborne sword');
      await page.locator('#outfit-load').click();
      await waitForSword(page);
      await assertItem(page);
      await page.locator('#mode-studio').click();
      await page.locator('#studio-controls').click();
      await page.locator('#backdrop').selectOption('black');
      const walk = await page.locator('#clip option').evaluateAll(options=>options.find(option=>/^Walk(?: |$)/.test(option.textContent)).textContent);
      await page.locator('#clip').selectOption({label:walk});
      await page.locator('#time').evaluate(input=>{
        input.value = String(Number(input.max)*.2);
        input.dispatchEvent(new Event('input',{bubbles:true}));
      });
      await page.locator('#studio-controls').click();
      const quality = page.locator('#res');
      const button = page.locator('#studio-shot');
      const toggleSword = () => page.locator('.gear-eye[data-slot="mainHand"]').evaluate(button=>button.click());
      const limits = await canvas.evaluate(canvas=>{
        const gl = canvas.getContext('webgl2');
        return {viewport:[...gl.getParameter(gl.MAX_VIEWPORT_DIMS)],renderbuffer:gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),dpr:devicePixelRatio};
      });
      const photos=[];
      const side=128;
      const decode = png => decodePhotoPixels(page,png,side);
      const save = async long => {
        if (long!==7680) return {png:await downloadStudioPng(page,button),long};
        const outcome=await Promise.race([
          downloadStudioPng(page,button).then(png=>({png,long})),
          page.waitForFunction(()=>document.querySelector('#status').textContent.includes('A smaller photo size is selected'),null,
            {timeout:60000}).then(()=>({long:null}))
        ]);
        if (outcome.png) return outcome;
        const fallback=Number(await quality.inputValue());
        assert.ok(fallback>0 && fallback<7680);
        return {png:await downloadStudioPng(page,button),long:fallback,fallback:'8K export allocation or encoding failed'};
      };
      for (const [ratio,portrait] of [['16:9',false],['9:16',true]]) {
        const requested = await page.locator('#capture-aspect').evaluate((select,ratio)=>{
          select.value=ratio;
          select.dispatchEvent(new Event('change',{bubbles:true}));
          const quality=document.querySelector('#res');
          const supported=[...quality.options].filter(option=>!option.disabled).at(-1);
          if (!supported) throw new Error('No supported photo size');
          quality.value=supported.value;
          quality.dispatchEvent(new Event('change',{bubbles:true}));
          document.querySelector('#view-reset').click();
          return Number(supported.value);
        },ratio);
        const shown=await capture();
        const actual=await save(requested);
        assert.ok(shown.equals(await capture()),'Saving PNG changed the camera or frozen pose');
        await toggleSword();
        const hidden=await capture();
        const hiddenPng=(await save(actual.long)).png;
        await toggleSword();
        assert.ok(shown.equals(await capture()),'Sword visibility control changed the frozen preview');
        const frames=[];
        for (const png of [shown,hidden,actual.png,hiddenPng]) frames.push(await decode(png));
        const [a,b,c,d]=frames;
        const size=portrait?[actual.long*9/16,actual.long]:[actual.long,actual.long*9/16];
        assert.deepEqual(c.size,size);
        assert.deepEqual(d.size,size);
        const differs=(one,two,pixel)=>[0,1,2].some(channel=>
          Math.abs(one.pixels[pixel*4+channel]-two.pixels[pixel*4+channel])>16);
        let subject=0,error=0,weaponPreview=0,weaponPhoto=0,overlap=0;
        for(let pixel=0;pixel<side*side;pixel++){
          const previewWeapon=differs(a,b,pixel);
          const exportedWeapon=differs(c,d,pixel);
          if (previewWeapon) weaponPreview++;
          if (exportedWeapon) weaponPhoto++;
          if (previewWeapon && exportedWeapon) overlap++;
          if (Math.max(...a.pixels.slice(pixel*4,pixel*4+3))>18) {
            subject++;
            error+=Math.max(...[0,1,2].map(channel=>Math.abs(a.pixels[pixel*4+channel]-c.pixels[pixel*4+channel])));
          }
        }
        assert.ok(subject>100 && error/subject<25,'The decoded subject differs from the frozen preview');
        assert.ok(weaponPreview>=5 && weaponPhoto>=5 && overlap>=Math.min(weaponPreview,weaponPhoto)*.5,
          JSON.stringify({ratio,weaponPreview,weaponPhoto,overlap}));
        const preview=await canvas.evaluate(canvas=>{
          const rect=canvas.getBoundingClientRect();
          const gl=canvas.getContext('webgl2');
          return {css:[rect.width,rect.height],buffer:[gl.drawingBufferWidth,gl.drawingBufferHeight]};
        });
        photos.push({ratio,preview,size,requested,bytes:actual.png.length,weaponPreview,weaponPhoto,overlap,
          subjectPixelDelta:error/subject,fallback:actual.fallback ?? (requested<7680?'Reported photo limits':null)});
      }
      return {limits,photos,item:evidence.item,clip:walk,poseFraction:.2};
    }
  };
}

async function verifySkyborneWeapon(page, evidence, clips, seek, settle) {
  const result = {...evidence, poses:{...evidence.poses}};
  const supported = Object.entries(evidence.poses).filter(([, pose]) => pose.status === 'mapped');
  if (!supported.length) return result;
  await page.locator('#mode-editor').click();
  await page.locator('#draw-all').evaluate(button => { button.closest('details').open = true; });
  const position = page.locator('select[data-weapon-slot="mainHand"]');
  const slot = page.locator('#gear-weapons .gear-slot').filter({hasText:/Main.hand/i});
  const ready = () => page.waitForFunction(() =>
    document.querySelector('#equipment-render-status').textContent.includes('1 / 1 equipment assets ready'),
    {}, {timeout:120000});
  await position.selectOption(supported[0][0]);
  await slot.click();
  const pick = page.locator('.item-result button');
  await pick.waitFor({timeout:30000});
  assert.equal(await page.locator('#item-source').inputValue(), evidence.item.source);
  await pick.click();
  await ready();

  const walk = clips.find(clip => /^Walk(?: |$)/.test(clip.name));
  assert.ok(walk, 'Skyborne Walk animation is required');
  await page.locator('#clip').selectOption(walk.value);
  const overlays = await page.addStyleTag({content:'#gear-left,#gear-right,#gear-weapons{visibility:hidden!important}'});
  const eye = page.locator('.gear-eye[data-slot="mainHand"]');
  const toggleHidden = () => eye.evaluate(button=>button.click());
  const capture = async () => {
    await settle();
    return page.locator('#stage canvas').screenshot({animations:'disabled'});
  };
  assert.equal(evidence.nativeAttachments.frame,'M2/SKEL model bind space, X-right Y-forward Z-up');
  const tolerance = 1e-4; // Exported model units, allowing float32 bind-matrix rounding.
  result.nativeAlignmentTolerance = tolerance;
  const measure = native => page.evaluate(({boneIndex,position:[x,y,z]}) => {
    const {equipment,camera} = window.readWeaponProbe();
    const object = equipment.active.get('mainHand').object;
    const skins = new Set();
    equipment.root.traverse(node => {
      if (node.isSkinnedMesh && !object.getObjectById(node.id)) skins.add(node.skeleton);
    });
    const [skin] = skins;
    const nativeJoint = skin?.bones[boneIndex];
    const inverseBind = skin?.boneInverses[boneIndex];
    if (skins.size !== 1 || !nativeJoint || !inverseBind) {
      throw new Error('Expected one character skin with native joint '+boneIndex);
    }
    nativeJoint.updateWorldMatrix(true,false);
    // M2/SKEL model bind coordinates become glTF (x,z,-y). The inverse bind
    // maps the point to joint space. Joint world includes the character root transform.
    const expected = nativeJoint.position.clone().set(x,z,-y)
      .applyMatrix4(inverseBind).applyMatrix4(nativeJoint.matrixWorld);
    const origin = object.getWorldPosition(expected.clone());
    return {node:object.parent.name, nativeNode:nativeJoint.name, nativeParent:object.parent===nativeJoint,
      local:object.position.toArray(), rotation:object.quaternion.toArray(), scale:object.scale.toArray(),
      nativeError:origin.distanceTo(expected), expected:expected.toArray(), world:object.matrixWorld.toArray(),
      camera:[...camera.matrixWorld.elements, ...camera.projectionMatrix.elements], visible:object.visible};
  },native);
  const assertNativeAlignment = (sample,pose) => {
    assert.ok(sample.nativeError <= tolerance,
      pose+' native alignment error '+sample.nativeError+' exceeds '+tolerance);
  };
  const delta = (a,b) => Math.max(...a.map((value,index)=>Math.abs(value-b[index])));
  const poseFrames = [];
  for (const [pose, mapping] of supported) {
    await position.selectOption(pose);
    await ready();
    await seek(.2);
    const native = evidence.nativeAttachments.points[String(mapping.attachment)];
    assert.ok(native,pose+' is missing its native attachment evidence');
    const first = await measure(native);
    const sameAttachment = sample => {
      assert.equal(sample.node,mapping.transform.node);
      assert.ok(delta(sample.local,mapping.transform.translation)<1e-6);
      assert.ok(delta(sample.rotation,mapping.transform.rotation)<1e-6);
      assert.ok(delta(sample.scale,mapping.transform.scale)<1e-6);
      assert.ok(sample.visible && sample.nativeParent);
      assertNativeAlignment(sample,pose);
      assert.deepEqual(sample.camera,first.camera);
    };
    sameAttachment(first);
    if (pose === 'drawn') {
      // Perturb only the renderer's installed offset. Native evidence stays fixed.
      const offset = .05;
      const changeOffset = translation => page.evaluate(({pose,translation}) => {
        const {equipment} = window.readWeaponProbe();
        const transform = equipment.active.get('mainHand').asset.poses[pose];
        const original = transform.translation;
        transform.translation = translation;
        equipment.apply();
        return original;
      },{pose,translation});
      const original = await changeOffset(first.local.map((value,index) => index === 0 ? value+offset : value));
      try {
        const displaced = await measure(native);
        assert.deepEqual(displaced.expected,first.expected);
        assert.throws(() => assertNativeAlignment(displaced,pose),
          {code:'ERR_ASSERTION',message:/drawn native alignment error/});
        result.negativeControl = {pose,offset,distance:displaced.nativeError,rejected:true};
      } finally {
        await changeOffset(original);
      }
      sameAttachment(await measure(native));
    }
    const shown = await capture();
    await toggleHidden();
    assert.equal((await measure(native)).visible,false);
    assert.ok(!shown.equals(await capture()),pose+' must contribute visible pixels');
    await toggleHidden();
    assert.ok(shown.equals(await capture()),pose+' must restore the same pixels after unhiding');

    await page.locator('#play').click();
    await page.waitForFunction(() => Number(document.querySelector('#time').value) >
      Number(document.querySelector('#time').max)*.3);
    const playing = await measure(native);
    sameAttachment(playing);
    assert.ok(delta(first.world,playing.world)>1e-4,pose+' must follow its joint during playback');
    await seek(.7);
    const frozen70 = await measure(native);
    sameAttachment(frozen70);
    const second = await capture();
    await toggleHidden();
    assert.ok(!second.equals(await capture()),pose+' must also render at the second animation sample');
    await toggleHidden();
    await seek(.2);
    assert.ok(shown.equals(await capture()),pose+' must return to the same frozen pixels');
    poseFrames.push(shown);
    result.poses[pose] = {...mapping,status:'verified',clip:walk.name,
      animatedJoint:true,nativeNode:first.nativeNode,
      nativeDistances:{frozen20:first.nativeError,walk:playing.nativeError,frozen70:frozen70.nativeError},
      visibleAtTwoSamples:true,
      hideRestore:true,frozenReturn:true};
  }
  if (poseFrames.length === 2) {
    assert.ok(!poseFrames[0].equals(poseFrames[1]),'Drawn and sheathed placement must render differently');
    result.distinctPlacement = true;
  }
  await overlays.evaluate(element=>element.remove());
  await page.locator('#outfit-name').fill('Verified Retail sword');
  await page.locator('#outfit-save').click();
  const storage = () => page.evaluate(() => JSON.parse(localStorage.getItem('acs-outfits-v1')).entries
    .find(entry=>entry.name==='Verified Retail sword').outfit.items.mainHand);
  assert.deepEqual(await storage(),evidence.item);
  await slot.click();
  await page.locator('#item-clear').click();
  await page.waitForFunction(() => !window.readWeaponProbe().equipment.active.has('mainHand'));
  await page.locator('#outfit-load').click();
  await ready();
  assert.deepEqual(await page.evaluate(() => window.readWeaponProbe().equipment.outfit.items.mainHand),evidence.item);
  result.exactReferenceRestored = true;
  return result;
}

(async () => {
  const report = { models: [], errors: [] };
  let browser;
  try {
    browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    const manifest = JSON.parse(await fs.readFile('public/assets/manifest.json', 'utf8'));
    if (process.env.ACS_HOSTED_LOOK_FIXTURE) {
      await browser.close();
      browser = null;
      const fixture=JSON.parse(await fs.readFile(process.env.ACS_HOSTED_LOOK_FIXTURE,'utf8'));
      const race=manifest.races.find(race=>race.id==='forever:skyborne');
      const body=race.bodies.find(body=>body.id==='male');
      const nativeBody={...body,appearances:body.appearances.filter(appearance=>appearance.id!=='donor-probe')};
      report.hostedSavedLook=await verifyHostedSavedLook(race,nativeBody,fixture);
      return;
    }
    let weaponEvidence;
    let animationEvidence;
    try { weaponEvidence = JSON.parse(await fs.readFile('skyborne-weapon-mapping.json','utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    try { animationEvidence = JSON.parse(await fs.readFile('skyborne-animation-evidence.json','utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    for (const race of manifest.races) {
      // Replay the exact same scenario with new page state and a fresh baseline.
      const editorLoads = race.bodies.flatMap(body => (body.customization?.targets?.length ? [1,2] : [1])
        .map(editorLoad => ({body,editorLoad})));
      for (const {body,editorLoad} of editorLoads) {
        const item = { race: race.id, source: race.source, body: body.id, name: body.name, editorLoad, loaded: false };
        report.models.push(item);
        // Fresh page per body bounds memory and prevents stale model false positives.
        const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
        page.on('pageerror', e => report.errors.push(e.message));
        try {
          await page.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
          await page.waitForFunction(id => [...document.querySelector('#race').options].some(o => o.value === id && !o.textContent.includes('unavailable')), race.id);
          await page.locator('#race').selectOption(race.id);
          await page.locator('#body').selectOption(body.id);
          const expected = race.name + ' · ' + body.name + ' · ' + body.appearances[0].name;
          await page.waitForFunction(name => document.querySelector('#status').textContent.startsWith(name + ' · ') ||
            document.querySelector('#status').textContent.startsWith('Model load failed:'), expected, { timeout: 180000 });
          item.status = await page.locator('#status').innerText();
          if (!item.status.startsWith(expected + ' · ') || await page.locator('#shot').isDisabled()) throw new Error(item.status);
          item.loaded = true;
          item.animationCount = await page.locator('#clip option').count();
          if (item.animationCount < 1 || await page.locator('#play').isDisabled()) throw new Error('No playable animation clips');
          const canvas = page.locator('#stage canvas');
          await page.addStyleTag({content:'#status, #stage .view-tools { visibility:hidden !important; }'});
          // Select a moving clip explicitly; the first exported sequence may be static.
          const clips = await page.locator('#clip option').evaluateAll(options =>
            options.map(o => ({ value: o.value, name: o.textContent })));
          const moving = clips.filter(c => /walk|run|dance|attack|swim|jump/i.test(c.name));
          const candidates = [...moving.slice(0, 6), ...clips.slice(0, 6)]
            .filter((c, i, all) => all.findIndex(x => x.value === c.value) === i);
          item.motionAttempts = [];
          item.renderChanged = false;
          const settle = () => page.evaluate(() => new Promise(resolve =>
            requestAnimationFrame(() => requestAnimationFrame(resolve))));
          const seek = async fraction => {
            await page.locator('#time').evaluate((input, f) => {
              input.value = String(Number(input.max) * f);
              input.dispatchEvent(new Event('input', { bubbles: true }));
            }, fraction);
            await settle();
          };
          if (animationEvidence && race.id === 'forever:skyborne') {
            item.skyborneAnimation = await verifySkyborneAnimation(page,animationEvidence,race,body,seek);
          }
          if (weaponEvidence && race.id === weaponEvidence.race) {
            item.weapon = await verifySkyborneWeapon(page,weaponEvidence,clips,seek,settle);
            item.equippedCloseup = await verifyEquippedCloseup(page,weaponEvidence,seek,settle);
          }
          const assertLoadedIdentity = async appearanceId => {
            const actual = await page.evaluate(() => {
              const {source,raceId,bodyId,appearanceId} = window.readCustomizationProbe().displayedPlayable;
              return {source,raceId,bodyId,appearanceId};
            });
            assert.deepEqual(actual,{source:race.source,raceId:race.id,bodyId:body.id,appearanceId});
          };
          if (body.nativeProbe?.fixedReason) {
            assert.deepEqual(await page.locator('#appearance option').evaluateAll(options=>options.map(o=>o.value)),['default']);
            assert.equal(await page.locator('#native-customization').isVisible(),false);
            await assertLoadedIdentity('default');
            item.fixedAppearance = body.nativeProbe;
          }
          if (body.customization?.targets?.length) {
            const {targets,sourceBuild,unavailable,additionalCases=[]} = body.customization;
            item.nativeCustomization = {sourceBuild,race:body.customization.race,body:body.customization.body,
              targets,unavailable,orders:[],verifiedAppearances:['default']};
            await page.locator('#native-customization summary').click();
            const capturePose = async () => {
              await page.locator('#clip').selectOption({label:clips[0].name});
              await seek(0);
              return canvas.screenshot();
            };
            const waitForAppearance = async id => {
              const appearance = body.appearances.find(a => a.id === id);
              if (!appearance) throw new Error('Native combination unavailable: ' + id);
              const name = race.name + ' · ' + body.name + ' · ' + appearance.name;
              await page.waitForFunction(label => document.querySelector('#status').textContent.startsWith(label + ' · ') ||
                document.querySelector('#status').textContent.startsWith('Model load failed:'), name, {timeout:180000});
              if (!(await page.locator('#status').textContent()).startsWith(name + ' · ') ||
                  await page.locator('#appearance').inputValue() !== id) {
                throw new Error('Native appearance failed to load: ' + id);
              }
              await assertLoadedIdentity(id);
              for (const {optionID,choiceID} of appearance.customization) {
                const choice = page.locator('#native-options select[data-option-id="' + optionID + '"]');
                if (await choice.inputValue() !== String(choiceID)) throw new Error('Unexpected native option ' + optionID);
              }
            };
            const choose = ({optionID,alternate}) =>
              page.locator('#native-options select[data-option-id="' + optionID + '"]').selectOption(String(alternate));

            await waitForAppearance('default');
            const defaultImage = await capturePose();
            const baselineState = await customizationFrameState(page);
            let combinedImage;
            const orders = targets.length === 2 ? [[0,1],[1,0]] : [[0]];
            const scenarios = orders.map(order => ({
              id:'variant-' + (order[0] + 1), choice:targets[order[0]], order
            }));
            scenarios.push(...additionalCases.map(({id,selected:[choice]}) => ({id,choice})));
            const singleImages = [];
            for (const {id,choice,order} of scenarios) {
              await choose(choice);
              await waitForAppearance(id);
              const singleImage = await capturePose();
              if (defaultImage.equals(singleImage)) throw new Error('Native option did not visibly change the default');
              if (!order && singleImages.some(image=>image.equals(singleImage))) {
                throw new Error('Native appearance pixels match an existing alternate: '+id);
              }
              singleImages.push(singleImage);
              if (order?.length === 2) {
                await choose(targets[order[1]]);
                await waitForAppearance('combined');
                const image = await capturePose();
                if (image.equals(singleImage) || image.equals(defaultImage)) throw new Error('Combined appearance did not visibly change');
                if (combinedImage && !image.equals(combinedImage)) throw new Error('Combined pixels differ between selection orders');
                combinedImage = image;
              }
              await page.locator('#native-reset').click();
              await waitForAppearance('default');
              const restoredImage = await capturePose();
              if (!defaultImage.equals(restoredImage)) {
                const restoredState = await customizationFrameState(page);
                const {bones:beforeBones,...baseline} = baselineState;
                const {bones:afterBones,...restored} = restoredState;
                const digest = state => body.appearances.find(a=>a.id===state.displayedPlayable.appearanceId)?.sha256;
                item.nativeCustomization.firstMismatch = {
                  appearance:id, order:order?.map(index=>targets[index].optionID),
                  baseline:{...baseline,verifiedDigest:digest(baseline)},
                  restored:{...restored,verifiedDigest:digest(restored)},
                  bonesEqual:beforeBones.length===afterBones.length && beforeBones.every((value,index)=>value===afterBones[index]),
                  pixels:await compareCustomizationPixels(page,defaultImage,restoredImage)
                };
                throw new Error('Native default appearance did not restore exactly');
              }
              if (order) item.nativeCustomization.orders.push(order.map(index => targets[index].optionID));
              item.nativeCustomization.verifiedAppearances.push(id);
            }
            item.nativeDefaultRestored = true;
            if (combinedImage) item.nativeCombinedOrderIndependent = true;
          }
          for (const clip of candidates) {
            await page.locator('#clip').selectOption(clip.value);
            await settle();
            const duration = Number(await page.locator('#time').getAttribute('max'));
            if (!Number.isFinite(duration) || duration <= 0.05) continue;
            const attempt = { clip: clip.name, duration, changed: false };
            item.motionAttempts.push(attempt);
            await seek(0);
            const before = await canvas.screenshot();
            for (const fraction of [0.2, 0.45, 0.7, 0.9]) {
              await seek(fraction);
              if (!before.equals(await canvas.screenshot())) {
                attempt.changed = true;
                attempt.motionFraction = fraction;
                break;
              }
            }
            if (attempt.changed) {
              item.renderChanged = true;
              item.motionClip = clip.name;
              break;
            }
          }
          if (!item.renderChanged) throw new Error('No visible pose change across sampled native animation clips');
          // Independently verify that real-time playback advances and that pausing
          // holds both the timeline and the rendered pose, not just the input value.
          await seek(0);
          await page.locator('#play').click();
          await page.waitForFunction(() => Number(document.querySelector('#time').value) > 0, {}, {timeout: 10000});
          await page.locator('#play').click();
          await settle();
          item.pausedTime = Number(await page.locator('#time').inputValue());
          const frozen = await canvas.screenshot();
          await page.waitForTimeout(500);
          await settle();
          item.freezeVerified = Number(await page.locator('#time').inputValue()) === item.pausedTime &&
            frozen.equals(await canvas.screenshot());
          if (!item.freezeVerified) throw new Error('Animation timeline or visible pose did not freeze');
        } catch (e) {
          item.error = e.message;
          report.errors.push(race.id + '/' + body.id + ': ' + e.message);
        } finally {
          await page.close();
        }
        if (item.error) break;
      }
    }
    if (report.errors.length || !report.models.length) throw new Error('Rendering smoke test failed');
    const switchPacks = manifest.races.filter(race => race.bodies.length === 2 &&
      race.bodies.every(body => body.customization?.targets?.length));
    const requestedSwitchPack = process.env.ACS_SAVED_SWITCH_RACE;
    if (requestedSwitchPack) {
      assert.ok(switchPacks.some(race => race.id === requestedSwitchPack),
        'Expected both customizable bodies for '+requestedSwitchPack);
    }
    for (const race of switchPacks) {
      report.savedSwitches ??= {};
      const result = report.savedSwitches[race.id] = {};
      const profile = ['retail:draenei','retail:blood-elf'].includes(race.id);
      if (profile) {
        result.baseline = {};
        await verifySavedSwitches(browser,race,result.baseline,true,true);
      }
      await verifySavedSwitches(browser,race,result,profile);
      if (profile) {
        assert.deepEqual(result.frames,result.baseline.frames,'Eager and candidate saved frames differ');
        result.improvement = 1-result.repeated.medianMs/result.baseline.repeated.medianMs;
        assert.ok(result.timings.slice(2).every(t => t.reused),'Expected repeated decoded look hits');
      }
    }
    const skyborne = manifest.races.find(race => race.id === 'forever:skyborne');
    if (weaponEvidence && skyborne) {
      await browser.close();
      browser = null;
      const body=skyborne.bodies[0];
      const nativeBody={...body,appearances:body.appearances.filter(appearance=>appearance.id!=='donor-probe')};
      report.equippedOffline = await verifyOfflineAppearance(skyborne,nativeBody,{width:1200,height:800},
        {equippedPhoto:equippedOfflinePhoto(weaponEvidence)});
    }
    const hairstyles = skyborne?.bodies.find(body => body.customization?.additionalCases?.length);
    if (hairstyles) {
      await browser?.close();
      browser = null;
      assert.deepEqual(hairstyles.appearances.map(appearance=>appearance.customization.find(choice=>choice.optionID === 9022)?.choiceID),
        [60817,60818,60819]);
      const viewport = {width:1200,height:800};
      const baseline = await verifyOfflineAppearance(skyborne,hairstyles,viewport,{profileLoads:true});
      report.offline = {baseline};
      const candidate = await verifyOfflineAppearance(skyborne,hairstyles,viewport,{profileLoads:true,deferAnimations:true});
      report.offline.candidate = candidate;
      assert.ok(baseline.fidelity.walkPose,'Expected a native Walk pose for comparison');
      assert.deepEqual(candidate.fidelity,baseline.fidelity,'Optimization changed fixed-pose pixels');
    }

  } catch (e) {
    report.errors.push(e.message);
    process.exitCode = 1;
  } finally {
    await browser?.close();
    await fs.writeFile(process.env.ACS_HOSTED_LOOK_FIXTURE ? 'hosted-look-report.json' : 'render-report.json', JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  }
})();
