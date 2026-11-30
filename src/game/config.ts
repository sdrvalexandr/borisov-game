import type { Lane } from './types';

export const LANE_X: Record<Lane, number> = {
  0: -2.25,
  1: 0,
  2: 2.25,
};

export const START_SPEED = 10;
export const MAX_SPEED = 36;
export const SPEED_DISTANCE_SCALE = 80;
export const PRESSURE_DISTANCE = 1400;
export const SPAWN_GAP_START = 30;
export const SPAWN_GAP_END = 18;
export const SEGMENT_COUNT = 9;
export const SEGMENT_LENGTH = 12;
export const CAMERA_Z = 11.6;
export const PLAYER_Z = 1.5;
export const SLIDE_DURATION = 0.65;
export const BOSS_RECOVERY_SECONDS = 12;
export const MAX_FRAME_DELTA = 0.05;
export const BEST_SCORE_KEY = 'office-runner-best';
export const PLAYER_NAME_KEY = 'office-runner-name';
export const SOUND_KEY = 'office-runner-sound';
