import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

type ThemeName = 'light' | 'dark';

interface OrbSatellite {
  group: THREE.Group;
  ring: THREE.Mesh;
  ring2?: THREE.Mesh;
  core: THREE.Mesh;
  basePos: THREE.Vector3;
  phase: number;
  speed: number;
  driftRadius: number;
}

interface PulseRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
}

interface ThemePalette {
  sky: number;
  fog: number;
  fogDensity: number;
  ridgeNear: number;
  ridgeMid: number;
  ridgeFar: number;
  sun: number;
  sunEmissive: number;
  hemiSky: number;
  hemiGround: number;
  keyColor: number;
  keyIntensity: number;
  rimColor: number;
  orbColor: number;
  orbAccent: number;
  metalColor: number;
  particleColor: number;
}

const PALETTES: Record<ThemeName, ThemePalette> = {
  light: {
    sky: 0xe3edf9,
    fog: 0xe6eef8,
    fogDensity: 0.0145,
    ridgeNear: 0xd3e3ec,
    ridgeMid: 0xc2d2ea,
    ridgeFar: 0xd8dff2,
    sun: 0xfff0c4,
    sunEmissive: 0xffe49c,
    hemiSky: 0xf4f8ff,
    hemiGround: 0xd7e4ef,
    keyColor: 0xfff2d6,
    keyIntensity: 2.0,
    rimColor: 0xaac4ff,
    orbColor: 0xeaf2ff,
    orbAccent: 0x99aff8,
    metalColor: 0xe6d4a8,
    particleColor: 0xffffff,
  },
  dark: {
    sky: 0x0e1627,
    fog: 0x101a2e,
    fogDensity: 0.016,
    ridgeNear: 0x162138,
    ridgeMid: 0x1f2f4e,
    ridgeFar: 0x2b3b60,
    sun: 0xeef2ff,
    sunEmissive: 0x9eb8f8,
    hemiSky: 0x5c78ad,
    hemiGround: 0x131d32,
    keyColor: 0xc8dafc,
    keyIntensity: 1.55,
    rimColor: 0x7b98f2,
    orbColor: 0x3b4f78,
    orbAccent: 0x8eaef8,
    metalColor: 0x9fb8eb,
    particleColor: 0xcddcff,
  },
};

const WORKSPACE_CAM: Record<string, [number, number, number]> = {
  planner: [0, 2.2, 22],
  health: [-2.4, 2.8, 21],
  movement: [2.8, 1.9, 20.5],
  study: [0.6, 3.8, 20],
  todo: [-1.5, 2.1, 22.5],
  journal: [0.9, 2.7, 21.8],
  life: [1.8, 3.1, 21.5],
  money: [-2.0, 1.8, 21.5],
  notes: [2.2, 2.6, 22],
};

// Reusable math objects (zero GC in loop)
const _tmpColor = new THREE.Color();
const _targetColor = new THREE.Color();
const _vec3 = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function buildRidgeGeometry(
  width: number,
  depth: number,
  segX: number,
  segZ: number,
  amp: number,
  freq: number,
  seed: number,
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const edgeFade = Math.max(0, 1 - Math.abs(z) / (depth * 0.56));
    const h =
      (Math.sin(x * freq + seed) * 0.55 +
        Math.sin(x * freq * 2.13 + seed * 1.7 + z * 0.08) * 0.28 +
        Math.cos(x * freq * 0.45 - seed * 0.9) * 0.42 +
        Math.sin(z * 0.12 + x * 0.09) * 0.18) *
      amp *
      (0.35 + edgeFade * 0.85);
    const sideLift = Math.pow(Math.abs(x) / (width * 0.52), 1.6) * amp * 0.42;
    pos.setY(i, Math.max(-2, h + sideLift));
  }
  geo.computeVertexNormals();
  return geo;
}

export interface Background3DController {
  setTheme: (theme: ThemeName) => void;
  setWorkspace: (workspace: string) => void;
  triggerPulse: (intensity?: number) => void;
  setEnabled: (enabled: boolean) => void;
  dispose: () => void;
}

