export type Direction4 = "down" | "up" | "left" | "right";
export type AnimState = "idle" | "walk" | "run" | "attack";
export type DistrictId = "downtown" | "residential" | "industrial" | "harbor";

export type CrimeType =
  | "attack_civilian"
  | "kill_civilian"
  | "public_shooting"
  | "car_theft"
  | "attack_police"
  | "reckless_driving";

export type VehicleKind =
  | "compact"
  | "sedan"
  | "sports"
  | "van"
  | "motorcycle"
  | "cruiser"
  | "swat_van"
  | "helicopter";

export type PoliceAIState = "patrol" | "search" | "pursue" | "return";
export type PedestrianAIState =
  "walk" | "wait_crosswalk" | "flee" | "knocked_down" | "chase_thief";

export interface WeaponSlotState {
  id: string;
  ammoInMag: number;
  reserveAmmo: number;
  reloadTimer: number;
  cooldownTimer: number;
}

export interface PlayerState {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  width: number;
  height: number;
  facing: Direction4;
  aimAngle: number;
  anim: AnimState;
  animTimer: number;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  staminaExhausted: boolean;
  timeSinceDamage: number;
  vehicleId: number | null;
  weapons: WeaponSlotState[];
  activeWeaponIndex: number;
  medkits: number;
  cash: number;
  reputation: number;
  wantedStars: number;
  knockedDownTimer: number;
}
