import type { PlayerState } from "../entities/types.ts";
import type { WorldGrid } from "../world/WorldGrid.ts";
import type { InputSnapshot } from "../core/InputManager.ts";
import { moveWithTileCollision } from "./CollisionSystem.ts";
import { approach, dirFromVector, TILE_SIZE } from "../utils/math.ts";

export interface MovementConfig {
  walkSpeedTilesPerSec: number;
  sprintSpeedTilesPerSec: number;
  accelTimeSec: number;
  staminaDrainPerSec: number;
  staminaRegenPerSec: number;
  staminaExhaustedThreshold: number;
  hpRegenDelaySec: number;
  hpRegenPerSec: number;
}

export function updatePlayerOnFoot(
  player: PlayerState,
  input: InputSnapshot,
  grid: WorldGrid,
  cfg: MovementConfig,
  dt: number,
): void {
  if (player.knockedDownTimer > 0) {
    player.knockedDownTimer = Math.max(0, player.knockedDownTimer - dt);
    player.vx = 0;
    player.vy = 0;
    player.anim = "idle";
    return;
  }

  const hasInput = Math.abs(input.moveX) > 0.01 || Math.abs(input.moveY) > 0.01;

  // Determine sprint availability
  if (player.stamina <= 0) {
    player.staminaExhausted = true;
  } else if (player.stamina >= cfg.staminaExhaustedThreshold) {
    player.staminaExhausted = false;
  }

  const isSprinting =
    hasInput && input.sprint && !player.staminaExhausted && player.stamina > 0;

  if (isSprinting) {
    player.stamina = Math.max(0, player.stamina - cfg.staminaDrainPerSec * dt);
    if (player.stamina <= 0) {
      player.staminaExhausted = true;
    }
  } else {
    const regenRate = hasInput
      ? cfg.staminaRegenPerSec * 0.45
      : cfg.staminaRegenPerSec;
    player.stamina = Math.min(
      player.maxStamina,
      player.stamina + regenRate * dt,
    );
  }

  // Passive HP regeneration after delay without damage
  player.timeSinceDamage += dt;
  if (
    player.timeSinceDamage >= cfg.hpRegenDelaySec &&
    player.hp > 0 &&
    player.hp < player.maxHp
  ) {
    player.hp = Math.min(player.maxHp, player.hp + cfg.hpRegenPerSec * dt);
  }

  const speedTiles = isSprinting
    ? cfg.sprintSpeedTilesPerSec
    : cfg.walkSpeedTilesPerSec;
  const maxSpeedPx = speedTiles * TILE_SIZE;
  const targetVx = input.moveX * maxSpeedPx;
  const targetVy = input.moveY * maxSpeedPx;

  const accelRate =
    (cfg.sprintSpeedTilesPerSec * TILE_SIZE) / Math.max(cfg.accelTimeSec, 0.01);
  player.vx = approach(player.vx, targetVx, accelRate * dt);
  player.vy = approach(player.vy, targetVy, accelRate * dt);

  const moved = moveWithTileCollision(
    grid,
    player.x,
    player.y,
    player.width * 0.5,
    player.height * 0.5,
    player.vx,
    player.vy,
    dt,
  );
  player.x = moved.x;
  player.y = moved.y;
  player.vx = moved.vx;
  player.vy = moved.vy;

  const speed = Math.hypot(player.vx, player.vy);
  if (speed > 8) {
    player.facing = dirFromVector(player.vx, player.vy);
    player.aimAngle = Math.atan2(player.vy, player.vx);
    player.anim = isSprinting ? "run" : "walk";
    player.animTimer += dt * (isSprinting ? 10 : 7);
  } else {
    player.anim = "idle";
    player.animTimer += dt * 2;
  }
}
