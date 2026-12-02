import * as THREE from 'three';
import type { ObstacleState, RoleDefinition, TaskDefinition } from './types';

export interface ActorRig {
  group: THREE.Group;
  update: (time: number, running: boolean, sliding: boolean, airborne: boolean) => void;
  nameplate?: THREE.Mesh;
  randomizeVest?: () => void;
}

const geometries = new Map<string, THREE.BufferGeometry>();
const materials = new Map<number, THREE.MeshLambertMaterial>();
const labelMaterials = new Map<string, THREE.MeshBasicMaterial>();

function material(color: number): THREE.MeshLambertMaterial {
  let value = materials.get(color);
  if (!value) {
    value = new THREE.MeshLambertMaterial({ color, flatShading: true });
    materials.set(color, value);
  }
  return value;
}

function boxGeometry(width: number, height: number, depth: number): THREE.BufferGeometry {
  const key = `box:${width}:${height}:${depth}`;
  let geometry = geometries.get(key);
  if (!geometry) {
    geometry = new THREE.BoxGeometry(width, height, depth);
    geometries.set(key, geometry);
  }
  return geometry;
}

function planeGeometry(width: number, height: number): THREE.BufferGeometry {
  const key = `plane:${width}:${height}`;
  let geometry = geometries.get(key);
  if (!geometry) {
    geometry = new THREE.PlaneGeometry(width, height);
    geometries.set(key, geometry);
  }
  return geometry;
}

function box(width: number, height: number, depth: number, color: number): THREE.Mesh {
  return new THREE.Mesh(boxGeometry(width, height, depth), material(color));
}

function cylinder(radiusTop: number, radiusBottom: number, height: number, color: number, segments = 6): THREE.Mesh {
  const key = `cylinder:${radiusTop}:${radiusBottom}:${height}:${segments}`;
  let geometry = geometries.get(key);
  if (!geometry) {
    geometry = new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments);
    geometries.set(key, geometry);
  }
  return new THREE.Mesh(geometry, material(color));
}

function addBox(parent: THREE.Object3D, width: number, height: number, depth: number, color: number, x: number, y: number, z: number): THREE.Mesh {
  const mesh = box(width, height, depth, color);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function labelMaterial(text: string, textureWidth = 1024): THREE.MeshBasicMaterial {
  const key = `${textureWidth}:${text}`;
  let result = labelMaterials.get(key);
  if (result) return result;
  const canvas = document.createElement('canvas');
  canvas.width = textureWidth;
  canvas.height = 192;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D недоступен');
  context.imageSmoothingEnabled = true;
  context.fillStyle = '#171c2c';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = '#ffd166';
  context.lineWidth = 10;
  context.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);
  context.fillStyle = '#f7f2df';
  const fontSize = text.length > 18 ? 64 : text.length > 12 ? 78 : 92;
  context.font = `700 ${fontSize}px system-ui, sans-serif`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text, canvas.width / 2, canvas.height / 2 + 4);
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.SRGBColorSpace;
  result = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide, toneMapped: false });
  labelMaterials.set(key, result);
  return result;
}

function addLabel(parent: THREE.Group, text: string, y: number, z: number): THREE.Mesh {
  const width = Math.min(4.6, Math.max(2.6, text.length * 0.22));
  const height = width * (192 / 1024);
  const label = new THREE.Mesh(planeGeometry(width, height), labelMaterial(text));
  label.position.set(0, y, z);
  parent.add(label);
  return label;
}

export function createSamsonovPickup(role: RoleDefinition): THREE.Group {
  const pickup = new THREE.Group();
  const actor = createActor(role, false, false);
  actor.group.rotation.y = Math.PI;
  pickup.add(actor.group);
  addBox(pickup, 0.53, 0.36, 0.1, 0xffc857, 0.60, 1.05, 0.25);
  addLabel(pickup, 'Делегировать Самсонову', 3.45, 0);
  return pickup;
}

function createBossVest(body: THREE.Group): () => void {
  const orange = 0xff6900;
  const lime = 0xc0ff00;
  const reflective = 0xe1e6ec;
  const panels = [addBox(body, 0.94, 0.96, 0.06, orange, 0, 1.49, 0.28)];
  for (const side of [-1, 1]) {
    panels.push(
      addBox(body, 0.35, 0.96, 0.06, orange, side * 0.29, 1.49, -0.28),
      addBox(body, 0.35, 0.06, 0.56, orange, side * 0.29, 1.96, 0),
    );
    addBox(body, 0.09, 0.29, 0.016, reflective, side * 0.29, 1.81, 0.315);
    addBox(body, 0.09, 0.82, 0.016, reflective, side * 0.29, 1.5, -0.315);
  }
  for (const y of [1.13, 1.29]) {
    addBox(body, 0.94, 0.08, 0.016, reflective, 0, y, 0.315);
  }
  const badge = new THREE.Mesh(planeGeometry(0.76, 0.24), labelMaterial('МГГТ', 384));
  badge.position.set(0, 1.52, 0.32);
  body.add(badge);
  return () => {
    const fabric = material(Math.random() < 0.5 ? orange : lime);
    for (const panel of panels) panel.material = fabric;
  };
}

