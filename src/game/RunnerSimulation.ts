import {
  BOSS_RECOVERY_SECONDS,
  MAX_SPEED,
  PLAYER_Z,
  PRESSURE_DISTANCE,
  SLIDE_DURATION,
  SPAWN_GAP_END,
  SPAWN_GAP_START,
  SPEED_DISTANCE_SCALE,
  START_SPEED,
} from './config';
import type {
  Avoidance,
  CoinState,
  InputAction,
  Lane,
  ObstacleState,
  PlayerState,
  RoleDefinition,
  RunProgress,
  TaskId,
  SimulationSnapshot,
  StepResult,
} from './types';

const LANES: readonly Lane[] = [0, 1, 2];
const OBSTACLE_COLLISION_HALF_DEPTH = 0.78;

export class RunnerSimulation {
  private role: RoleDefinition;
  private player: PlayerState = { lane: 1, y: 0, sliding: false };
  private obstacles: ObstacleState[] = [];
  private coins: CoinState[] = [];
  private pickup: { lane: Lane; z: number } | null = null;
  private charged = false;
  private nextPickup = 750;
  private delegated = 0;
  private selfDelegated = 0;
  private lastDelegated: TaskId | null = null;
  private failedTasks = 0;
  private distance = 0;
  private speed = START_SPEED;
  private bossDistance: 0 | 1 | 2 | 3 = 3;
  private completedTasks = 0;
  private coinCount = 0;
  private verticalVelocity = 0;
  private slideTime = 0;
  private cleanRunTime = 0;
  private spawnCountdown = 25;
  private coinSpawnCountdown = 12;
  private previousSafeLane: Lane = 1;
  private nextObstacleId = 1;
  private nextCoinId = 1;
  private seed = 0x9e3779b9;

  constructor(role: RoleDefinition) {
    this.role = role;
    this.reset(role);
  }

  reset(role = this.role, progress?: RunProgress): void {
    this.role = role;
    this.player = { lane: 1, y: 0, sliding: false };
    this.obstacles = [];
    this.coins = [];
    this.distance = 0;
    this.speed = START_SPEED;
    this.bossDistance = 3;
    this.completedTasks = 0;
    this.coinCount = 0;
    this.verticalVelocity = 0;
    this.slideTime = 0;
    this.cleanRunTime = 0;
    this.spawnCountdown = SPAWN_GAP_START;
    this.coinSpawnCountdown = 12;
    this.previousSafeLane = 1;
    this.nextObstacleId = 1;
    this.nextCoinId = 1;
    this.seed = 0x9e3779b9;
    this.pickup = null;
    this.charged = progress?.charged ?? false;
    this.nextPickup = progress?.nextPickup ?? (650 + Math.random() * 200);
    this.delegated = progress?.delegated ?? 0;
    this.selfDelegated = progress?.selfDelegated ?? 0;
    this.lastDelegated = progress?.lastDelegated ?? null;
    this.failedTasks = progress?.failedTasks ?? 0;
    if (progress) {
      this.distance = progress.distance;
      this.bossDistance = progress.bossDistance;
      this.cleanRunTime = progress.cleanRunTime;
      this.coinCount = progress.coinCount;
      this.completedTasks = progress.completedTasks;
      this.speed = Math.min(MAX_SPEED, START_SPEED + this.distance / SPEED_DISTANCE_SCALE);
    }
    this.spawnRow(-SPAWN_GAP_START);
    this.spawnRow(-SPAWN_GAP_START * 2);
    this.spawnRow(-SPAWN_GAP_START * 3);
  }

  dispatch(action: InputAction): void {
    if (action === 'left') {
      this.player.lane = Math.max(0, this.player.lane - 1) as Lane;
    } else if (action === 'right') {
      this.player.lane = Math.min(2, this.player.lane + 1) as Lane;
    } else if (action === 'jump' && this.player.y <= 0.001) {
      this.slideTime = 0;
      this.player.sliding = false;
      this.verticalVelocity = 8.8;
    } else if (action === 'slide' && this.player.y <= 0.05) {
      this.slideTime = SLIDE_DURATION;
    }
  }

