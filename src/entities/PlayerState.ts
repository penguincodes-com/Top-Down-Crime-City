import type { PlayerState } from "./types.ts";
import { TILE_SIZE } from "../utils/math.ts";

export function createInitialPlayerState(
  spawnX: number,
  spawnY: number,
): PlayerState {
  return {
    id: 1,
    x: spawnX,
    y: spawnY,
    vx: 0,
    vy: 0,
    width: TILE_SIZE * 0.68,
    height: TILE_SIZE * 0.68,
    facing: "down",
    aimAngle: Math.PI * 0.5,
    anim: "idle",
    animTimer: 0,
    hp: 100,
    maxHp: 100,
    stamina: 100,
    maxStamina: 100,
    staminaExhausted: false,
    timeSinceDamage: 999,
    vehicleId: null,
    weapons: [
      {
        id: "melee",
        ammoInMag: 0,
        reserveAmmo: 0,
        reloadTimer: 0,
        cooldownTimer: 0,
      },
      {
        id: "pistol",
        ammoInMag: 12,
        reserveAmmo: 60,
        reloadTimer: 0,
        cooldownTimer: 0,
      },
    ],
    activeWeaponIndex: 0,
    medkits: 1,
    cash: 250,
    reputation: 0,
    wantedStars: 0,
    knockedDownTimer: 0,
  };
}