export function createActor(role: RoleDefinition, isBoss = false, showName = true): ActorRig {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const primary = isBoss ? 0x3b2535 : role.id === 'sidorov' || role.id === 'skachkov' ? 0x6b7280 : role.id === 'tikhonova' ? 0xf7f2df : role.id === 'strunnikova' ? 0x1a1a1a : role.id === 'samsonov' ? 0x1e3a5a : role.primaryColor;
  const accent = isBoss ? 0xff6b6b : role.accentColor;
  const skin = isBoss ? 0xd6a077 : role.skinColor ?? 0xe6b58c;
  const dark = 0x202435;
  const hair = role.id === 'sidorov' ? 0x1f1a1a : role.id === 'skachkov' ? 0xd4b48a : role.id === 'tikhonova' ? 0xa89070 : role.id === 'strunnikova' ? 0x3a2b2b : role.id === 'samsonov' ? 0x8a5a3a : role.hairColor ?? 0x3a2b2b;

  addBox(body, 0.92, 1.05, 0.54, primary, 0, 1.48, 0);
  addBox(body, 0.78, 0.72, 0.72, skin, 0, 2.36, 0);
  addBox(body, 0.84, 0.2, 0.78, isBoss ? 0x6b6570 : hair, 0, 2.77, -0.02);
  addBox(body, 0.11, 0.09, 0.04, dark, -0.18, 2.4, -0.375);
  addBox(body, 0.11, 0.09, 0.04, dark, 0.18, 2.4, -0.375);
  addBox(body, 0.12, 0.16, 0.08, skin, 0, 2.26, -0.4);
  addBox(body, 0.2, 0.05, 0.04, 0xb55a5a, 0, 2.12, -0.38);

  const leftArm = new THREE.Group();
  const rightArm = new THREE.Group();
  leftArm.position.set(-0.59, 1.93, 0);
  rightArm.position.set(0.59, 1.93, 0);
  addBox(leftArm, 0.25, 0.88, 0.28, primary, 0, -0.4, 0);
  addBox(rightArm, 0.25, 0.88, 0.28, primary, 0, -0.4, 0);
  addBox(leftArm, 0.24, 0.22, 0.27, skin, 0, -0.88, 0);
  addBox(rightArm, 0.24, 0.22, 0.27, skin, 0, -0.88, 0);
  body.add(leftArm, rightArm);

  const leftLeg = new THREE.Group();
  const rightLeg = new THREE.Group();
  leftLeg.position.set(-0.25, 0.98, 0);
  rightLeg.position.set(0.25, 0.98, 0);
  addBox(leftLeg, 0.34, 0.88, 0.38, dark, 0, -0.43, 0);
  addBox(rightLeg, 0.34, 0.88, 0.38, dark, 0, -0.43, 0);
  addBox(leftLeg, 0.37, 0.2, 0.58, 0x151923, 0, -0.88, -0.1);
  addBox(rightLeg, 0.37, 0.2, 0.58, 0x151923, 0, -0.88, -0.1);
  body.add(leftLeg, rightLeg);

  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.72, 12),
    new THREE.MeshBasicMaterial({ color: 0x101522, transparent: true, opacity: 0.24, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.015;
  group.add(shadow);

  let randomizeVest: (() => void) | undefined;
  if (isBoss) {
    addBox(body, 0.14, 0.72, 0.04, accent, 0, 1.53, -0.29);
    addBox(body, 0.72, 0.9, 0.12, 0xc28b45, 0.83, 1.03, 0);
    randomizeVest = createBossVest(body);
    randomizeVest();
    body.scale.setScalar(1.12);
  } else if (role.id === 'sidorov') {
    createSidorovDetails(body, hair, dark);
  } else if (role.id === 'tikhonova') {
    createTikhonovaDetails(body, hair, dark);
    createStroller(group);
  } else if (role.id === 'stukalov') {
    createStukalovDetails(body, dark);
  } else if (role.id === 'chernyshev') {
    createChernyshevDetails(body, dark);
  } else if (role.id === 'skachkov') {
    createSidorovDetails(body, hair, dark);
    addEarrings(body);
  } else if (role.id === 'strunnikova') {
    createStrunnikovaDetails(body, hair, dark);
  } else if (role.id === 'samsonov') {
    createSamsonovDetails(body, hair, dark);
  } else {
    addBox(body, 0.62, 0.78, 0.2, 0x263043, 0, 1.45, 0.38);
    addBox(body, 0.14, 0.55, 0.2, accent, -0.48, 2.38, 0);
    addBox(body, 0.14, 0.55, 0.2, accent, 0.48, 2.38, 0);
    addBox(body, 0.88, 0.1, 0.15, accent, 0, 2.78, 0);
  }
  const nameplate = !isBoss && showName
    ? addLabel(group, role.id === 'secret' ? 'Александр Борисов' : role.name, 3.45, 0)
    : undefined;

  return {
    group,
    nameplate,
    randomizeVest,
    update(time, running, sliding, airborne) {
      const stride = running ? Math.sin(time * 12) * 0.72 : 0;
      leftArm.rotation.x = airborne ? -1.2 : stride;
      rightArm.rotation.x = airborne ? -1.2 : -stride;
      leftLeg.rotation.x = airborne ? 0.45 : -stride;
      rightLeg.rotation.x = airborne ? -0.45 : stride;
      body.position.y = running && !airborne ? Math.abs(Math.sin(time * 12)) * 0.06 : 0;
      const baseScale = isBoss ? 1.12 : 1;
      body.scale.set(baseScale, baseScale * (sliding ? 0.56 : 1), baseScale);
      body.rotation.x = sliding ? -0.35 : 0;
      shadow.scale.setScalar(airborne ? 0.72 : 1);
    },
  };
}

function createStukalovDetails(body: THREE.Group, dark: number): void {
  const cap = 0x151515;
  const beard = 0x4a3a2f;
  const frame = 0xc9b47a;

  addBox(body, 0.88, 0.22, 0.82, cap, 0, 2.84, -0.02);
  addBox(body, 0.86, 0.08, 0.32, cap, 0, 2.7, -0.44);
  addBox(body, 0.18, 0.08, 0.18, cap, 0, 2.96, 0);

  addBox(body, 0.62, 0.3, 0.08, beard, 0, 2.05, -0.39);
  addBox(body, 0.44, 0.16, 0.08, beard, 0, 1.88, -0.35);
  addBox(body, 0.18, 0.08, 0.05, beard, 0, 2.22, -0.4);
  addBox(body, 0.16, 0.18, 0.06, beard, -0.3, 2.14, -0.37);
  addBox(body, 0.16, 0.18, 0.06, beard, 0.3, 2.14, -0.37);

  const lensGeometry = new THREE.TorusGeometry(0.2, 0.03, 4, 12);
  const leftLens = new THREE.Mesh(lensGeometry, material(frame));
  leftLens.position.set(-0.2, 2.4, -0.42);
  body.add(leftLens);
  const rightLens = new THREE.Mesh(lensGeometry, material(frame));
  rightLens.position.set(0.2, 2.4, -0.42);
  body.add(rightLens);
  addBox(body, 0.16, 0.03, 0.03, frame, 0, 2.4, -0.42);
  addBox(body, 0.03, 0.03, 0.16, frame, -0.4, 2.4, -0.34);
  addBox(body, 0.03, 0.03, 0.16, frame, 0.4, 2.4, -0.34);

  addBox(body, 0.2, 0.05, 0.04, dark, -0.2, 2.56, -0.375);
  addBox(body, 0.2, 0.05, 0.04, dark, 0.2, 2.56, -0.375);
}

function createChernyshevDetails(body: THREE.Group, dark: number): void {
  const hair = 0x2a2420;
  const beard = 0x4a3a2f;
  const frame = 0xc9b47a;

  addBox(body, 0.88, 0.18, 0.82, hair, 0, 2.82, -0.02);
  addBox(body, 0.2, 0.22, 0.2, hair, -0.3, 2.92, -0.1);
  addBox(body, 0.16, 0.26, 0.16, hair, 0.05, 2.95, 0.05);
  addBox(body, 0.18, 0.2, 0.18, hair, 0.32, 2.9, -0.05);
  addBox(body, 0.14, 0.24, 0.14, hair, -0.12, 2.88, -0.28);
  addBox(body, 0.16, 0.18, 0.16, hair, 0.2, 2.86, -0.25);

  addBox(body, 0.62, 0.3, 0.08, beard, 0, 2.05, -0.39);
  addBox(body, 0.44, 0.16, 0.08, beard, 0, 1.88, -0.35);
  addBox(body, 0.18, 0.08, 0.05, beard, 0, 2.22, -0.4);
  addBox(body, 0.16, 0.18, 0.06, beard, -0.3, 2.14, -0.37);
  addBox(body, 0.16, 0.18, 0.06, beard, 0.3, 2.14, -0.37);

  const lensGeometry = new THREE.TorusGeometry(0.24, 0.035, 4, 12);
  const leftLens = new THREE.Mesh(lensGeometry, material(frame));
  leftLens.position.set(-0.22, 2.4, -0.44);
  body.add(leftLens);
  const rightLens = new THREE.Mesh(lensGeometry, material(frame));
  rightLens.position.set(0.22, 2.4, -0.44);
  body.add(rightLens);
  addBox(body, 0.18, 0.03, 0.03, frame, 0, 2.4, -0.44);
  addBox(body, 0.03, 0.03, 0.18, frame, -0.46, 2.4, -0.34);
  addBox(body, 0.03, 0.03, 0.18, frame, 0.46, 2.4, -0.34);

  addBox(body, 0.2, 0.05, 0.04, dark, -0.22, 2.56, -0.375);
  addBox(body, 0.2, 0.05, 0.04, dark, 0.22, 2.56, -0.375);
}

function createSamsonovDetails(body: THREE.Group, hair: number, dark: number): void {
  const beard = 0x9a6a4a;
  const shirt = 0xc5e0e6;
  const chain = 0xd8d8d8;

  addBox(body, 0.86, 0.16, 0.8, hair, 0, 2.82, -0.02);
  addBox(body, 0.42, 0.14, 0.12, hair, -0.2, 2.7, -0.36);
  addBox(body, 0.3, 0.12, 0.1, hair, 0.24, 2.72, -0.34);
  addBox(body, 0.16, 0.1, 0.1, hair, 0.38, 2.74, -0.3);

  addBox(body, 0.62, 0.3, 0.08, beard, 0, 2.05, -0.39);
  addBox(body, 0.44, 0.16, 0.08, beard, 0, 1.88, -0.35);
  addBox(body, 0.18, 0.08, 0.05, beard, 0, 2.22, -0.4);
  addBox(body, 0.16, 0.18, 0.06, beard, -0.3, 2.14, -0.37);
  addBox(body, 0.16, 0.18, 0.06, beard, 0.3, 2.14, -0.37);

  addBox(body, 0.2, 0.05, 0.04, dark, -0.18, 2.5, -0.375);
  addBox(body, 0.2, 0.05, 0.04, dark, 0.18, 2.5, -0.375);

  addBox(body, 0.46, 0.88, 0.06, shirt, 0, 1.48, -0.28);
  addBox(body, 0.2, 0.16, 0.05, shirt, 0, 1.94, -0.28);
  addBox(body, 0.04, 0.3, 0.03, chain, 0, 1.68, -0.32);
  addBox(body, 0.12, 0.04, 0.03, chain, 0, 1.6, -0.32);
  addBox(body, 0.04, 0.16, 0.03, chain, 0, 1.56, -0.32);
}

function createStrunnikovaDetails(body: THREE.Group, hair: number, dark: number): void {
  addBox(body, 0.86, 0.16, 0.8, hair, 0, 2.82, -0.02);
  addBox(body, 0.82, 0.5, 0.12, hair, 0, 2.5, 0.34);
  addBox(body, 0.2, 0.95, 0.2, hair, -0.42, 2.05, 0.05);
  addBox(body, 0.2, 0.95, 0.2, hair, 0.42, 2.05, 0.05);
  addBox(body, 0.24, 0.55, 0.16, hair, -0.36, 1.65, 0.1);
  addBox(body, 0.24, 0.55, 0.16, hair, 0.36, 1.65, 0.1);
  addBox(body, 0.2, 0.05, 0.04, dark, -0.18, 2.5, -0.375);
  addBox(body, 0.2, 0.05, 0.04, dark, 0.18, 2.5, -0.375);

  addBox(body, 0.3, 0.28, 0.05, 0xe6b58c, 0, 1.88, -0.28);

  addBox(body, 0.12, 0.14, 0.12, 0x151923, -0.25, 0.05, 0.12);
  addBox(body, 0.12, 0.14, 0.12, 0x151923, 0.25, 0.05, 0.12);
}

function createTikhonovaDetails(body: THREE.Group, hair: number, dark: number): void {
  addBox(body, 0.86, 0.16, 0.8, hair, 0, 2.82, -0.02);
  addBox(body, 0.82, 0.5, 0.12, hair, 0, 2.5, 0.34);
  addBox(body, 0.2, 0.95, 0.2, hair, -0.42, 2.05, 0.05);
  addBox(body, 0.2, 0.95, 0.2, hair, 0.42, 2.05, 0.05);
  addBox(body, 0.24, 0.55, 0.16, hair, -0.36, 1.65, 0.1);
  addBox(body, 0.24, 0.55, 0.16, hair, 0.36, 1.65, 0.1);
  addBox(body, 0.2, 0.05, 0.04, dark, -0.18, 2.5, -0.375);
  addBox(body, 0.2, 0.05, 0.04, dark, 0.18, 2.5, -0.375);
  addBox(body, 0.92, 0.14, 0.56, 0xe8e0d0, 0, 1.98, 0);
}

function createStroller(parent: THREE.Group): void {
  const stroller = new THREE.Group();
  stroller.position.set(0.95, 0, -0.35);
  stroller.rotation.y = -0.2;
  parent.add(stroller);

  const frame = 0x566078;
  const fabric = 0xd89bb0;
  const skin = 0xe6b58c;
  const hair = 0x6b4a3a;

  addBox(stroller, 0.72, 0.28, 0.95, fabric, 0, 0.72, 0);
  addBox(stroller, 0.72, 0.1, 0.95, 0xf0e6dd, 0, 0.9, 0);
  addBox(stroller, 0.76, 0.08, 0.55, fabric, 0, 1.12, -0.18);
  addBox(stroller, 0.08, 0.42, 0.08, frame, -0.3, 0.42, -0.32);
  addBox(stroller, 0.08, 0.42, 0.08, frame, 0.3, 0.42, -0.32);
  addBox(stroller, 0.08, 0.42, 0.08, frame, -0.3, 0.42, 0.32);
  addBox(stroller, 0.08, 0.42, 0.08, frame, 0.3, 0.42, 0.32);
  addBox(stroller, 0.68, 0.06, 0.08, frame, 0, 1.18, 0.42);

  const wheelPositions = [
    [-0.32, 0.14, -0.36],
    [0.32, 0.14, -0.36],
    [-0.32, 0.14, 0.36],
    [0.32, 0.14, 0.36],
  ];
  for (const [x, y, z] of wheelPositions) {
    const wheel = cylinder(0.14, 0.14, 0.08, 0x202435, 8);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(x, y, z);
    stroller.add(wheel);
  }

  const baby = new THREE.Group();
  baby.position.set(0, 0.95, -0.05);
  stroller.add(baby);
  addBox(baby, 0.34, 0.2, 0.34, skin, 0, 0.16, 0);
  addBox(baby, 0.36, 0.1, 0.36, hair, 0, 0.3, 0);
  addBox(baby, 0.1, 0.06, 0.04, 0x202435, -0.09, 0.17, -0.18);
  addBox(baby, 0.1, 0.06, 0.04, 0x202435, 0.09, 0.17, -0.18);
  addBox(baby, 0.38, 0.16, 0.4, 0xf7f2df, 0, -0.04, 0);
}

export interface RolePreview {
  canvas: HTMLCanvasElement;
  dispose: () => void;
}

export function createRolePreview(role: RoleDefinition): RolePreview {
  const canvas = document.createElement('canvas');
  canvas.width = 220;
  canvas.height = 220;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setSize(220, 220, false);
  renderer.setPixelRatio(2);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xfff3d6, 0x41536a, 2.1));
  const sunlight = new THREE.DirectionalLight(0xffe4b5, 2.4);
  sunlight.position.set(-4, 8, 5);
  scene.add(sunlight);
  const actor = createActor(role);
  actor.group.position.set(0, -0.85, 0);
  scene.add(actor.group);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  camera.position.set(0, 2.1, 4.4);
  camera.lookAt(0, 1.25, 0);
  renderer.render(scene, camera);
  return {
    canvas,
    dispose: () => {
      renderer.dispose();
    },
  };
}

