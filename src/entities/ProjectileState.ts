export interface WeaponSpec {
  id: string;
  label: string;
  slot: number;
  kind: "melee" | "ranged" | "throwable";
  damage: number;
  cooldownSec: number;
  rangePx: number;
  spreadRad: number;
  projectileSpeedPx: number;
  pellets: number;
  magSize: number;
  reloadSec: number;
  automatic: boolean;
  price: number;
  ammoPrice: number;
}

export interface ProjectileState {
  id: number;
  active: boolean;
  weaponId: string;
  isThrowable: boolean;
  fromPlayer: boolean;
  ownerId: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  damage: number;
  remainingRangePx: number;
  fuseTimer: number;
  explosionRadiusPx: number;
}

export function createEmptyProjectile(): ProjectileState {
  return {
    id: 0,
    active: false,
    weaponId: "pistol",
    isThrowable: false,
    fromPlayer: true,
    ownerId: 1,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    angle: 0,
    damage: 20,
    remainingRangePx: 400,
    fuseTimer: 0,
    explosionRadiusPx: 0,
  };
}

export function resetProjectile(p: ProjectileState): void {
  p.active = false;
  p.isThrowable = false;
  p.vx = 0;
  p.vy = 0;
  p.remainingRangePx = 0;
  p.fuseTimer = 0;
  p.explosionRadiusPx = 0;
}

export interface EffectParticle {
  kind: "muzzle_flash" | "smoke_puff";
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  scale: number;
}
