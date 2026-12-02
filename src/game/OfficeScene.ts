import * as THREE from 'three';
import { CAMERA_Z, LANE_X, PLAYER_Z, SEGMENT_COUNT, SEGMENT_LENGTH } from './config';
import { ROLES, TASKS } from './content';
import { createActor, createCoin, createSamsonovPickup, createObstacle, createOfficeSegment } from './models';
import type { ActorRig } from './models';
import type { RoleDefinition, SimulationSnapshot } from './types';

interface ActiveObstacle {
  group: THREE.Group;
  key: string;
}

const BOSS_GAPS = [0.15, 0.65, 1.55, 2.6] as const;
const BOSS_FURTHEST_Z = PLAYER_Z + BOSS_GAPS[3];
const BOSS_SHOULDER_OFFSET = 2.05;
const FIRST_SEGMENT_Z = 4 + SEGMENT_LENGTH;
const PHONE_LANDSCAPE_CEILING_LIFT = 1.8;
const PHONE_PORTRAIT_CEILING_LIFT = 3.2;

export class OfficeScene {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private container: HTMLElement;
  private resizeObserver: ResizeObserver;
  private segments: THREE.Group[] = [];
  private player: ActorRig;
  private boss: ActorRig;
  private samsonov = createSamsonovPickup(ROLES.find(role => role.id === 'samsonov')!);
  private obstacles = new Map<number, ActiveObstacle>();
  private coins = new Map<number, THREE.Group>();
  private coinPool: THREE.Group[] = [];
  private obstaclePool = new Map<string, THREE.Group[]>();
  private elapsed = 0;
  private reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private events = new AbortController();