function addEarrings(body: THREE.Group): void {
  const geometry = new THREE.TorusGeometry(0.06, 0.02, 4, 8);
  const left = new THREE.Mesh(geometry, material(0xffd166));
  left.position.set(-0.52, 2.24, 0);
  body.add(left);
  const right = new THREE.Mesh(geometry, material(0xffd166));
  right.position.set(0.52, 2.24, 0);
  body.add(right);
}

function createSidorovDetails(body: THREE.Group, hair: number, dark: number): void {
  const beard = 0x8a8078;

  addBox(body, 0.86, 0.16, 0.8, hair, 0, 2.82, -0.02);
  addBox(body, 0.82, 0.12, 0.12, hair, 0, 2.68, -0.36);
  addBox(body, 0.18, 0.16, 0.1, hair, -0.28, 2.66, -0.36);
  addBox(body, 0.14, 0.2, 0.1, hair, -0.08, 2.64, -0.36);
  addBox(body, 0.16, 0.14, 0.1, hair, 0.16, 2.67, -0.36);
  addBox(body, 0.12, 0.18, 0.1, hair, 0.32, 2.65, -0.36);

  addBox(body, 0.2, 0.05, 0.04, dark, -0.18, 2.5, -0.375);
  addBox(body, 0.2, 0.05, 0.04, dark, 0.18, 2.5, -0.375);

  addBox(body, 0.58, 0.18, 0.06, beard, 0, 2.12, -0.34);
  addBox(body, 0.42, 0.12, 0.06, beard, 0, 2.0, -0.3);
  addBox(body, 0.16, 0.08, 0.04, beard, 0, 2.2, -0.38);

  addBox(body, 0.16, 0.24, 0.12, 0xe6b58c, -0.43, 2.32, 0);
  addBox(body, 0.16, 0.24, 0.12, 0xe6b58c, 0.43, 2.32, 0);

  addBox(body, 0.92, 0.14, 0.56, 0x4b5563, 0, 1.98, 0);
}

