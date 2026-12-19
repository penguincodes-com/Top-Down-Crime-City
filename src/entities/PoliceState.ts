import type { Direction4, PoliceAIState } from "./types.ts";

export interface PoliceState {
  id: number;
  active: boolean;
  variant: "police" | "swat";
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: Direction4;
  facingAngle: number;
  animTimer: number;
  hp: number;
  maxHp: number;
  aiState: PoliceAIState;
  stateTimer: number;
  fireCooldown: number;
  patrolAnchorX: number;
  patrolAnchorY: number;
  lastKnownX: number;
  lastKnownY: number;
  vehicleId: number | null;
  lostSightTimer: number;
}

export interface RoadblockState {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  tx: number;
  ty: number;
}

export interface SpikeStripState {
  id: string;
  x: number;
  y: number;
  angle: number;
  triggered: boolean;
}

export function createEmptyPolice(): PoliceState {
  return {
    id: 0,
    active: false,
    variant: "police",
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    facing: "down",
    facingAngle: Math.PI * 0.5,
    animTimer: 0,
    hp: 80,
    maxHp: 80,
    aiState: "patrol",
    stateTimer: 0,
    fireCooldown: 0,
    patrolAnchorX: 0,
    patrolAnchorY: 0,
    lastKnownX: 0,
    lastKnownY: 0,
    vehicleId: null,
    lostSightTimer: 0,
  };
}

export function resetPolice(p: PoliceState): void {
  p.active = false;
  p.variant = "police";
  p.vx = 0;
  p.vy = 0;
  p.hp = 80;
  p.maxHp = 80;
  p.aiState = "patrol";
  p.stateTimer = 0;
  p.fireCooldown = 0;
  p.vehicleId = null;
  p.lostSightTimer = 0;
}