  update(dt: number, stopAt = Infinity): StepResult {
    dt = Math.min(dt, (stopAt - this.distance) / this.speed);
    if (dt <= 0) return { kind: 'none' };
    this.distance += this.speed * dt;
    this.speed = Math.min(MAX_SPEED, START_SPEED + this.distance / SPEED_DISTANCE_SCALE);
    const travel = this.speed * dt;

    if (this.player.y > 0 || this.verticalVelocity > 0) {
      this.verticalVelocity -= 22 * dt;
      this.player.y += this.verticalVelocity * dt;
      if (this.player.y <= 0) {
        this.player.y = 0;
        this.verticalVelocity = 0;
      }
    }
    this.slideTime = Math.max(0, this.slideTime - dt);
    this.player.sliding = this.slideTime > 0 && this.player.y <= 0.05;

    for (const obstacle of this.obstacles) obstacle.z += travel;
    for (const coin of this.coins) coin.z += travel;
    this.spawnCountdown -= travel;
    while (this.spawnCountdown <= 0) {
      const spacing = this.rowSpacing();
      this.spawnRow(-78 + this.spawnCountdown);
      this.spawnCountdown += spacing;
    }
    if (this.role.id === 'strunnikova') {
      this.coinSpawnCountdown -= travel;
      while (this.coinSpawnCountdown <= 0) {
        this.spawnCoinRow(-72);
        this.coinSpawnCountdown += 18 + this.random() * 12;
      }
    }

    for (const coin of this.coins) {
      if (coin.collected || coin.lane !== this.player.lane) continue;
      if (Math.abs(coin.z - PLAYER_Z) > 0.7) continue;
      coin.collected = true;
      this.coinCount += 1;
    }

    if (this.nextPickup - this.distance < 65) {
      const z = PLAYER_Z + this.distance - this.nextPickup;
      if (!this.pickup) {
        const clear = LANES.filter(lane => !this.obstacles.some(o => o.lane === lane && Math.abs(o.z - z) < 4));
        this.pickup = { lane: clear[Math.floor(this.random() * clear.length)] ?? 1, z };
      }
      this.pickup.z = z;
      const collected = Math.abs(z - PLAYER_Z) <= 1 && this.pickup.lane === this.player.lane;
      if (collected || z > PLAYER_Z + 1) {
        if (collected) this.charged = true;
        this.pickup = null;
        this.nextPickup += 650 + Math.random() * 200;
      }
    }

    for (const obstacle of this.obstacles) {
      if (obstacle.resolved || obstacle.lane !== this.player.lane) continue;
      const previousZ = obstacle.z - travel;
      if (obstacle.z < PLAYER_Z - OBSTACLE_COLLISION_HALF_DEPTH ||
          previousZ > PLAYER_Z + OBSTACLE_COLLISION_HALF_DEPTH) continue;
      const verticallyCleared =
        (obstacle.avoidance === 'jump' && this.player.y > 1.05) ||
        (obstacle.avoidance === 'slide' && this.player.sliding);
      if (verticallyCleared) continue;
      obstacle.resolved = true;
      if (this.charged) {
        this.charged = false;
        this.delegated++;
        if (this.role.id === 'samsonov') this.selfDelegated++;
        this.lastDelegated = obstacle.taskId;
        return { kind: 'delegated', taskId: obstacle.taskId };
      }
      this.registerCollision();
      return { kind: 'collision', obstacle: { ...obstacle } };
    }

    this.obstacles = this.obstacles.filter((obstacle) => obstacle.z < 9);
    this.coins = this.coins.filter((coin) => !coin.collected && coin.z < 9);
    if (this.bossDistance < 3) {
      this.cleanRunTime += dt;
      if (this.cleanRunTime >= BOSS_RECOVERY_SECONDS) {
        this.cleanRunTime -= BOSS_RECOVERY_SECONDS;
        this.bossDistance = Math.min(3, this.bossDistance + 1) as 1 | 2 | 3;
      }
    } else {
      this.cleanRunTime = 0;
    }
    return { kind: 'none' };
  }

