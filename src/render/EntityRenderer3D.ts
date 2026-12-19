import * as THREE from "three";
import type { PedestrianState } from "../entities/PedestrianState.ts";
import type {
  PoliceState,
  RoadblockState,
  SpikeStripState,
} from "../entities/PoliceState.ts";
import type {
  EffectParticle,
  ProjectileState,
} from "../entities/ProjectileState.ts";
import type { PlayerState, VehicleKind } from "../entities/types.ts";
import type { VehicleState } from "../entities/VehicleState.ts";
import type { MissionTargetEntity } from "../missions/MissionTypes.ts";
import type { PickupState } from "../systems/PickupSystem.ts";
import { TILE_SIZE } from "../utils/math.ts";

const PX_TO_3D = 1 / TILE_SIZE;
const MAX_HUMANS = 150;
const MAX_VEHICLES = 45;
const MAX_PROJECTILES = 64;
const MAX_SMOKE = 96;
const MAX_PICKUPS = 48;
const MAX_ROADBLOCKS = 12;
const MAX_SPIKES = 8;

const VEHICLE_COLORS: Record<VehicleKind, number> = {
  compact: 0xe0b234,
  sedan: 0x4080c4,
  sports: 0xd83434,
  van: 0xdce0e6,
  motorcycle: 0xb83430,
  cruiser: 0x222834,
  swat_van: 0x2a303a,
  helicopter: 0x2c4060,
};

/**
 * Renders all dynamic entities in 3D via shared InstancedMeshes (~12 draw calls total).
 */
export class EntityRenderer3D {
  private readonly scene: THREE.Scene;
  private readonly dummy = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();

  // Articulated 3D Player Group
  private readonly playerGroup = new THREE.Group();
  private readonly playerTorso: THREE.Mesh;
  private readonly playerHead: THREE.Mesh;
  private readonly playerLegL: THREE.Mesh;
  private readonly playerLegR: THREE.Mesh;
  private readonly playerArmR: THREE.Mesh;
  private readonly playerTorsoMat: THREE.MeshLambertMaterial;

  // Instanced Humans (Pedestrians + Police + Mission Target)
  private readonly humanTorsoMesh: THREE.InstancedMesh;
  private readonly humanHeadMesh: THREE.InstancedMesh;
  private readonly humanLegLMesh: THREE.InstancedMesh;
  private readonly humanLegRMesh: THREE.InstancedMesh;
  private readonly humanHatMesh: THREE.InstancedMesh;

  // Instanced Vehicles + Articulated Helicopter
  private readonly carBodyMesh: THREE.InstancedMesh;
  private readonly carCabinMesh: THREE.InstancedMesh;
  private readonly carSirenMesh: THREE.InstancedMesh;
  private readonly heliGroup = new THREE.Group();
  private readonly heliMainRotor: THREE.Mesh;
  private readonly heliTailRotor: THREE.Mesh;

  // Instanced Projectiles, Smoke, Pickups, Roadblocks, Spikes, Mission Beacon
  private readonly projMesh: THREE.InstancedMesh;
  private readonly smokeMesh: THREE.InstancedMesh;
  private readonly pickupMesh: THREE.InstancedMesh;
  private readonly roadblockMesh: THREE.InstancedMesh;
  private readonly spikeMesh: THREE.InstancedMesh;
  private readonly beaconBeam: THREE.Mesh;

  private rotorAngle = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    const humanMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const skinMat = new THREE.MeshLambertMaterial({ color: 0xecc098 });
    const darkMat = new THREE.MeshLambertMaterial({ color: 0x2a3242 });

