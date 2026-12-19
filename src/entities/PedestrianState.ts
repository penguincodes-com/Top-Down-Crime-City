import type { Direction4, PedestrianAIState } from "./types.ts";

export interface PedestrianState {
  id: number;
  active: boolean;
  variant: "civ0" | "civ1" | "civ2";
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: Direction4;
  animTimer: number;
  hp: number;
  maxHp: number;
  state: PedestrianAIState;
  stateTimer: number;
  knockedDownTimer: number;
  targetTx: number;
  targetTy: number;
  waypoints: Array<{ tx: number; ty: number }>;
  waypointIndex: number;
  spawnChunkKey: string;
  fleeFromX: number;
  fleeFromY: number;
  targetVehicleId: number | null;
  calledPolice: boolean;
}

export function createEmptyPedestrian(): PedestrianState {
  return {
    id: 0,
    active: false,
    variant: "civ0",
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    facing: "down",
    animTimer: 0,
    hp: 60,
    maxHp: 60,
    state: "walk",
    stateTimer: 0,
    knockedDownTimer: 0,
    targetTx: 0,
    targetTy: 0,
    waypoints: [],
    waypointIndex: 0,
    spawnChunkKey: "",
    fleeFromX: 0,
    fleeFromY: 0,
    targetVehicleId: null,
    calledPolice: false,
  };
}

export function resetPedestrian(p: PedestrianState): void {
  p.active = false;
  p.vx = 0;
  p.vy = 0;
  p.hp = 60;
  p.maxHp = 60;
  p.state = "walk";
  p.stateTimer = 0;
  p.knockedDownTimer = 0;
  p.waypoints.length = 0;
  p.waypointIndex = 0;
  p.spawnChunkKey = "";
  p.targetVehicleId = null;
  p.calledPolice = false;
}