  constructor(root: HTMLElement, role: RoleDefinition, onContextLost: () => void) {
    const container = root.querySelector<HTMLElement>('#game-canvas');
    if (!container) throw new Error('Не найден контейнер игровой сцены');
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.container.append(this.renderer.domElement);
    this.renderer.domElement.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      onContextLost();
    }, { signal: this.events.signal });
    this.scene = new THREE.Scene();
    this.scene.add(this.samsonov);
    this.scene.background = new THREE.Color(0x8199a8);
    this.scene.fog = new THREE.Fog(0x8199a8, 25, 82);
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.1, 150);
    this.camera.position.set(0, 3.85, CAMERA_Z);
    this.camera.lookAt(0, 1.1, -9);
    this.scene.add(new THREE.HemisphereLight(0xfff3d6, 0x41536a, 2.1));
    const sunlight = new THREE.DirectionalLight(0xffe4b5, 2.4);
    sunlight.position.set(-4, 8, 5);
    this.scene.add(sunlight);
    const phoneLandscape = window.matchMedia('(any-pointer: coarse) and (orientation: landscape) and (max-height: 540px)');
    const phonePortrait = window.matchMedia('(any-pointer: coarse) and (orientation: portrait) and (max-width: 600px)');
    const setCeilingLifts: Array<(lift: number) => void> = [];
    for (let index = 0; index < SEGMENT_COUNT; index += 1) {
      const { group, setCeilingLift } = createOfficeSegment(index);
      group.position.z = FIRST_SEGMENT_Z - index * SEGMENT_LENGTH;
      this.segments.push(group);
      setCeilingLifts.push(setCeilingLift);
      this.scene.add(group);
    }
    const updateCeilingHeight = () => {
      const lift = phonePortrait.matches
        ? PHONE_PORTRAIT_CEILING_LIFT
        : phoneLandscape.matches ? PHONE_LANDSCAPE_CEILING_LIFT : 0;
      for (const setCeilingLift of setCeilingLifts) setCeilingLift(lift);
    };
    phoneLandscape.addEventListener('change', updateCeilingHeight, { signal: this.events.signal });
    phonePortrait.addEventListener('change', updateCeilingHeight, { signal: this.events.signal });
    updateCeilingHeight();
    this.player = createActor(role);
    this.player.group.position.set(0, 0, PLAYER_Z);
    this.scene.add(this.player.group);
    this.boss = createActor(role, true);
    this.boss.group.position.set(BOSS_SHOULDER_OFFSET, 0, BOSS_FURTHEST_Z);
    this.scene.add(this.boss.group);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    this.resize();
  }

  setRole(role: RoleDefinition): void {
    const position = this.player.group.position.clone();
    this.scene.remove(this.player.group);
    this.player = createActor(role);
    this.player.group.position.copy(position);
    this.scene.add(this.player.group);
  }

  reset(): void {
    this.elapsed = 0;
    this.segments.forEach((segment, index) => {
      segment.position.z = FIRST_SEGMENT_Z - index * SEGMENT_LENGTH;
    });
    for (const id of [...this.obstacles.keys()]) this.releaseObstacle(id);
    for (const id of [...this.coins.keys()]) this.releaseCoin(id);
    this.player.group.position.set(0, 0, PLAYER_Z);
    this.boss.group.position.set(BOSS_SHOULDER_OFFSET, 0, BOSS_FURTHEST_Z);
    this.boss.group.rotation.y = 0;
    this.boss.randomizeVest?.();
  }

  render(snapshot: SimulationSnapshot, dt: number, animate = true): void {
    if (animate) this.elapsed += dt;
    const travel = animate ? snapshot.speed * dt : 0;
    for (const segment of this.segments) {
      segment.position.z += travel;
      if (segment.position.z > this.camera.position.z + SEGMENT_LENGTH) {
        segment.position.z -= SEGMENT_COUNT * SEGMENT_LENGTH;
      }
    }

    const playerX = LANE_X[snapshot.player.lane];
    this.player.group.position.x = THREE.MathUtils.damp(this.player.group.position.x, playerX, 14, dt);
    this.player.group.position.y = THREE.MathUtils.damp(this.player.group.position.y, snapshot.player.y, 20, dt);
    this.player.update(this.elapsed, animate, snapshot.player.sliding, snapshot.player.y > 0.05);

    if (this.player.nameplate) this.player.nameplate.visible = this.elapsed < 1;

    const portrait = this.camera.aspect < 0.9;
    const boss = this.boss.group;
    const bossZ = PLAYER_Z + BOSS_GAPS[snapshot.bossDistance];
    // Run at the player's shoulder so both characters stay readable from behind.
    const shoulder = 1.4 + (BOSS_SHOULDER_OFFSET - 1.4) * snapshot.bossDistance / 3;
    const bossX = Math.min(this.player.group.position.x + shoulder, LANE_X[2] + 1.4);
    boss.position.z = THREE.MathUtils.damp(boss.position.z, bossZ, 5, dt);
    boss.position.x = THREE.MathUtils.damp(boss.position.x, bossX, 14, dt);
    const chaseAngle = Math.atan2(boss.position.x - this.player.group.position.x, boss.position.z - PLAYER_Z);
    boss.rotation.y = THREE.MathUtils.damp(boss.rotation.y, THREE.MathUtils.clamp(chaseAngle, -0.36, 0.36), 7, dt);
    this.boss.update(this.elapsed + 0.3, animate, false, false);

    const activeIds = new Set<number>();
    for (const obstacle of snapshot.obstacles) {
      if (obstacle.resolved) {
        this.releaseObstacle(obstacle.id);
        continue;
      }
      activeIds.add(obstacle.id);
      let active = this.obstacles.get(obstacle.id);
      if (!active) {
        const key = `${obstacle.taskId}:${obstacle.avoidance}`;
        const pool = this.obstaclePool.get(key) ?? [];
        const group = pool.pop() ?? createObstacle(obstacle, TASKS[obstacle.taskId]);
        this.obstaclePool.set(key, pool);
        group.visible = true;
        this.scene.add(group);
        active = { group, key };
        this.obstacles.set(obstacle.id, active);
      }
      active.group.position.set(LANE_X[obstacle.lane], 0, obstacle.z);
    }
    for (const id of this.obstacles.keys()) {
      if (!activeIds.has(id)) this.releaseObstacle(id);
    }

    this.samsonov.visible = !!snapshot.pickup;
    if (snapshot.pickup) this.samsonov.position.set(LANE_X[snapshot.pickup.lane], 0, snapshot.pickup.z);

    const activeCoinIds = new Set<number>();
    for (const coin of snapshot.coins) {
      if (coin.collected) {
        this.releaseCoin(coin.id);
        continue;
      }
      activeCoinIds.add(coin.id);
      let group = this.coins.get(coin.id);
      if (!group) {
        group = this.coinPool.pop() ?? createCoin();
        group.visible = true;
        this.scene.add(group);
        this.coins.set(coin.id, group);
      }
      group.position.set(LANE_X[coin.lane], 0, coin.z);
      if (animate) group.rotation.y = this.elapsed * 3 + coin.id;
    }
    for (const id of this.coins.keys()) {
      if (!activeCoinIds.has(id)) this.releaseCoin(id);
    }

    const bob = this.reducedMotion || !animate ? 0 : Math.sin(this.elapsed * 7) * 0.025;
    this.camera.position.y = (portrait ? 4.65 : 3.85) + bob;
    this.camera.lookAt(this.player.group.position.x * 0.08, 1.15, -9);
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.events.abort();
    this.resizeObserver.disconnect();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private releaseObstacle(id: number): void {
    const active = this.obstacles.get(id);
    if (!active) return;
    this.scene.remove(active.group);
    active.group.visible = false;
    const pool = this.obstaclePool.get(active.key) ?? [];
    pool.push(active.group);
    this.obstaclePool.set(active.key, pool);
    this.obstacles.delete(id);
  }

  private releaseCoin(id: number): void {
    const group = this.coins.get(id);
    if (!group) return;
    this.scene.remove(group);
    group.visible = false;
    this.coinPool.push(group);
    this.coins.delete(id);
  }

  private resize(): void {
    const { clientWidth, clientHeight } = this.container;
    if (clientWidth === 0 || clientHeight === 0) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(clientWidth, clientHeight, false);
    const aspect = clientWidth / clientHeight;
    this.camera.aspect = aspect;
    const landscapeFov = 58;
    const referenceAspect = 16 / 9;
    const horizontal = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(landscapeFov) / 2) * referenceAspect);
    const fittedFov = aspect < referenceAspect
      ? THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(horizontal / 2) / aspect))
      : landscapeFov;
    this.camera.fov = Math.min(fittedFov, 94);
    const horizontalSlope = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) * aspect;
    // Leave space for swinging limbs and the briefcase at the edge of the frame.
    const bossHalfWidth = LANE_X[2] + BOSS_SHOULDER_OFFSET + 2.1;
    const baseCameraZ = aspect < 0.9 ? 12.6 : CAMERA_Z;
    this.camera.position.z = Math.max(baseCameraZ, BOSS_FURTHEST_Z + bossHalfWidth / horizontalSlope);
    this.camera.updateProjectionMatrix();
  }
}