    // Player Group
    this.playerTorsoMat = new THREE.MeshLambertMaterial({ color: 0xe04438 });
    this.playerTorso = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.5, 0.28),
      this.playerTorsoMat,
    );
    this.playerTorso.position.y = 0.65;
    this.playerTorso.castShadow = true;

    this.playerHead = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.32, 0.32),
      skinMat,
    );
    this.playerHead.position.y = 1.08;
    this.playerHead.castShadow = true;

    const legGeo = new THREE.BoxGeometry(0.18, 0.42, 0.18);
    this.playerLegL = new THREE.Mesh(legGeo, darkMat);
    this.playerLegL.position.set(-0.12, 0.21, 0);
    this.playerLegR = new THREE.Mesh(legGeo, darkMat);
    this.playerLegR.position.set(0.12, 0.21, 0);

    this.playerArmR = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.14, 0.38),
      darkMat,
    );
    this.playerArmR.position.set(0.28, 0.72, 0.16);

    this.playerGroup.add(
      this.playerTorso,
      this.playerHead,
      this.playerLegL,
      this.playerLegR,
      this.playerArmR,
    );
    this.scene.add(this.playerGroup);

    // Instanced Humans
    const torsoGeo = new THREE.BoxGeometry(0.44, 0.48, 0.26);
    const headGeo = new THREE.BoxGeometry(0.3, 0.3, 0.3);
    const hatGeo = new THREE.BoxGeometry(0.33, 0.14, 0.34);

    this.humanTorsoMesh = new THREE.InstancedMesh(
      torsoGeo,
      humanMat,
      MAX_HUMANS,
    );
    this.humanHeadMesh = new THREE.InstancedMesh(headGeo, humanMat, MAX_HUMANS);
    this.humanLegLMesh = new THREE.InstancedMesh(legGeo, humanMat, MAX_HUMANS);
    this.humanLegRMesh = new THREE.InstancedMesh(legGeo, humanMat, MAX_HUMANS);
    this.humanHatMesh = new THREE.InstancedMesh(hatGeo, humanMat, MAX_HUMANS);
    for (const m of [
      this.humanTorsoMesh,
      this.humanHeadMesh,
      this.humanLegLMesh,
      this.humanLegRMesh,
      this.humanHatMesh,
    ]) {
      m.castShadow = true;
      m.frustumCulled = false;
      m.count = 0;
      this.scene.add(m);
    }

    // Instanced Vehicles
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const glassMat = new THREE.MeshLambertMaterial({ color: 0xaad4f5 });
    const sirenMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

    this.carBodyMesh = new THREE.InstancedMesh(boxGeo, humanMat, MAX_VEHICLES);
    this.carBodyMesh.castShadow = true;
    this.carBodyMesh.receiveShadow = true;
    this.carCabinMesh = new THREE.InstancedMesh(boxGeo, glassMat, MAX_VEHICLES);
    this.carSirenMesh = new THREE.InstancedMesh(boxGeo, sirenMat, MAX_VEHICLES);
    for (const m of [this.carBodyMesh, this.carCabinMesh, this.carSirenMesh]) {
      m.frustumCulled = false;
      m.count = 0;
      this.scene.add(m);
    }

    // Articulated Police Helicopter
    const heliFuselage = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.75, 0.9),
      new THREE.MeshLambertMaterial({ color: 0x2a3f62 }),
    );
    const heliTail = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 0.25, 0.24),
      new THREE.MeshLambertMaterial({ color: 0x1e2d48 }),
    );
    heliTail.position.set(-1.5, 0.1, 0);
    this.heliMainRotor = new THREE.Mesh(
      new THREE.BoxGeometry(3.6, 0.06, 0.18),
      new THREE.MeshBasicMaterial({ color: 0xdce4f0 }),
    );
    this.heliMainRotor.position.y = 0.55;
    this.heliTailRotor = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.7, 0.08),
      new THREE.MeshBasicMaterial({ color: 0xdce4f0 }),
    );
    this.heliTailRotor.position.set(-2.2, 0.2, 0.15);
    this.heliGroup.add(
      heliFuselage,
      heliTail,
      this.heliMainRotor,
      this.heliTailRotor,
    );
    this.heliGroup.visible = false;
    this.scene.add(this.heliGroup);

    // Projectiles, Smoke, Pickups, Roadblocks, Spikes
    this.projMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.12, 6, 6),
      new THREE.MeshBasicMaterial({ color: 0xffe066 }),
      MAX_PROJECTILES,
    );
    this.smokeMesh = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(0.35, 0),
      new THREE.MeshBasicMaterial({
        color: 0xbac0ca,
        transparent: true,
        opacity: 0.6,
      }),
      MAX_SMOKE,
    );
    this.pickupMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.45, 0.45, 0.45),
      humanMat,
      MAX_PICKUPS,
    );
    this.roadblockMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.95, 0.55, 0.35),
      new THREE.MeshLambertMaterial({ color: 0xe47024 }),
      MAX_ROADBLOCKS,
    );
    this.spikeMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.1, 0.14, 0.35),
      new THREE.MeshLambertMaterial({ color: 0xc2c8d2 }),
      MAX_SPIKES,
    );
    for (const m of [
      this.projMesh,
      this.smokeMesh,
      this.pickupMesh,
      this.roadblockMesh,
      this.spikeMesh,
    ]) {
      m.frustumCulled = false;
      m.count = 0;
      this.scene.add(m);
    }

    // Translucent vertical 3D mission beacon
    this.beaconBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.8, 18, 12, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xf4b942,
        transparent: true,
        opacity: 0.32,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.beaconBeam.visible = false;
    this.scene.add(this.beaconBeam);
  }

  syncPlayer(player: PlayerState, outfitTint: number): void {
    this.playerGroup.visible = player.vehicleId === null;
    if (!this.playerGroup.visible) return;

    this.playerGroup.position.set(player.x * PX_TO_3D, 0, player.y * PX_TO_3D);
    // Align local +Z face toward player's aimAngle in (X, Z)
    const lookYaw = Math.PI * 0.5 - player.aimAngle;
    this.playerGroup.rotation.set(
      player.knockedDownTimer > 0 ? Math.PI * 0.5 : 0,
      lookYaw,
      0,
    );

    const effectiveColor = outfitTint === 0xffffff ? 0xe04438 : outfitTint;
    this.playerTorsoMat.color.setHex(effectiveColor);

    const speed = Math.hypot(player.vx, player.vy);
    const swing = speed > 8 ? Math.sin(player.animTimer * 1.4) * 0.45 : 0;
    this.playerLegL.rotation.x = swing;
    this.playerLegR.rotation.x = -swing;
    this.playerArmR.rotation.x = player.anim === "attack" ? -0.9 : -swing * 0.5;
  }

  syncHumans(
    pedestrians: ReadonlySet<PedestrianState>,
    police: ReadonlySet<PoliceState>,
    missionTarget: MissionTargetEntity | null,
  ): void {
    let idx = 0;
    let hatCount = 0;

    const pushHuman = (
      x: number,
      z: number,
      yaw: number,
      stridePhase: number,
      knocked: boolean,
      shirtHex: number,
      hatHex: number | null,
    ) => {
      if (idx >= MAX_HUMANS) return;
      const tilt = knocked ? Math.PI * 0.5 : 0;
      const yBase = knocked ? 0.22 : 0;

      // Torso
      this.dummy.position.set(x, yBase + (knocked ? 0 : 0.62), z);
      this.dummy.rotation.set(tilt, yaw, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.humanTorsoMesh.setMatrixAt(idx, this.dummy.matrix);
      this.humanTorsoMesh.setColorAt(idx, this.tmpColor.setHex(shirtHex));

      // Head
      this.dummy.position.set(x, yBase + (knocked ? 0.06 : 1.04), z);
      this.dummy.updateMatrix();
      this.humanHeadMesh.setMatrixAt(idx, this.dummy.matrix);
      this.humanHeadMesh.setColorAt(idx, this.tmpColor.setHex(0xe4b890));

      // Legs
      const swing = knocked ? 0 : Math.sin(stridePhase) * 0.4;
      this.dummy.position.set(
        x - Math.cos(yaw) * 0.11,
        yBase + 0.2,
        z + Math.sin(yaw) * 0.11,
      );
      this.dummy.rotation.set(tilt + swing, yaw, 0);
      this.dummy.updateMatrix();
      this.humanLegLMesh.setMatrixAt(idx, this.dummy.matrix);
      this.humanLegLMesh.setColorAt(idx, this.tmpColor.setHex(0x323a48));

      this.dummy.position.set(
        x + Math.cos(yaw) * 0.11,
        yBase + 0.2,
        z - Math.sin(yaw) * 0.11,
      );
      this.dummy.rotation.set(tilt - swing, yaw, 0);
      this.dummy.updateMatrix();
      this.humanLegRMesh.setMatrixAt(idx, this.dummy.matrix);
      this.humanLegRMesh.setColorAt(idx, this.tmpColor.setHex(0x323a48));

      if (hatHex !== null && !knocked) {
        this.dummy.position.set(x, 1.24, z);
        this.dummy.rotation.set(0, yaw, 0);
        this.dummy.updateMatrix();
        this.humanHatMesh.setMatrixAt(hatCount, this.dummy.matrix);
        this.humanHatMesh.setColorAt(hatCount, this.tmpColor.setHex(hatHex));
        hatCount++;
      }
      idx++;
    };

    for (const ped of pedestrians) {
      if (idx >= MAX_HUMANS) break;
      const yaw = Math.atan2(ped.vx, ped.vy);
      const color =
        ped.variant === "civ0"
          ? 0x44a2ba
          : ped.variant === "civ1"
            ? 0xe2b640
            : 0x84b656;
      pushHuman(
        ped.x * PX_TO_3D,
        ped.y * PX_TO_3D,
        Number.isFinite(yaw) ? yaw : 0,
        ped.animTimer * 1.4,
        ped.knockedDownTimer > 0,
        color,
        null,
      );
    }

    for (const cop of police) {
      if (idx >= MAX_HUMANS) break;
      const yaw = Math.PI * 0.5 - cop.facingAngle;
      pushHuman(
        cop.x * PX_TO_3D,
        cop.y * PX_TO_3D,
        yaw,
        cop.animTimer * 1.4,
        false,
        cop.variant === "swat" ? 0x262c36 : 0x2a54a8,
        cop.variant === "swat" ? 0x161a20 : 0x1e3c86,
      );
    }

    if (missionTarget && missionTarget.hp > 0 && idx < MAX_HUMANS) {
      pushHuman(
        missionTarget.x * PX_TO_3D,
        missionTarget.y * PX_TO_3D,
        0,
        0,
        false,
        0xff4d38,
        0x222222,
      );
    }

    for (const m of [
      this.humanTorsoMesh,
      this.humanHeadMesh,
      this.humanLegLMesh,
      this.humanLegRMesh,
    ]) {
      m.count = idx;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    this.humanHatMesh.count = hatCount;
    this.humanHatMesh.instanceMatrix.needsUpdate = true;
    if (this.humanHatMesh.instanceColor)
      this.humanHatMesh.instanceColor.needsUpdate = true;
  }

  syncVehicles(
    vehicles: ReadonlySet<VehicleState>,
    dt: number,
    timeSec: number,
  ): void {
    let carIdx = 0;
    let sirenCount = 0;
    let heli: VehicleState | null = null;
    const flashBlue = Math.floor(timeSec * 8) % 2 === 0;

    for (const v of vehicles) {
      if (v.kind === "helicopter") {
        heli = v;
        continue;
      }
      if (carIdx >= MAX_VEHICLES) continue;

      const x = v.x * PX_TO_3D;
      const z = v.y * PX_TO_3D;
      const len = v.width * PX_TO_3D;
      const wid = v.height * PX_TO_3D;
      const bodyH =
        v.kind === "van" || v.kind === "swat_van"
          ? 0.56
          : v.kind === "motorcycle"
            ? 0.3
            : 0.4;
      const yaw = -v.angle;

      // Chassis
      this.dummy.position.set(x, bodyH * 0.5 + 0.08, z);
      this.dummy.rotation.set(0, yaw, 0);
      this.dummy.scale.set(len, bodyH, wid);
      this.dummy.updateMatrix();
      this.carBodyMesh.setMatrixAt(carIdx, this.dummy.matrix);
      const col = v.hp <= 0 ? 0x444444 : VEHICLE_COLORS[v.kind];
      this.carBodyMesh.setColorAt(carIdx, this.tmpColor.setHex(col));

      // Cabin / windshield
      this.dummy.position.set(
        x - Math.cos(v.angle) * len * 0.08,
        bodyH + 0.16,
        z - Math.sin(v.angle) * len * 0.08,
      );
      this.dummy.scale.set(
        len * 0.52,
        v.kind === "motorcycle" ? 0.18 : 0.28,
        wid * 0.82,
      );
      this.dummy.updateMatrix();
      this.carCabinMesh.setMatrixAt(carIdx, this.dummy.matrix);

      // Police siren lightbar
      if (v.isPolice) {
        this.dummy.position.set(x, bodyH + 0.34, z);
        this.dummy.scale.set(0.24, 0.12, wid * 0.65);
        this.dummy.updateMatrix();
        this.carSirenMesh.setMatrixAt(sirenCount, this.dummy.matrix);
        this.carSirenMesh.setColorAt(
          sirenCount,
          this.tmpColor.setHex(
            v.sirenActive ? (flashBlue ? 0x3b8bff : 0xff3b46) : 0x557799,
          ),
        );
        sirenCount++;
      }

      carIdx++;
    }

    this.carBodyMesh.count = carIdx;
    this.carBodyMesh.instanceMatrix.needsUpdate = true;
    if (this.carBodyMesh.instanceColor)
      this.carBodyMesh.instanceColor.needsUpdate = true;
    this.carCabinMesh.count = carIdx;
    this.carCabinMesh.instanceMatrix.needsUpdate = true;
    this.carSirenMesh.count = sirenCount;
    this.carSirenMesh.instanceMatrix.needsUpdate = true;
    if (this.carSirenMesh.instanceColor)
      this.carSirenMesh.instanceColor.needsUpdate = true;

    if (heli) {
      this.heliGroup.visible = true;
      this.heliGroup.position.set(heli.x * PX_TO_3D, 6.2, heli.y * PX_TO_3D);
      this.heliGroup.rotation.y = -heli.angle;
      this.rotorAngle = (this.rotorAngle + dt * 22) % (Math.PI * 2);
      this.heliMainRotor.rotation.y = this.rotorAngle;
      this.heliTailRotor.rotation.z = this.rotorAngle * 1.4;
    } else {
      this.heliGroup.visible = false;
    }
  }

  syncWorldPropsAndEffects(
    projectiles: ReadonlySet<ProjectileState>,
    effects: readonly EffectParticle[],
    pickups: ReadonlySet<PickupState>,
    roadblocks: readonly RoadblockState[],
    spikeStrips: readonly SpikeStripState[],
    markerX: number | null,
    markerY: number | null,
    timeSec: number,
  ): void {
    let pIdx = 0;
    for (const p of projectiles) {
      if (pIdx >= MAX_PROJECTILES) break;
      this.dummy.position.set(p.x * PX_TO_3D, 0.72, p.y * PX_TO_3D);
      this.dummy.rotation.set(0, -p.angle, 0);
      this.dummy.scale.set(p.isThrowable ? 2 : 1.3, 1, 1);
      this.dummy.updateMatrix();
      this.projMesh.setMatrixAt(pIdx++, this.dummy.matrix);
    }
    this.projMesh.count = pIdx;
    this.projMesh.instanceMatrix.needsUpdate = true;

    let sIdx = 0;
    for (const fx of effects) {
      if (sIdx >= MAX_SMOKE) break;
      const lifeRatio = Math.max(0.1, fx.life / fx.maxLife);
      const scale =
        fx.scale * (fx.kind === "smoke_puff" ? 1.8 - lifeRatio * 0.6 : 1.1);
      this.dummy.position.set(
        fx.x * PX_TO_3D,
        fx.kind === "smoke_puff" ? 0.8 + (1 - lifeRatio) * 1.4 : 0.75,
        fx.y * PX_TO_3D,
      );
      this.dummy.rotation.set(timeSec * 2, timeSec, 0);
      this.dummy.scale.set(scale, scale, scale);
      this.dummy.updateMatrix();
      this.smokeMesh.setMatrixAt(sIdx, this.dummy.matrix);
      this.smokeMesh.setColorAt(
        sIdx,
        this.tmpColor.setHex(fx.kind === "muzzle_flash" ? 0xffbb33 : 0xaab2be),
      );
      sIdx++;
    }
    this.smokeMesh.count = sIdx;
    this.smokeMesh.instanceMatrix.needsUpdate = true;
    if (this.smokeMesh.instanceColor)
      this.smokeMesh.instanceColor.needsUpdate = true;

    let pkIdx = 0;
    for (const pk of pickups) {
      if (pkIdx >= MAX_PICKUPS) break;
      this.dummy.position.set(
        pk.x * PX_TO_3D,
        0.48 + Math.sin(timeSec * 4 + pk.id) * 0.14,
        pk.y * PX_TO_3D,
      );
      this.dummy.rotation.set(0, timeSec * 2.2 + pk.id, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.pickupMesh.setMatrixAt(pkIdx, this.dummy.matrix);
      const pkColor =
        pk.kind === "cash"
          ? 0x42b056
          : pk.kind === "medkit"
            ? 0xf05252
            : pk.kind === "ammo"
              ? 0xd6b03c
              : 0x56a8f0;
      this.pickupMesh.setColorAt(pkIdx, this.tmpColor.setHex(pkColor));
      pkIdx++;
    }
    this.pickupMesh.count = pkIdx;
    this.pickupMesh.instanceMatrix.needsUpdate = true;
    if (this.pickupMesh.instanceColor)
      this.pickupMesh.instanceColor.needsUpdate = true;

    const rbCount = Math.min(MAX_ROADBLOCKS, roadblocks.length);
    for (let i = 0; i < rbCount; i++) {
      const rb = roadblocks[i]!;
      this.dummy.position.set(rb.x * PX_TO_3D, 0.28, rb.y * PX_TO_3D);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.roadblockMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.roadblockMesh.count = rbCount;
    this.roadblockMesh.instanceMatrix.needsUpdate = true;

    const spCount = Math.min(MAX_SPIKES, spikeStrips.length);
    for (let i = 0; i < spCount; i++) {
      const st = spikeStrips[i]!;
      this.dummy.position.set(st.x * PX_TO_3D, 0.08, st.y * PX_TO_3D);
      this.dummy.rotation.set(0, -st.angle, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.spikeMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.spikeMesh.count = spCount;
    this.spikeMesh.instanceMatrix.needsUpdate = true;

    if (markerX !== null && markerY !== null) {
      this.beaconBeam.visible = true;
      this.beaconBeam.position.set(markerX * PX_TO_3D, 9, markerY * PX_TO_3D);
      const pulse = 0.85 + Math.sin(timeSec * 5) * 0.15;
      this.beaconBeam.scale.set(pulse, 1, pulse);
    } else {
      this.beaconBeam.visible = false;
    }
  }

  destroy(): void {
    this.scene.remove(this.playerGroup, this.heliGroup, this.beaconBeam);
    for (const m of [
      this.humanTorsoMesh,
      this.humanHeadMesh,
      this.humanLegLMesh,
      this.humanLegRMesh,
      this.humanHatMesh,
      this.carBodyMesh,
      this.carCabinMesh,
      this.carSirenMesh,
      this.projMesh,
      this.smokeMesh,
      this.pickupMesh,
      this.roadblockMesh,
      this.spikeMesh,
    ]) {
      this.scene.remove(m);
      m.geometry.dispose();
    }
  }
}