function createPresentation(group: THREE.Group): void {
  addBox(group, 1.7, 1.25, 0.16, 0x34415e, 0, 1.35, 0);
  addBox(group, 1.48, 1.02, 0.04, 0xe9edf5, 0, 1.35, 0.1);
  addBox(group, 0.24, 0.4, 0.04, 0x5c7cfa, -0.42, 1.18, 0.14);
  addBox(group, 0.24, 0.65, 0.04, 0xff7a59, 0, 1.3, 0.14);
  addBox(group, 0.24, 0.82, 0.04, 0x55d6be, 0.42, 1.39, 0.14);
  addBox(group, 0.16, 0.72, 0.16, 0x566078, 0, 0.4, 0);
  addBox(group, 1.05, 0.12, 0.65, 0x566078, 0, 0.06, 0);
}

function createDocuments(group: THREE.Group): void {
  for (let index = 0; index < 6; index += 1) {
    const sheet = addBox(group, 1.3, 0.12, 0.92, index % 2 === 0 ? 0xf7f2df : 0xdfe5e9, 0, 0.12 + index * 0.14, 0);
    sheet.rotation.y = (index % 3 - 1) * 0.08;
  }
  addBox(group, 0.65, 0.05, 0.08, 0x5c7cfa, -0.15, 0.91, 0.14);
  addBox(group, 0.42, 0.05, 0.08, 0xff6b6b, 0.2, 0.91, -0.15);
}

