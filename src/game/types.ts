export type RoleId = 'sidorov' | 'stukalov' | 'skachkov' | 'chernyshev' | 'samsonov' | 'strunnikova' | 'tikhonova' | 'secret' | `custom-${string}`;
export type TaskId =
  | 'presentation'
  | 'documents'
  | 'design'
  | 'dashboard'
  | 'mobile'
  | 'it'
  | 'corrections'
  | 'infoResources'
  | 'webDesign'
  | 'approvalModule'
  | 'photo'
  | 'mobileDrawing'
  | 'reverseConversion'
  | 'qgisPlugins'
  | 'instructions'
  | 'itCall'
  | 'demidovCall'
  | 'sokolovCall'
  | 'salary'
  | 'ugp'
  | 'decrees'
  | 'inventoryDesks'
  | 'inventoryComputers'
  | 'inventoryCables';
export type Lane = 0 | 1 | 2;
export type Avoidance = 'jump' | 'slide' | 'lane';
export type InputAction = 'left' | 'right' | 'jump' | 'slide' | 'pause';
export type GamePhase = 'menu' | 'running' | 'task' | 'paused' | 'gameOver' | 'relay';

export interface RoleDefinition {
  id: RoleId;
  name: string;
  shortName: string;
  description: string;
  taskIds: readonly TaskId[];
  primaryColor: number;
  accentColor: number;
  skinColor?: number;
  hairColor?: number;
  isCustom?: boolean;
}

export interface TaskDefinition {
  id: TaskId;
  title: string;
  shortTitle: string;
  duration: 0 | 3 | 4 | 5;
  mechanic: 'choice' | 'sequence' | 'timing' | 'fatal' | 'count';
  color: number;
}

export interface ObstacleState {
  id: number;
  taskId: TaskId;
  lane: Lane;
  z: number;
  avoidance: Avoidance;
  resolved: boolean;
}

export interface PlayerState {
  lane: Lane;
  y: number;
  sliding: boolean;
}

export interface CoinState {
  id: number;
  lane: Lane;
  z: number;
  collected: boolean;
}

export interface RunProgress {
  distance: number;
  completedTasks: number;
  failedTasks: number;
  delegated: number;
  selfDelegated: number;
  lastDelegated: TaskId | null;
  bossDistance: 0 | 1 | 2 | 3;
  cleanRunTime: number;
  coinCount: number;
  charged: boolean;
  nextPickup: number;
}

export interface SimulationSnapshot {
  pickup: { lane: Lane; z: number } | null;
  charged: boolean;
  distance: number;
  score: number;
  speed: number;
  bossDistance: 0 | 1 | 2 | 3;
  coinCount: number;
  player: PlayerState;
  obstacles: readonly ObstacleState[];
  coins: readonly CoinState[];
}

export type StepResult =
  | { kind: 'none' }
  | { kind: 'delegated'; taskId: TaskId }
  | { kind: 'collision'; obstacle: ObstacleState };

export interface TaskResult {
  success: boolean;
  taskId: TaskId;
}