export function initBackground3D(): Background3DController | null {
  if (typeof window === 'undefined') return null;

  const isSoftwareGl = detectSoftwareGl();
  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const mount = document.createElement('div');
  mount.id = 'bg-3d-layer';
  mount.setAttribute('aria-hidden', 'true');
  document.body.prepend(mount);

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: false,
      powerPreference: 'high-performance',
    });
  } catch {
    mount.remove();
    return null;
  }

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = false;
  mount.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  let activeTheme: ThemeName =
    document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  const initialPal = PALETTES[activeTheme];
  scene.background = new THREE.Color(initialPal.sky);
  const fog = new THREE.FogExp2(initialPal.fog, initialPal.fogDensity);
  scene.fog = fog;

  // Studio environment reflections for glass orbs and metallic rings
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(
    48,
    window.innerWidth / window.innerHeight,
    0.5,
    180,
  );
  camera.position.set(0, 2.2, 22);

  // Lighting rig (warm key + cool hemisphere fill + subtle rim)
  const hemiLight = new THREE.HemisphereLight(
    initialPal.hemiSky,
    initialPal.hemiGround,
    1.45,
  );
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(
    initialPal.keyColor,
    initialPal.keyIntensity,
  );
  keyLight.position.set(14, 18, 12);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(initialPal.rimColor, 0.9);
  rimLight.position.set(-16, 8, -14);
  scene.add(rimLight);

  // 1. Layered sculpted mountain ridges fading seamlessly into fog
  const matNear = new THREE.MeshStandardMaterial({
    color: initialPal.ridgeNear,
    roughness: 0.92,
    metalness: 0.02,
    flatShading: true,
  });
  const matMid = new THREE.MeshStandardMaterial({
    color: initialPal.ridgeMid,
    roughness: 0.88,
    metalness: 0.04,
    flatShading: true,
  });
  const matFar = new THREE.MeshStandardMaterial({
    color: initialPal.ridgeFar,
    roughness: 0.84,
    metalness: 0.05,
    flatShading: true,
  });

  const ridgeNear = new THREE.Mesh(
    buildRidgeGeometry(120, 24, 52, 12, 3.6, 0.11, 0.4),
    matNear,
  );
  ridgeNear.position.set(0, -6.2, -10);
  scene.add(ridgeNear);

  const ridgeMid = new THREE.Mesh(
    buildRidgeGeometry(148, 30, 56, 12, 5.8, 0.085, 2.3),
    matMid,
  );
  ridgeMid.position.set(0, -5.2, -26);
  scene.add(ridgeMid);

  const ridgeFar = new THREE.Mesh(
    buildRidgeGeometry(180, 36, 56, 12, 8.2, 0.068, 4.1),
    matFar,
  );
  ridgeFar.position.set(0, -4.0, -46);
  scene.add(ridgeFar);

  // 2. Soft horizon Sun / Moon orb assembly (multi-part group with atmospheric halo)
  const sunGroup = new THREE.Group();
  sunGroup.position.set(14, 5.6, -42);
  const sunMat = new THREE.MeshStandardMaterial({
    color: initialPal.sun,
    emissive: initialPal.sunEmissive,
    emissiveIntensity: 0.72,
    roughness: 0.45,
    metalness: 0.0,
  });
  const sunCore = new THREE.Mesh(new THREE.SphereGeometry(4.4, 32, 32), sunMat);
  sunGroup.add(sunCore);

  const haloMat = new THREE.MeshBasicMaterial({
    color: initialPal.sunEmissive,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });
  const sunHalo1 = new THREE.Mesh(new THREE.SphereGeometry(6.8, 28, 28), haloMat);
  const sunHalo2 = new THREE.Mesh(new THREE.SphereGeometry(10.5, 24, 24), haloMat.clone());
  (sunHalo2.material as THREE.MeshBasicMaterial).opacity = 0.09;
  sunGroup.add(sunHalo1, sunHalo2);
  scene.add(sunGroup);

  // 3. Composite floating sculptural satellites (frosted glass spheres + metallic orbital rings + faceted inner core)
  const orbGlassMat = new THREE.MeshPhysicalMaterial({
    color: initialPal.orbColor,
    roughness: 0.24,
    metalness: 0.08,
    clearcoat: 0.9,
    clearcoatRoughness: 0.16,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const orbCoreMat = new THREE.MeshStandardMaterial({
    color: initialPal.orbAccent,
    emissive: initialPal.orbAccent,
    emissiveIntensity: 0.32,
    roughness: 0.35,
    metalness: 0.22,
  });
  const metalRingMat = new THREE.MeshStandardMaterial({
    color: initialPal.metalColor,
    roughness: 0.22,
    metalness: 0.85,
  });

  const satellites: OrbSatellite[] = [];
  const orbSpecs: Array<{ pos: [number, number, number]; scale: number; dual?: boolean; speed: number }> = [
    { pos: [-11.5, 4.4, -4], scale: 1.35, dual: true, speed: 0.42 },
    { pos: [12.2, 3.6, -7], scale: 1.1, dual: false, speed: 0.52 },
    { pos: [-5.8, -1.6, -12], scale: 0.85, dual: false, speed: 0.65 },
    { pos: [7.8, -1.1, -14], scale: 0.95, dual: true, speed: 0.38 },
    { pos: [2.2, 5.8, -16], scale: 1.15, dual: false, speed: 0.47 },
    { pos: [-15.2, 0.8, -19], scale: 1.4, dual: false, speed: 0.33 },
    { pos: [16.4, 6.2, -22], scale: 1.5, dual: true, speed: 0.28 },
  ];

  orbSpecs.forEach((spec, i) => {
    const group = new THREE.Group();
    group.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
    group.scale.setScalar(spec.scale);

    const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(1.15, 2), orbGlassMat);
    shell.renderOrder = 2;
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.46, 0), orbCoreMat);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.62, 0.045, 14, 64), metalRingMat);
    ring.rotation.x = Math.PI * 0.38 + i * 0.22;
    ring.rotation.y = i * 0.4;
    group.add(core, shell, ring);

    let ring2: THREE.Mesh | undefined;
    if (spec.dual) {
      ring2 = new THREE.Mesh(new THREE.TorusGeometry(1.98, 0.028, 12, 64), metalRingMat);
      ring2.rotation.x = -Math.PI * 0.28;
      ring2.rotation.z = Math.PI * 0.2;
      group.add(ring2);
    }

    // Tiny orbital moon pearl
    const moon = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 16), sunMat);
    moon.position.set(1.62, 0, 0);
    ring.add(moon);

    scene.add(group);
    satellites.push({
      group,
      ring,
      ring2,
      core,
      basePos: new THREE.Vector3(spec.pos[0], spec.pos[1], spec.pos[2]),
      phase: i * 1.15,
      speed: spec.speed,
      driftRadius: 0.55 + (i % 3) * 0.18,
    });
  });

  // 4. Shimmering drifting sky dust / stars
  const particleCount = 180;
  const pGeo = new THREE.BufferGeometry();
  const pPositions = new Float32Array(particleCount * 3);
  const pBase = new Float32Array(particleCount * 3);
  for (let i = 0; i < particleCount; i++) {
    const x = (Math.random() - 0.5) * 76;
    const y = (Math.random() - 0.32) * 32;
    const z = -Math.random() * 52 + 6;
    pPositions[i * 3] = pBase[i * 3] = x;
    pPositions[i * 3 + 1] = pBase[i * 3 + 1] = y;
    pPositions[i * 3 + 2] = pBase[i * 3 + 2] = z;
  }
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
  const pMat = new THREE.PointsMaterial({
    color: initialPal.particleColor,
    size: 0.24,
    transparent: true,
    opacity: activeTheme === 'dark' ? 0.78 : 0.62,
    depthWrite: false,
  });
  const particles = new THREE.Points(pGeo, pMat);
  scene.add(particles);

  // 5. Interactive click / completion pulse rings
  const pulses: PulseRing[] = [];
  const spawnPulse = (x: number, y: number, z: number, intensity = 1) => {
    const mat = new THREE.MeshBasicMaterial({
      color: activeTheme === 'dark' ? 0xa6c4ff : 0xffffff,
      transparent: true,
      opacity: 0.55 * intensity,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.62, 48), mat);
    mesh.position.set(x, y, z);
    mesh.lookAt(camera.position);
    scene.add(mesh);
    pulses.push({ mesh, mat, age: 0, maxAge: 1.6 });
  };

  // Interactive pointer tracking + gentle parallax target
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  const camTarget = new THREE.Vector3(0, 2.2, 22);
  let enabled = true;
  let pulseEnergy = 0;

  const onPointerMove = (e: PointerEvent) => {
    pointer.tx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    pointer.ty = -((e.clientY / Math.max(1, window.innerHeight)) * 2 - 1);
  };
  const onPointerDown = (e: PointerEvent) => {
    const t = e.target as HTMLElement | null;
    // Trigger subtle 3D ripple when clicking airy sky background or buttons
    if (t && (t === document.body || t.classList.contains('main') || t.classList.contains('app'))) {
      const wx = ((e.clientX / window.innerWidth) * 2 - 1) * 14;
      const wy = -((e.clientY / window.innerHeight) * 2 - 1) * 7 + 1;
      spawnPulse(wx, wy, -6, 0.9);
      pulseEnergy = Math.min(1, pulseEnergy + 0.45);
    }
  };
  const onResize = () => {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  };
  const onCustomPulse = (e: Event) => {
    const detail = (e as CustomEvent<{ intensity?: number }>).detail;
    const power = detail?.intensity ?? 1;
    pulseEnergy = Math.min(1.4, pulseEnergy + 0.6 * power);
    spawnPulse(pointer.x * 6, pointer.y * 3 + 1.5, -5, 0.75 * power);
  };

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerdown', onPointerDown, { passive: true });
  window.addEventListener('resize', onResize, { passive: true });
  window.addEventListener('dty:pulse', onCustomPulse);

  // Frame loop with software-WebGL afterDraw pacing
  let frameId = 0;
  let disposed = false;
  let lastTs = performance.now();
  let elapsed = 0;

  function afterDraw(cb: () => void) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (!gl.fenceSync) {
      frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        frameId = window.setTimeout(cb, 80);
      }
    };
    frameId = window.setTimeout(poll, 5);
  }

  function dampColor(current: THREE.Color, targetHex: number, lambda: number, dt: number) {
    _targetColor.setHex(targetHex);
    const alpha = 1 - Math.exp(-lambda * dt);
    current.lerp(_targetColor, alpha);
  }

  function tick() {
    if (disposed) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
    lastTs = now;
    if (enabled && !prefersReduced) elapsed += dt;

    const pal = PALETTES[activeTheme];
    dampColor(scene.background as THREE.Color, pal.sky, 3.8, dt);
    dampColor(fog.color, pal.fog, 3.8, dt);
    fog.density = THREE.MathUtils.damp(fog.density, pal.fogDensity, 3.5, dt);
    dampColor(matNear.color, pal.ridgeNear, 3.8, dt);
    dampColor(matMid.color, pal.ridgeMid, 3.8, dt);
    dampColor(matFar.color, pal.ridgeFar, 3.8, dt);
    dampColor(sunMat.color, pal.sun, 3.8, dt);
    dampColor(sunMat.emissive, pal.sunEmissive, 3.8, dt);
    dampColor(haloMat.color, pal.sunEmissive, 3.8, dt);
    dampColor(hemiLight.color, pal.hemiSky, 3.8, dt);
    dampColor(hemiLight.groundColor, pal.hemiGround, 3.8, dt);
    dampColor(keyLight.color, pal.keyColor, 3.8, dt);
    keyLight.intensity = THREE.MathUtils.damp(keyLight.intensity, pal.keyIntensity, 3.8, dt);
    dampColor(rimLight.color, pal.rimColor, 3.8, dt);
    dampColor(orbGlassMat.color, pal.orbColor, 3.8, dt);
    dampColor(orbCoreMat.color, pal.orbAccent, 3.8, dt);
    dampColor(orbCoreMat.emissive, pal.orbAccent, 3.8, dt);
    dampColor(metalRingMat.color, pal.metalColor, 3.8, dt);
    dampColor(pMat.color, pal.particleColor, 3.8, dt);
    pMat.opacity = THREE.MathUtils.damp(
      pMat.opacity,
      activeTheme === 'dark' ? 0.8 : 0.65,
      3.5,
      dt,
    );

    pointer.x = THREE.MathUtils.damp(pointer.x, pointer.tx, 3.2, dt);
    pointer.y = THREE.MathUtils.damp(pointer.y, pointer.ty, 3.2, dt);
    pulseEnergy = THREE.MathUtils.damp(pulseEnergy, 0, 2.2, dt);

    // Smoothly glide camera with workspace preset + mouse parallax
    _vec3.set(
      camTarget.x + pointer.x * 2.1,
      camTarget.y + pointer.y * 1.15,
      camTarget.z,
    );
    camera.position.x = THREE.MathUtils.damp(camera.position.x, _vec3.x, 2.5, dt);
    camera.position.y = THREE.MathUtils.damp(camera.position.y, _vec3.y, 2.5, dt);
    camera.position.z = THREE.MathUtils.damp(camera.position.z, _vec3.z, 2.5, dt);
    camera.lookAt(pointer.x * 0.9, pointer.y * 0.5 + 0.6, -22);

    // Gentle mountain wave breathing + subtle parallax shift
    ridgeNear.position.x = pointer.x * -0.55;
    ridgeMid.position.x = pointer.x * -0.25;
    sunGroup.position.y = 5.6 + Math.sin(elapsed * 0.25) * 0.45 + pulseEnergy * 0.5;
    sunHalo1.scale.setScalar(1 + Math.sin(elapsed * 0.9) * 0.04 + pulseEnergy * 0.15);

    // Animate sculptural floating satellites
    for (let i = 0; i < satellites.length; i++) {
      const sat = satellites[i];
      const t = elapsed * sat.speed + sat.phase;
      sat.group.position.x =
        sat.basePos.x + Math.cos(t * 0.7) * sat.driftRadius + pointer.x * (0.4 + i * 0.08);
      sat.group.position.y =
        sat.basePos.y + Math.sin(t) * (sat.driftRadius * 0.85) + pointer.y * 0.35;
      sat.ring.rotation.z += dt * (0.28 + pulseEnergy * 0.85);
      sat.ring.rotation.x += dt * 0.08;
      if (sat.ring2) sat.ring2.rotation.y -= dt * (0.24 + pulseEnergy * 0.6);
      sat.core.rotation.y += dt * (0.45 + pulseEnergy * 1.2);
      sat.core.rotation.x += dt * 0.25;
      const bounce = 1 + pulseEnergy * 0.1;
      sat.core.scale.setScalar(bounce);
    }

    // Drift sky dust/stars slowly
    const posAttr = pGeo.attributes.position as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    for (let i = 0; i < particleCount; i++) {
      const idx = i * 3;
      arr[idx] = pBase[idx] + Math.sin(elapsed * 0.18 + i * 0.7) * 1.2 + pointer.x * 0.7;
      arr[idx + 1] = pBase[idx + 1] + Math.cos(elapsed * 0.15 + i * 0.5) * 0.8;
    }
    posAttr.needsUpdate = true;

    // Expand and fade pulse rings
    for (let i = pulses.length - 1; i >= 0; i--) {
      const p = pulses[i];
      p.age += dt;
      const prog = p.age / p.maxAge;
      if (prog >= 1) {
        scene.remove(p.mesh);
        p.mesh.geometry.dispose();
        p.mat.dispose();
        pulses.splice(i, 1);
      } else {
        const s = 1 + prog * 14;
        p.mesh.scale.setScalar(s);
        p.mat.opacity = (1 - prog) * 0.42;
      }
    }

    // Sync color hint in case theme changed externally
    const domTheme: ThemeName =
      document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
    if (domTheme !== activeTheme) activeTheme = domTheme;

    _tmpColor.setHex(pal.sky);
    renderer.render(scene, camera);

    if (isSoftwareGl) afterDraw(tick);
    else frameId = requestAnimationFrame(tick);
  }

  tick();

  return {
    setTheme(theme) {
      activeTheme = theme;
    },
    setWorkspace(workspace) {
      const coords = WORKSPACE_CAM[workspace] || WORKSPACE_CAM.planner;
      camTarget.set(coords[0], coords[1], coords[2]);
      pulseEnergy = Math.min(1, pulseEnergy + 0.3);
    },
    triggerPulse(intensity = 1) {
      pulseEnergy = Math.min(1.4, pulseEnergy + 0.65 * intensity);
      spawnPulse(pointer.x * 5, pointer.y * 2.5 + 1.2, -5, 0.85 * intensity);
    },
    setEnabled(next) {
      enabled = next;
      mount.style.opacity = next ? '1' : '0';
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('dty:pulse', onCustomPulse);
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.geometry?.dispose();
          const m = mesh.material;
          if (Array.isArray(m)) m.forEach((item) => item.dispose());
          else m?.dispose();
        }
      });
      pGeo.dispose();
      pMat.dispose();
      envTex.dispose();
      renderer.dispose();
      mount.remove();
    },
  };
}