  resolveTask(success: boolean): { caught: boolean } {
    if (success) {
      this.completedTasks += 1;
      return { caught: false };
    }
    this.failedTasks++;
    this.bossDistance = Math.max(0, this.bossDistance - 1) as 0 | 1 | 2 | 3;
    return { caught: this.bossDistance === 0 };
  }

  get progress(): RunProgress {
    return {
      distance: this.distance, completedTasks: this.completedTasks, failedTasks: this.failedTasks,
      bossDistance: this.bossDistance, cleanRunTime: this.cleanRunTime, coinCount: this.coinCount,
      charged: this.charged, nextPickup: this.nextPickup, delegated: this.delegated,
      selfDelegated: this.selfDelegated, lastDelegated: this.lastDelegated,
    };
  }

  get snapshot(): SimulationSnapshot {
    return {
      distance: this.distance,
      pickup: this.pickup, charged: this.charged,
      score: Math.floor(this.distance) + this.completedTasks * 100,
      speed: this.speed,
      bossDistance: this.bossDistance,
      coinCount: this.coinCount,
      player: { ...this.player },
      obstacles: this.obstacles,
      coins: this.coins,
    };
  }

  private registerCollision(): void {
    this.bossDistance = Math.max(1, this.bossDistance - 1) as 1 | 2 | 3;
    this.cleanRunTime = 0;
  }

  private pressure(): number {
    return Math.min(1, this.distance / PRESSURE_DISTANCE);
  }

  private rowSpacing(): number {
    return SPAWN_GAP_START - this.pressure() * (SPAWN_GAP_START - SPAWN_GAP_END);
  }

  private spawnRow(z: number): void {
    const pressure = this.pressure();
    const safeLane = this.nextSafeLane();
    const otherLanes = LANES.filter((lane) => lane !== safeLane);
    const roll = this.random();
    if (roll < 0.72 - pressure * 0.42) {
      const lane = otherLanes[Math.floor(this.random() * otherLanes.length)] ?? safeLane;
      const avoidance: Avoidance = this.random() < 0.34 ? 'jump' : this.random() < 0.67 ? 'slide' : 'lane';
      this.addObstacle(lane, z, avoidance);
    } else if (roll < 0.9 - pressure * 0.08) {
      for (const lane of otherLanes) this.addObstacle(lane, z, 'lane');
    } else {
      this.addObstacle(safeLane, z, this.random() < 0.5 ? 'jump' : 'slide');
      if (pressure > 0.35) {
        const lane = otherLanes[Math.floor(this.random() * otherLanes.length)];
        if (lane !== undefined) this.addObstacle(lane, z, 'lane');
      }
    }
    this.previousSafeLane = safeLane;
  }

  private nextSafeLane(): Lane {
    const delta = Math.floor(this.random() * 3) - 1;
    return Math.max(0, Math.min(2, this.previousSafeLane + delta)) as Lane;
  }

  private addObstacle(lane: Lane, z: number, avoidance: Avoidance): void {
    const taskId = this.role.taskIds[Math.floor(this.random() * this.role.taskIds.length)];
    this.obstacles.push({
      id: this.nextObstacleId,
      taskId,
      lane,
      z,
      avoidance,
      resolved: false,
    });
    this.nextObstacleId += 1;
  }

  private spawnCoinRow(z: number): void {
    const lane = LANES[Math.floor(this.random() * LANES.length)];
    const count = 3 + Math.floor(this.random() * 3);
    for (let index = 0; index < count; index += 1) {
      this.coins.push({
        id: this.nextCoinId,
        lane,
        z: z - index * 2.2,
        collected: false,
      });
      this.nextCoinId += 1;
    }
  }

  private random(): number {
    let value = this.seed;
    value ^= value << 13;
    value ^= value >>> 17;
    value ^= value << 5;
    this.seed = value >>> 0;
    return this.seed / 4294967296;
  }
}
