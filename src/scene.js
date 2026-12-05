import * as THREE from 'three';
import { fitPreviewRect } from './capture-config.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/** Owns the WebGL context, camera and lighting. No UI dependencies. */
export function createScene(stage) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 1000);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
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
    renderer.setSize(Math.max(1,Math.round(rect.width)),Math.max(1,Math.round(rect.height)),false);
    Object.assign(renderer.domElement.style,{position:'absolute',left:rect.left+'px',top:rect.top+'px',width:rect.width+'px',height:rect.height+'px'});
    const guide = stage.querySelector('#composition-grid');
    if (guide) Object.assign(guide.style,{left:rect.left+'px',top:rect.top+'px',width:rect.width+'px',height:rect.height+'px'});
    camera.aspect = rect.width / rect.height;
    camera.updateProjectionMatrix();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  resize();

  let defaultDistance = 5;
  function settleControls() {
    // Flush pending gesture inertia before applying precise framing changes.
    const damping = controls.enableDamping;
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = damping;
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
      camera.near = Math.max(0.001, distance / 1000);
      camera.far = Math.max(100, distance * 100);
      camera.updateProjectionMatrix();
    }
    defaultDistance = camera.position.distanceTo(controls.target);
    controls.minDistance = Math.max(0.001, defaultDistance * 0.06);
    controls.maxDistance = defaultDistance * 8;
    controls.update();
    controls.saveState();
  }

  function zoomBy(factor) {
    settleControls();
    const offset = camera.position.clone().sub(controls.target);
    const distance = THREE.MathUtils.clamp(offset.length() * factor, controls.minDistance, controls.maxDistance);
    camera.position.copy(controls.target).add(offset.setLength(distance));
    controls.update();
  }

  function moveVertical(direction) {
    settleControls();
    // Translate the camera and its pivot together, leaving the pose and rotation untouched.
    const distance = camera.position.distanceTo(controls.target);
    const visibleHeight = 2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const delta = -direction * visibleHeight * 0.1;
    camera.position.y += delta;
    controls.target.y += delta;
    controls.update();
  }

  let backdropTexture = null;
  frame();
  return {
    scene, camera, renderer, controls, frame, zoomBy, moveVertical,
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
    resetView() {
      controls.autoRotate = false;
      settleControls();
      controls.reset();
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
