const { chromium } = require('playwright');
const fs = require('node:fs/promises');
const assert = require('node:assert/strict');

async function humanFrameState(page) {
  return page.evaluate(() => {
    const {view,player,displayedPlayable,model} = window.readHumanProbe();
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

async function humanFramebuffer(page) {
  const frame = await page.evaluate(() => {
    const {view,model} = window.readHumanProbe();
    const meshes = [];
    model.traverse(node=>{if(node.isMesh)meshes.push(node);});
    const original = meshes.map(mesh=>mesh.onBeforeRender);
    const draws = [];
    for (const [index,mesh] of meshes.entries()) {
      mesh.onBeforeRender = function(renderer,scene,camera,geometry,material,group) {
        draws.push({index,name:mesh.name,material:material.name,transparent:material.transparent,
          alphaTest:material.alphaTest,group:group?.start??null});
        original[index].apply(this,arguments);
      };
    }
    const render = () => {
      view.renderer.render(view.scene,view.camera);
      return view.renderer.domElement.toDataURL();
    };
    let png;
    try {
      png = render();
    } finally {
      for (const [index,mesh] of meshes.entries()) mesh.onBeforeRender = original[index];
    }
    const renderOrders = meshes.map(mesh=>mesh.renderOrder);
    let stablePng;
    try {
      // Experimental control: give primitives a stable document traversal order.
      for (const [index,mesh] of meshes.entries()) mesh.renderOrder=index+1;
      stablePng = render();
    } finally {
      for (const [index,mesh] of meshes.entries()) mesh.renderOrder = renderOrders[index];
    }
    return {png,stablePng,draws};
  });
  const image = png => Buffer.from(png.split(',')[1],'base64');
  return {image:image(frame.png),stable:image(frame.stablePng),draws:frame.draws};
}

async function compareHumanPixels(page, baseline, restored) {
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
    let weaponEvidence;
    try { weaponEvidence = JSON.parse(await fs.readFile('skyborne-weapon-mapping.json','utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    for (const race of manifest.races) {
      // Sample fresh Human editor sessions to capture the intermittent draw-order mismatch.
      const bodies = race.bodies.flatMap(body=>Array(body.customization?.targets?.length ? 6 : 1).fill(body));
      for (const body of bodies) {
        const item = { race: race.id, body: body.id, name: body.name, loaded: false };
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
          if (weaponEvidence && race.id === weaponEvidence.race) {
            item.weapon = await verifySkyborneWeapon(page,weaponEvidence,clips,seek,settle);
          }
          if (body.customization?.targets?.length) {
            const {targets,sourceBuild,unavailable} = body.customization;
            item.nativeCustomization = {sourceBuild,race:body.customization.race,body:body.customization.body,
              targets,unavailable,orders:[]};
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
              for (const {optionID,choiceID} of appearance.customization) {
                const choice = page.locator('#native-options select[data-option-id="' + optionID + '"]');
                if (await choice.inputValue() !== String(choiceID)) throw new Error('Unexpected native option ' + optionID);
              }
            };
            const choose = ({optionID,alternate}) =>
              page.locator('#native-options select[data-option-id="' + optionID + '"]').selectOption(String(alternate));

            await waitForAppearance('default');
            const defaultImage = await capturePose();
            const baselineState = await humanFrameState(page);
            const baselineFramebuffer = await humanFramebuffer(page);
            let combinedImage;
            const orders = targets.length === 2 ? [[0,1],[1,0]] : [[0]];
            for (const order of orders) {
              await choose(targets[order[0]]);
              await waitForAppearance('variant-' + (order[0] + 1));
              const singleImage = await capturePose();
              if (defaultImage.equals(singleImage)) throw new Error('Native option did not visibly change the default');
              if (order.length === 2) {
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
              const restoredState = await humanFrameState(page);
              const restoredFramebuffer = await humanFramebuffer(page);
              item.nativeCustomization.drawOrderChecks ??= [];
              item.nativeCustomization.drawOrderChecks.push({
                first:targets[order[0]].optionID,
                sameDrawOrder:JSON.stringify(baselineFramebuffer.draws)===JSON.stringify(restoredFramebuffer.draws),
                sameScreenshot:defaultImage.equals(restoredImage),
                sameFramebuffer:baselineFramebuffer.image.equals(restoredFramebuffer.image),
                sameStableFramebuffer:baselineFramebuffer.stable.equals(restoredFramebuffer.stable)
              });
              if (!defaultImage.equals(restoredImage)) {
                const {bones:beforeBones,...baseline} = baselineState;
                const {bones:afterBones,...restored} = restoredState;
                const digest = state => body.appearances.find(a=>a.id===state.displayedPlayable.appearanceId)?.sha256;
                item.nativeCustomization.firstMismatch = {
                  order:order.map(index=>targets[index].optionID),
                  baseline:{...baseline,verifiedDigest:digest(baseline)},
                  restored:{...restored,verifiedDigest:digest(restored)},
                  bonesEqual:beforeBones.length===afterBones.length && beforeBones.every((value,index)=>value===afterBones[index]),
                  pixels:await compareHumanPixels(page,defaultImage,restoredImage),
                  framebuffer:await compareHumanPixels(page,baselineFramebuffer.image,restoredFramebuffer.image),
                  stableOrderControl:await compareHumanPixels(page,baselineFramebuffer.stable,restoredFramebuffer.stable),
                  drawOrder:{baseline:baselineFramebuffer.draws,restored:restoredFramebuffer.draws}
                };
                throw new Error('Native default appearance did not restore exactly');
              }
              item.nativeCustomization.orders.push(order.map(index => targets[index].optionID));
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
  } catch (e) {
    report.errors.push(e.message);
    process.exitCode = 1;
  } finally {
    await browser?.close();
    await fs.writeFile('render-report.json', JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  }
})();
