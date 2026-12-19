import type { VehicleKind } from "./types.ts";

export interface VehicleSpec {
  label: string;
  frame: string;
  width: number;
  height: number;
  topSpeedPx: number;
  accelPx: number;
  brakePx: number;
  reverseSpeedPx: number;
  turnRateRad: number;
  driftFactor: number;
  maxHp: number;
  chopValue: number;
  npcSpawnable: boolean;
}

export interface VehicleState {
  id: number;
  active: boolean;
  kind: VehicleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  speed: number;
  width: number;
  height: number;
  hp: number;
  maxHp: number;
  isParked: boolean;
  isNpcTraffic: boolean;
  isPolice: boolean;
  driverId: number | null; // 1 = player, negative/other = NPC, null = empty
  smokeTimer: number;
  crashSlowTimer: number;
  laneDirX: number;
  laneDirY: number;
  turnCooldown: number;
  sirenActive: boolean;
  tireBlownTimer: number;
  stolenWitnessed: boolean;
}

export function createEmptyVehicle(): VehicleState {
  return {
    id: 0,
    active: false,
    kind: "sedan",
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    angle: 0,
    speed: 0,
    width: 52,
    height: 26,
    hp: 100,
    maxHp: 100,
    isParked: false,
    isNpcTraffic: false,
    isPolice: false,
    driverId: null,
    smokeTimer: 0,
    crashSlowTimer: 0,
    laneDirX: 1,
    laneDirY: 0,
    turnCooldown: 0,
    sirenActive: false,
    tireBlownTimer: 0,
    stolenWitnessed: false,
  };
}

export function resetVehicle(v: VehicleState): void {
  v.active = false;
  v.vx = 0;
  v.vy = 0;
  v.speed = 0;
  v.hp = 100;
  v.maxHp = 100;
  v.isParked = false;
  v.isNpcTraffic = false;
  v.isPolice = false;
  v.driverId = null;
  v.smokeTimer = 0;
  v.crashSlowTimer = 0;
  v.turnCooldown = 0;
  v.sirenActive = false;
  v.tireBlownTimer = 0;
  v.stolenWitnessed = false;
}
