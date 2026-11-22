import * as THREE from 'three';
import { CAMERA_Z, LANE_X, PLAYER_Z, SEGMENT_COUNT, SEGMENT_LENGTH } from './config';
import { TASKS } from './content';
import { createActor, createCoin, createObstacle, createOfficeSegment } from './models';
import type { ActorRig } from './models';
import type { RoleDefinition, SimulationSnapshot } from './types';

interface ActiveObstacle {
  group: THREE.Group;
  key: string;
}

export class OfficeScene {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private container: HTMLElement;
  private resizeObserver: ResizeObserver;
  private segments: THREE.Group[] = [];
  private player: ActorRig;
  private boss: ActorRig;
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
    this.scene.background = new THREE.Color(0x8199a8);
    this.scene.fog = new THREE.Fog(0x8199a8, 25, 82);
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.1, 150);
    this.camera.position.set(0, 4.35, CAMERA_Z);
    this.camera.lookAt(0, 1.1, -9);
    this.scene.add(new THREE.HemisphereLight(0xfff3d6, 0x41536a, 2.1));
    const sunlight = new THREE.DirectionalLight(0xffe4b5, 2.4);
    sunlight.position.set(-4, 8, 5);
    this.scene.add(sunlight);
    for (let index = 0; index < SEGMENT_COUNT; index += 1) {
      const segment = createOfficeSegment(index);
      segment.position.z = 4 - index * SEGMENT_LENGTH;
      this.segments.push(segment);
      this.scene.add(segment);
    }
    this.player = createActor(role);
    this.player.group.position.set(0, 0, PLAYER_Z);
    this.scene.add(this.player.group);
    this.boss = createActor(role, true);
    this.boss.group.position.set(1.55, 0, 3.4);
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
      segment.position.z = 4 - index * SEGMENT_LENGTH;
    });
    for (const id of [...this.obstacles.keys()]) this.releaseObstacle(id);
    for (const id of [...this.coins.keys()]) this.releaseCoin(id);
    this.player.group.position.set(0, 0, PLAYER_Z);
    this.boss.group.position.set(1.55, 0, 3.4);
  }

  render(snapshot: SimulationSnapshot, dt: number, animate = true): void {
    if (animate) this.elapsed += dt;
    const travel = animate ? snapshot.speed * dt : 0;
    for (const segment of this.segments) {
      segment.position.z += travel;
      if (segment.position.z > CAMERA_Z + SEGMENT_LENGTH) {
        segment.position.z -= SEGMENT_COUNT * SEGMENT_LENGTH;
      }
    }

    const playerX = LANE_X[snapshot.player.lane];
    this.player.group.position.x = THREE.MathUtils.damp(this.player.group.position.x, playerX, 14, dt);
    this.player.group.position.y = THREE.MathUtils.damp(this.player.group.position.y, snapshot.player.y, 20, dt);
    this.player.update(this.elapsed, animate, snapshot.player.sliding, snapshot.player.y > 0.05);

    const portrait = this.camera.aspect < 0.9;
    const bossZBase = snapshot.bossDistance === 3 ? 5.4 : snapshot.bossDistance === 2 ? 4.6 : snapshot.bossDistance === 1 ? 3.8 : 2.6;
    const bossZ = portrait ? bossZBase - 2.1 : bossZBase;
    this.camera.position.z = portrait ? 11.2 : CAMERA_Z;
    this.boss.group.position.z = THREE.MathUtils.damp(this.boss.group.position.z, bossZ, 5, dt);
    this.boss.group.position.x = THREE.MathUtils.damp(this.boss.group.position.x, this.bossScreenX(bossZ), 3, dt);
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
    this.camera.position.y = (portrait ? 5.35 : 4.35) + bob;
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

  private bossScreenX(bossZ: number): number {
    const depth = Math.max(2.4, this.camera.position.z - bossZ);
    const halfWidth = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) * this.camera.aspect * depth;
    return Math.min(2.15, Math.max(0.85, halfWidth - 1.25));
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
    this.camera.updateProjectionMatrix();
  }
}
