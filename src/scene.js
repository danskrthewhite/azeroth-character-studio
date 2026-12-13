import * as THREE from 'three';
import { drawingLimits, fitPreviewRect, previewBufferSize } from './capture-config.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/** Owns the WebGL context, camera and lighting. No UI dependencies. */
export function createScene(stage) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 1000);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  const gl = renderer.getContext();
  const limits = drawingLimits(gl);
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0, 0);
  stage.prepend(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x697080, 2));
  const keyLight = new THREE.DirectionalLight(0xffffff, 2);
  keyLight.position.set(3, 5, 4);
  scene.add(keyLight);

  let compositionAspect = null;
  function resize() {
    const width = Math.max(1, stage.clientWidth);
    const height = Math.max(1, stage.clientHeight);
    const rect = compositionAspect ? fitPreviewRect(width,height,compositionAspect) : {width,height,left:0,top:0};
    let buffer = previewBufferSize(rect.width,rect.height,window.devicePixelRatio || 1,limits);
    while (renderer.domElement.width !== buffer.width || renderer.domElement.height !== buffer.height ||
           gl.drawingBufferWidth !== buffer.width || gl.drawingBufferHeight !== buffer.height) {
      renderer.setSize(buffer.width,buffer.height,false);
      if (gl.drawingBufferWidth === buffer.width && gl.drawingBufferHeight === buffer.height) break;
      if (gl.isContextLost() || (buffer.width === 1 && buffer.height === 1)) break;
      buffer = {width:Math.max(1,Math.floor(buffer.width/2)),height:Math.max(1,Math.floor(buffer.height/2))};
    }
    Object.assign(renderer.domElement.style,{position:'absolute',left:rect.left+'px',top:rect.top+'px',width:rect.width+'px',height:rect.height+'px'});
    const guide = stage.querySelector('#composition-grid');
    if (guide) Object.assign(guide.style,{left:rect.left+'px',top:rect.top+'px',width:rect.width+'px',height:rect.height+'px'});
    camera.aspect = rect.width / rect.height;
    camera.updateProjectionMatrix();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  window.addEventListener('resize',resize);
  resize();

  let defaultDistance = 5;
  let fullViewNear = 0.01;
  const raycaster = new THREE.Raycaster();
  function updateProjection() {
    const near = Math.max(0.00001,Math.min(fullViewNear,camera.position.distanceTo(controls.target)*0.02));
    if (camera.near !== near) {
      camera.near = near;
      camera.updateProjectionMatrix();
    }
  }
  function settleControls() {
    // Flush pending gesture inertia before applying precise framing changes.
    const damping = controls.enableDamping;
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = damping;
  }
  function setFit(distance) {
    defaultDistance = distance;
    controls.minDistance = Math.max(0.0001, distance * 0.001);
    controls.maxDistance = distance * 8;
    fullViewNear = Math.max(0.001, distance / 1000);
    camera.far = Math.max(100, distance * 100);
    camera.updateProjectionMatrix();
    controls.update();
    updateProjection();
  }
  function saveComposition() {
    // OrbitControls zooms by moving the eye relative to its focus point.
    return {position:camera.position.toArray(),target:controls.target.toArray(),fit:defaultDistance};
  }
  function restoreComposition({position,target,fit}) {
    controls.autoRotate = false;
    settleControls();
    controls.target.fromArray(target);
    camera.position.fromArray(position);
    // Retain vertical framing and focus. Resize owns the current horizontal field.
    setFit(fit);
  }
  function frame(model) {
    settleControls();
    if (!model) {
      camera.position.set(0, 1.5, 5);
      controls.target.set(0, 1, 0);
    } else {
      const bounds = new THREE.Box3().setFromObject(model);
      if (bounds.isEmpty()) return;
      const size = bounds.getSize(new THREE.Vector3());
      const center = bounds.getCenter(new THREE.Vector3());
      const tangent = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      // Fit both dimensions and leave room for the depth of the model.
      const distance = Math.max(size.y, size.x / camera.aspect, 0.1)
        / (2 * tangent) * 1.25 + size.z / 2;
      controls.target.copy(center);
      camera.position.copy(center).add(new THREE.Vector3(0, 0, distance));
    }
    setFit(camera.position.distanceTo(controls.target));
  }

  function zoomBy(factor) {
    settleControls();
    const offset = camera.position.clone().sub(controls.target);
    const distance = THREE.MathUtils.clamp(offset.length() * factor, controls.minDistance, controls.maxDistance);
    camera.position.copy(controls.target).add(offset.setLength(distance));
    controls.update();
    updateProjection();
  }

  function focus(model, clientX, clientY) {
    settleControls();
    const rect = renderer.domElement.getBoundingClientRect();
    const pointer = new THREE.Vector2((clientX-rect.left)/rect.width*2-1,1-(clientY-rect.top)/rect.height*2);
    camera.updateMatrixWorld();
    model.updateWorldMatrix(true,true);
    raycaster.setFromCamera(pointer,camera);
    const hit = raycaster.intersectObject(model,true).find(({object,face,point}) => {
      if (!object.isMesh || point.clone().applyMatrix4(camera.matrixWorldInverse).z >= -camera.near) return false;
      for (let node=object; node; node=node.parent) if (!node.visible) return false;
      const material = Array.isArray(object.material) ? object.material[face.materialIndex] : object.material;
      return material?.visible && material.opacity > 0;
    });
    if (!hit) return false;
    controls.target.copy(hit.point);
    controls.update();
    updateProjection();
    return true;
  }

  function panBy(horizontal, vertical) {
    settleControls();
    camera.updateMatrixWorld();
    const distance = camera.position.distanceTo(controls.target);
    const visibleHeight = 2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const offset = new THREE.Vector3(horizontal * camera.aspect,vertical,0)
      .applyQuaternion(camera.quaternion).multiplyScalar(visibleHeight * 0.05);
    camera.position.add(offset);
    controls.target.add(offset);
    controls.update();
  }

  let backdropTexture = null;
  frame();
  return {
    scene, camera, renderer, controls, limits, frame, zoomBy, panBy, focus, updateProjection,
    saveComposition, restoreComposition,
    setCompositionAspect(aspect) { compositionAspect = aspect; resize(); },
    setDragMode(mode) {
      controls.mouseButtons.LEFT = mode === 'pan' ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
      controls.touches.ONE = mode === 'pan' ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
      controls.touches.TWO = THREE.TOUCH.DOLLY_PAN;
      controls.screenSpacePanning = true;
    },
    setSpin(rpm) {
      controls.autoRotate = rpm !== 0;
      controls.autoRotateSpeed = rpm;
    },
    resetView(model) {
      controls.autoRotate = false;
      frame(model);
    },
    setBackground(color, transparent, texture = null) {
      if (backdropTexture !== texture) backdropTexture?.dispose();
      backdropTexture = texture;
      scene.background = transparent ? null : texture || new THREE.Color(color);
    },
    setLight(intensity) { keyLight.intensity = intensity; },
    dispose() {
      backdropTexture?.dispose();
      observer.disconnect();
      window.removeEventListener('resize',resize);
      renderer.setAnimationLoop(null);
      controls.dispose();
      renderer.dispose();
    },
  };
}

/** A GLB owns its GPU resources; release them when replacing a model. */
export function disposeModel(root) {
  const textures = new Set();
  const materials = new Set();
  const geometries = new Set();
  const skeletons = new Set();
  root.traverse(object => {
    if (object.geometry) geometries.add(object.geometry);
    if (object.skeleton) skeletons.add(object.skeleton);
    const list = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of list) {
      if (!material) continue;
      materials.add(material);
      for (const value of Object.values(material)) {
        if (value?.isTexture) textures.add(value);
      }
    }
  });
  for (const resource of [...skeletons, ...textures, ...materials, ...geometries]) {
    resource.dispose();
  }
}
