import * as THREE from './vendor/three.module.js';
import { OrbitControls } from './vendor/OrbitControls.js';
import { STLLoader } from './vendor/STLLoader.js';

const MODES = {
  resting: {
    red: './models/resting_red.stl.gz',
    white: './models/resting_white.stl.gz',
    target: [0, 36, 0],
    dir: [0.42, 0.36, 0.83],
    radius: 52,
    desk: true,
    caption: 'Upright desk pose: 18 red spring coils with 0.40 mm air gaps locked into the white brim and pom.'
  },
  flexed: {
    red: './models/flexed_red.stl.gz',
    white: './models/flexed_white.stl.gz',
    target: [3, 39, 0],
    dir: [0.22, 0.28, 0.93],
    radius: 56,
    desk: true,
    caption: 'Tilted spring preview: coils open smoothly while the weighted white brim stays planted.'
  },
  cutaway: {
    red: './models/cutaway_red.stl.gz',
    white: './models/cutaway_white.stl.gz',
    target: [0, 37.5, 0],
    dir: [0.0, 0.08, 1.0],
    radius: 51,
    desk: false,
    caption: 'Solid cross-section: red dovetail anchors locked inside the white brim and pom, with clean 0.40 mm coil gaps.'
  }
};

const canvas = document.querySelector('#canvas');
const statusEl = document.querySelector('#status');
const captionEl = document.querySelector('#caption');
const modeButtons = [...document.querySelectorAll('button[data-mode]')];
const spinBtn = document.querySelector('#spin');
const coilBtn = document.querySelector('#coil-only');
const resetBtn = document.querySelector('#reset');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(34, 1, 0.5, 2000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.enablePan = false;
controls.autoRotateSpeed = 2.4;

// Studio lighting tuned so both bright white PLA and red coil gaps read cleanly
scene.add(new THREE.HemisphereLight(0xffffff, 0x8b9bb0, 1.05));

const keyLight = new THREE.DirectionalLight(0xfffaf2, 2.2);
keyLight.position.set(70, 140, 110);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(1024, 1024);
keyLight.shadow.camera.near = 20;
keyLight.shadow.camera.far = 340;
const d = 65;
keyLight.shadow.camera.left = -d;
keyLight.shadow.camera.right = d;
keyLight.shadow.camera.top = d;
keyLight.shadow.camera.bottom = -d;
keyLight.shadow.bias = -0.0005;
scene.add(keyLight);

const fillLight = new THREE.DirectionalLight(0xdce8ff, 0.95);
fillLight.position.set(-90, 40, 60);
scene.add(fillLight);

const rimLight = new THREE.DirectionalLight(0xffffff, 1.15);
rimLight.position.set(-20, 95, -110);
scene.add(rimLight);

// Subtle matte desk disc for grounded resting/flexed poses
const deskGeo = new THREE.CircleGeometry(56, 72);
deskGeo.rotateX(-Math.PI / 2);
const deskMat = new THREE.MeshStandardMaterial({
  color: 0xc5cedb,
  roughness: 0.92,
  metalness: 0.0
});
const deskMesh = new THREE.Mesh(deskGeo, deskMat);
deskMesh.position.y = -0.08;
deskMesh.receiveShadow = true;
scene.add(deskMesh);

const redMat = new THREE.MeshStandardMaterial({
  color: 0xcf2626,
  roughness: 0.42,
  metalness: 0.04
});
const whiteMat = new THREE.MeshStandardMaterial({
  color: 0xf6f5f0,
  roughness: 0.56,
  metalness: 0.02
});

// Root rotated from CAD Z-up to Three.js Y-up
const root = new THREE.Group();
root.rotation.x = -Math.PI / 2;
scene.add(root);

const redMesh = new THREE.Mesh(new THREE.BufferGeometry(), redMat);
redMesh.castShadow = true;
redMesh.receiveShadow = true;
const whiteMesh = new THREE.Mesh(new THREE.BufferGeometry(), whiteMat);
whiteMesh.castShadow = true;
whiteMesh.receiveShadow = true;
root.add(redMesh, whiteMesh);

const stlLoader = new STLLoader();
const geoCache = new Map();

let currentMode = 'resting';
let coilOnly = false;
let loadSeq = 0;

async function loadGzipStl(url) {
  if (geoCache.has(url)) return geoCache.get(url);
  const promise = (async () => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} loading ${url}`);
    let buf;
    if (url.endsWith('.gz')) {
      if (typeof DecompressionStream === 'undefined') {
        throw new Error('Browser lacks gzip DecompressionStream');
      }
      const ds = new DecompressionStream('gzip');
      buf = await new Response(res.body.pipeThrough(ds)).arrayBuffer();
    } else {
      buf = await res.arrayBuffer();
    }
    const geom = stlLoader.parse(buf);
    geom.computeBoundingBox();
    geom.computeBoundingSphere();
    return geom;
  })();
  geoCache.set(url, promise);
  try {
    return await promise;
  } catch (err) {
    geoCache.delete(url);
    throw err;
  }
}

function frameCamera(modeKey) {
  const cfg = MODES[modeKey];
  const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
  const angle = Math.min(halfFov, Math.atan(Math.tan(halfFov) * camera.aspect));
  const dist = (cfg.radius / Math.sin(angle)) * 1.08;
  const dir = new THREE.Vector3(...cfg.dir).normalize();
  controls.target.set(...cfg.target);
  camera.position.copy(controls.target).addScaledVector(dir, dist);
  controls.minDistance = cfg.radius * 0.65;
  controls.maxDistance = dist * 2.8;
  controls.update();
}

function applyVisibility() {
  const cfg = MODES[currentMode];
  whiteMesh.visible = !coilOnly;
  deskMesh.visible = cfg.desk && !coilOnly;
  coilBtn.setAttribute('aria-pressed', String(coilOnly));
}

async function selectMode(modeKey) {
  if (!MODES[modeKey]) modeKey = 'resting';
  currentMode = modeKey;
  const seq = ++loadSeq;
  const cfg = MODES[modeKey];

  modeButtons.forEach(btn => {
    btn.setAttribute('aria-pressed', String(btn.dataset.mode === modeKey));
  });
  captionEl.textContent = cfg.caption;
  statusEl.textContent = 'Loading v7.1 CAD…';
  statusEl.hidden = false;

  try {
    const [redGeo, whiteGeo] = await Promise.all([
      loadGzipStl(cfg.red),
      loadGzipStl(cfg.white)
    ]);
    if (seq !== loadSeq) return;
    redMesh.geometry = redGeo;
    whiteMesh.geometry = whiteGeo;
    applyVisibility();
    frameCamera(modeKey);
    statusEl.hidden = true;
    window.__CAD_READY = { mode: modeKey, redTris: redGeo.attributes.position.count / 3, whiteTris: whiteGeo.attributes.position.count / 3 };
  } catch (err) {
    if (seq !== loadSeq) return;
    statusEl.textContent = 'Could not load model. Tap a view to retry.';
    console.error(err);
  }
}

modeButtons.forEach(btn => {
  btn.addEventListener('click', () => selectMode(btn.dataset.mode));
});

spinBtn.addEventListener('click', () => {
  controls.autoRotate = !controls.autoRotate;
  spinBtn.setAttribute('aria-pressed', String(controls.autoRotate));
});

coilBtn.addEventListener('click', () => {
  coilOnly = !coilOnly;
  applyVisibility();
});

resetBtn.addEventListener('click', () => {
  controls.autoRotate = false;
  spinBtn.setAttribute('aria-pressed', 'false');
  frameCamera(currentMode);
});

function handleResize() {
  const rect = canvas.parentElement.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  renderer.setSize(rect.width, rect.height, false);
  camera.aspect = rect.width / rect.height;
  camera.updateProjectionMatrix();
  frameCamera(currentMode);
}

new ResizeObserver(handleResize).observe(canvas.parentElement);

renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
});

const initialMode = new URLSearchParams(window.location.search).get('mode') || 'resting';
handleResize();
selectMode(initialMode);