function createDesign(group: THREE.Group): void {
  addBox(group, 1.5, 1.4, 0.18, 0x3a2b4b, 0, 1.1, 0);
  addBox(group, 1.28, 1.14, 0.04, 0xf7f2df, 0, 1.1, 0.12);
  addBox(group, 0.36, 0.36, 0.05, 0xb24bd8, -0.37, 1.27, 0.16);
  addBox(group, 0.36, 0.36, 0.05, 0x55d6be, 0.05, 1.27, 0.16);
  addBox(group, 0.36, 0.36, 0.05, 0xffd166, 0.4, 0.86, 0.16);
  addBox(group, 0.7, 0.1, 0.05, 0x566078, -0.15, 0.76, 0.16);
}

function createDashboard(group: THREE.Group): void {
  addBox(group, 1.65, 1.15, 0.2, 0x263d52, 0, 1.25, 0);
  addBox(group, 1.42, 0.92, 0.04, 0x172b3a, 0, 1.25, 0.13);
  addBox(group, 0.24, 0.34, 0.04, 0x55d6be, -0.42, 1.05, 0.17);
  addBox(group, 0.24, 0.56, 0.04, 0xffd166, 0, 1.16, 0.17);
  addBox(group, 0.24, 0.75, 0.04, 0xff7a59, 0.42, 1.26, 0.17);
  addBox(group, 0.18, 0.6, 0.18, 0x566078, 0, 0.4, 0);
  addBox(group, 0.9, 0.1, 0.6, 0x566078, 0, 0.06, 0);
}

function createMobile(group: THREE.Group): void {
  addBox(group, 0.96, 1.72, 0.25, 0x202435, 0, 1.1, 0);
  addBox(group, 0.76, 1.38, 0.04, 0xffd9c7, 0, 1.12, 0.15);
  addBox(group, 0.54, 0.32, 0.04, 0xff7a59, 0, 1.52, 0.19);
  addBox(group, 0.54, 0.18, 0.04, 0x55d6be, 0, 1.03, 0.19);
  addBox(group, 0.54, 0.18, 0.04, 0x5c7cfa, 0, 0.72, 0.19);
  const base = cylinder(0.58, 0.7, 0.18, 0x566078, 6);
  base.position.set(0, 0.09, 0);
  group.add(base);
}

function createIt(group: THREE.Group): void {
  addBox(group, 1.08, 1.65, 0.94, 0x35424d, 0, 0.86, 0);
  for (let index = 0; index < 4; index += 1) {
    addBox(group, 0.74, 0.2, 0.04, 0x20292f, -0.08, 0.4 + index * 0.32, 0.49);
    addBox(group, 0.1, 0.1, 0.05, index % 2 ? 0xffd166 : 0x55d6be, 0.35, 0.4 + index * 0.32, 0.52);
  }
  const cable = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.07, 4, 10, Math.PI * 1.5), material(0xff7a59));
  cable.position.set(0.62, 0.4, 0.1);
  cable.rotation.x = Math.PI / 2;
  group.add(cable);
}

function createGenericObstacle(group: THREE.Group, color: number): void {
  addBox(group, 1.5, 1.5, 0.22, 0x34415e, 0, 1.15, 0);
  addBox(group, 1.26, 1.26, 0.04, 0xf7f2df, 0, 1.15, 0.14);
  addBox(group, 0.92, 0.92, 0.05, color, 0, 1.15, 0.18);
  addBox(group, 0.16, 0.72, 0.16, 0x566078, 0, 0.4, 0);
  addBox(group, 1.05, 0.12, 0.65, 0x566078, 0, 0.06, 0);
}

export function createObstacle(obstacle: ObstacleState, task: TaskDefinition): THREE.Group {
  const group = new THREE.Group();
  const model = new THREE.Group();
  group.add(model);
  if (task.id === 'presentation') createPresentation(model);
  else if (task.id === 'documents') createDocuments(model);
  else if (task.id === 'design') createDesign(model);
  else if (task.id === 'dashboard') createDashboard(model);
  else if (task.id === 'mobile') createMobile(model);
  else if (task.id === 'it') createIt(model);
  else createGenericObstacle(model, task.color);

  if (obstacle.avoidance === 'jump') {
    model.scale.y = 0.54;
    addLabel(group, task.shortTitle, 1.25, 0.15);
  } else if (obstacle.avoidance === 'slide') {
    model.position.y = 1.55;
    addBox(group, 0.12, 2.9, 0.12, 0x566078, -0.94, 1.45, 0);
    addBox(group, 0.12, 2.9, 0.12, 0x566078, 0.94, 1.45, 0);
    const modelFront = new THREE.Box3().setFromObject(model).max.z;
    addLabel(group, task.shortTitle, 4.05, modelFront + 0.1);
  } else {
    addLabel(group, task.shortTitle, 2.45, 0.15);
  }
  return group;
}

export function createCoin(): THREE.Group {
  const group = new THREE.Group();
  const coin = cylinder(0.34, 0.34, 0.12, 0xffd166, 12);
  coin.rotation.x = Math.PI / 2;
  coin.position.y = 0.9;
  group.add(coin);
  const inner = cylinder(0.22, 0.22, 0.14, 0xffe09a, 12);
  inner.rotation.x = Math.PI / 2;
  inner.position.y = 0.9;
  group.add(inner);
  return group;
}

function createDesk(): THREE.Group {
  const desk = new THREE.Group();
  addBox(desk, 2.1, 0.16, 1.15, 0xb8885a, 0, 0.88, 0);
  addBox(desk, 0.14, 0.86, 0.14, 0x566078, -0.82, 0.43, -0.38);
  addBox(desk, 0.14, 0.86, 0.14, 0x566078, 0.82, 0.43, -0.38);
  addBox(desk, 0.14, 0.86, 0.14, 0x566078, -0.82, 0.43, 0.38);
  addBox(desk, 0.14, 0.86, 0.14, 0x566078, 0.82, 0.43, 0.38);
  addBox(desk, 0.96, 0.66, 0.1, 0x2b354e, 0, 1.38, 0);
  addBox(desk, 0.78, 0.48, 0.03, 0x76c7c0, 0, 1.38, 0.07);
  addBox(desk, 0.12, 0.45, 0.12, 0x566078, 0, 1.02, 0);
  addBox(desk, 0.76, 0.08, 0.32, 0x34415e, 0, 1.01, 0.38);
  return desk;
}

// A schematic of Moscow shared by the wall map and the plan coming out of the plotter.
let cityPlan: THREE.MeshBasicMaterial | undefined;
function planMaterial(): THREE.MeshBasicMaterial {
  if (cityPlan) return cityPlan;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 320;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ece5cb';
  ctx.fillRect(0, 0, 512, 320);
  ctx.strokeStyle = '#c9bea8';
  ctx.lineWidth = 2;
  for (let x = -100; x < 640; x += 22) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 95, 320);
    ctx.stroke();
  }
  for (let y = -80; y < 360; y += 18) {
    ctx.beginPath();
    ctx.moveTo(0, y + 75);
    ctx.lineTo(512, y);
    ctx.stroke();
  }
  ctx.strokeStyle = '#c48c4e';
  ctx.lineWidth = 5;
  for (const radius of [34, 66, 112, 193]) {
    ctx.beginPath();
    ctx.ellipse(255, 155, radius * 1.2, radius, -0.22, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(-10, 104);
  ctx.bezierCurveTo(100, 8, 70, 288, 187, 190);
  ctx.bezierCurveTo(275, 97, 235, 219, 334, 185);
  ctx.bezierCurveTo(432, 151, 372, 273, 534, 261);
  ctx.lineWidth = 12;
  ctx.strokeStyle = '#78aeba';
  ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  cityPlan = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide });
  return cityPlan;
}

function addPlotter(room: THREE.Group): void {
  for (const x of [-1.25, 1.25]) {
    addBox(room, 0.16, 1.3, 0.52, 0x425160, x, 0.65, 0);
    addBox(room, 0.32, 0.14, 0.96, 0x425160, x, 0.07, 0);
  }
  addBox(room, 3.2, 0.68, 0.95, 0xd7d8cb, 0, 1.47, 0);
  addBox(room, 2.62, 0.15, 0.07, 0x283542, 0, 1.42, 0.48);
  addBox(room, 0.32, 0.14, 0.08, 0x499c9e, 1.38, 1.65, 0.48);
  const paper = new THREE.PlaneGeometry(1.95, 1, 1, 14);
  const points = paper.attributes.position;
  for (let i = 0; i < points.count; i++) {
    const t = 0.5 - points.getY(i);
    points.setXYZ(i, points.getX(i), 0.09 + 1.31 * (1 - t) ** 2, 0.51 + 0.86 * t ** 2);
  }
  room.add(new THREE.Mesh(paper, planMaterial()));
  for (let i = 0; i < 3; i++) {
    const roll = cylinder(0.17, 0.17, 1.5 + 0.22 * i, 0xf1eddd, 12);
    roll.position.set(1.95 + 0.34 * i, 0.75 + 0.11 * i, 0);
    room.add(roll);
  }
}

function addArchive(room: THREE.Group): void {
  for (const x of [-3, 0, 3]) addBox(room, 0.12, 3.3, 0.85, 0x384a5a, x, 1.65, 0);
  for (let level = 0; level < 3; level++) {
    const y = 0.2 + level;
    addBox(room, 6.15, 0.12, 0.88, 0x556b78, 0, y, 0);
    for (let i = 0; i < 6; i++) {
      const x = -2.52 + i * 1.01;
      const carton = (level + Math.floor(i / 3)) % 2 === 0;
      if (carton) {
        addBox(room, 0.89, 0.66, 0.72, 0xb89163, x, y + 0.39, 0);
        addBox(room, 0.36, 0.14, 0.025, 0xe9dfbd, x, y + 0.48, 0.37);
      } else {
        for (const offset of [-0.24, 0.24]) {
          addBox(room, 0.42, 0.78, 0.65, 0x416499, x + offset, y + 0.45, 0);
          addBox(room, 0.19, 0.3, 0.025, 0xe7e6d9, x + offset, y + 0.52, 0.33);
        }
      }
    }
  }
}

function addMeetingRoom(room: THREE.Group): void {
  const map = new THREE.Mesh(planeGeometry(4.5, 2.35), planMaterial());
  map.position.set(0, 2.65, -0.34);
  room.add(map);
  addBox(room, 4.5, 0.13, 1, 0xb8885a, 0, 1.03, 0.33);
  for (const x of [-1.5, 1.5]) {
    addBox(room, 0.22, 1, 0.66, 0x4c5c65, x, 0.5, 0.33);
    addBox(room, 0.65, 0.15, 0.58, 0x354858, x, 0.54, 1.01);
    addBox(room, 0.65, 0.63, 0.12, 0x354858, x, 0.88, 1.26);
    addBox(room, 0.21, 0.5, 0.28, 0x526475, x, 0.25, 1.01);
  }
  const glass = new THREE.Mesh(planeGeometry(6.6, 3.55),
    new THREE.MeshBasicMaterial({ color: 0xa2dfe8, transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide }));
  glass.position.set(0, 1.8, 1.46);
  room.add(glass);
  for (const x of [-3.3, 0, 3.3]) addBox(room, 0.08, 3.6, 0.09, 0x536e78, x, 1.8, 1.46);
  addBox(room, 6.65, 0.09, 0.09, 0x536e78, 0, 3.6, 1.46);
}

export function createOfficeSegment(index: number): { group: THREE.Group; setCeilingLift: (lift: number) => void } {
  const group = new THREE.Group();
  const walls = new THREE.Group();
  const ceiling = new THREE.Group();
  const wallHeight = 4.8;
  walls.position.y = -0.05;
  group.add(walls, ceiling);
  const floorColor = index % 2 === 0 ? 0xc9d2d2 : 0xbfcaca;
  addBox(group, 12, 0.16, 12, floorColor, 0, -0.1, 0);
  for (const x of [-3.38, -1.13, 1.13, 3.38]) {
    addBox(group, 0.045, 0.02, 12, 0x93a9aa, x, 0.005, 0);
  }
  addBox(walls, 0.2, wallHeight, 12, 0x708897, -6, wallHeight / 2, 0);
  addBox(walls, 0.2, wallHeight, 12, 0x708897, 6, wallHeight / 2, 0);
  addBox(group, 0.24, 0.5, 12, 0x34495e, -5.86, 0.25, 0);
  addBox(group, 0.24, 0.5, 12, 0x34495e, 5.86, 0.25, 0);

  // Each nine-segment loop interleaves three landmarks with ordinary workstations.
  const roomSide = index === 2 || index === 5 ? -1 : index === 8 ? 1 : 0;
  if (roomSide) {
    const room = new THREE.Group();
    room.position.set(roomSide * 5.48, 0, 0);
    room.rotation.y = -roomSide * Math.PI / 2;
    if (index === 2) addPlotter(room);
    if (index === 5) addArchive(room);
    if (index === 8) addMeetingRoom(room);
    const sign = addLabel(room, index === 2 ? 'ПЛОТТЕРНАЯ' : index === 5 ? 'АРХИВ' : 'ПЕРЕГОВОРНАЯ', 4.05, 0.12);
    sign.rotation.y = roomSide * Math.PI / 6;
    group.add(room);
  }
  for (const side of [-1, 1]) {
    if (side === roomSide) continue;
    for (const z of [-3.6, 3.6]) {
      const desk = createDesk();
      desk.position.set(side * 4.65, 0, z);
      desk.rotation.y = -side * Math.PI / 2;
      group.add(desk);
      const seatColor = (index % 2 === 1) === (side === -1) ? 0xff7a59 : 0x5c7cfa;
      addBox(group, 1.2, 0.16, 1.1, seatColor, side * 4.6, 0.5, z - side * 1.45);
    }
  }

  for (const z of [-4, 0, 4]) {
    addBox(ceiling, 11.8, 0.12, 0.16, 0x526a78, 0, 4.65, z);
    addBox(ceiling, 2.1, 0.06, 0.75, 0xffedbe, index % 2 ? -2.4 : 2.4, 4.55, z);
  }
  return {
    group,
    setCeilingLift(lift) {
      ceiling.position.y = lift;
      walls.scale.y = (wallHeight + lift) / wallHeight;
    },
  };
}
