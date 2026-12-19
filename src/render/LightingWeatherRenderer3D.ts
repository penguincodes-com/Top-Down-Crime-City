import * as THREE from "three";
import type { VehicleState } from "../entities/VehicleState.ts";
import type { DayNightState } from "../systems/DayNightSystem.ts";
import { TILE_SIZE } from "../utils/math.ts";
import type { WeatherState } from "../world/WeatherSystem.ts";
import type { CityTextures3D } from "./ProceduralTextures3D.ts";

const PX_TO_3D = 1 / TILE_SIZE;
const MAX_RAIN = 300;

export class LightingWeatherRenderer3D {
  private readonly scene: THREE.Scene;
  private readonly maxLights: number;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly skyColor = new THREE.Color(0x7fb4e8);
  private readonly fog: THREE.Fog;

  private readonly nightGlowMesh: THREE.InstancedMesh;
  private readonly rainMesh: THREE.InstancedMesh;
  private readonly rainPositions: Array<{
    x: number;
    y: number;
    z: number;
    speed: number;
  }> = [];

  private readonly dummy = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();
  private activeLights = 0;

  constructor(
    scene: THREE.Scene,
    textures: CityTextures3D,
    maxLights = 40,
    enableShadows = true,
  ) {
    this.scene = scene;
    this.maxLights = maxLights;

    this.scene.background = this.skyColor;
    this.fog = new THREE.Fog(0x7fb4e8, 34, 68);
    this.scene.fog = this.fog;

    this.hemiLight = new THREE.HemisphereLight(0xdff0ff, 0x444b54, 0.9);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5dc, 1.15);
    this.sunLight.position.set(16, 28, 12);
    if (enableShadows) {
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(1024, 1024);
      this.sunLight.shadow.camera.near = 2;
      this.sunLight.shadow.camera.far = 75;
      const d = 28;
      this.sunLight.shadow.camera.left = -d;
      this.sunLight.shadow.camera.right = d;
      this.sunLight.shadow.camera.top = d;
      this.sunLight.shadow.camera.bottom = -d;
    }
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Pooled additive ground glow pools (capped at 40)
    const glowGeo = new THREE.PlaneGeometry(5.5, 5.5);
    glowGeo.rotateX(-Math.PI * 0.5);
    const glowMat = new THREE.MeshBasicMaterial({
      map: textures.radialGlow,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.nightGlowMesh = new THREE.InstancedMesh(glowGeo, glowMat, maxLights);
    this.nightGlowMesh.frustumCulled = false;
    this.nightGlowMesh.count = 0;
    this.scene.add(this.nightGlowMesh);

    // Pooled 300 3D rain streaks
    const rainGeo = new THREE.BoxGeometry(0.04, 0.75, 0.04);
    const rainMat = new THREE.MeshBasicMaterial({
      color: 0xaad4ff,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    this.rainMesh = new THREE.InstancedMesh(rainGeo, rainMat, MAX_RAIN);
    this.rainMesh.frustumCulled = false;
    this.rainMesh.count = 0;
    this.scene.add(this.rainMesh);

    for (let i = 0; i < MAX_RAIN; i++) {
      this.rainPositions.push({
        x: (Math.random() - 0.5) * 44,
        y: Math.random() * 18,
        z: (Math.random() - 0.5) * 44,
        speed: 18 + Math.random() * 8,
      });
    }
  }

  update(
    dt: number,
    playerX3d: number,
    playerZ3d: number,
    dayNight: DayNightState,
    weather: WeatherState,
    lamps: readonly { x: number; z: number }[],
    vehicles: ReadonlySet<VehicleState>,
  ): void {
    // Move directional shadow frustum with player
    this.sunLight.position.set(playerX3d + 16, 28, playerZ3d + 12);
    this.sunLight.target.position.set(playerX3d, 0, playerZ3d);
    this.sunLight.target.updateMatrixWorld();

    // Dynamic Sky & Lighting by phase
    const nf = dayNight.nightFactor;
    if (dayNight.phase === "dawn") {
      this.skyColor.setHex(0xe89b6c).lerp(new THREE.Color(0x7fb4e8), 1 - nf);
      this.sunLight.color.setHex(0xffc084);
    } else if (dayNight.phase === "dusk") {
      this.skyColor.setHex(0xd46a4e).lerp(new THREE.Color(0x0b1228), nf);
      this.sunLight.color.setHex(0xff9b62);
    } else if (dayNight.phase === "night") {
      this.skyColor.setHex(0x0b1228);
      this.sunLight.color.setHex(0x6b88c8);
    } else {
      this.skyColor.setHex(0x7fb4e8);
      this.sunLight.color.setHex(0xfff5dc);
    }

    if (weather.intensity > 0.1) {
      this.skyColor.lerp(new THREE.Color(0x424d5c), weather.intensity * 0.45);
    }

    this.fog.color.copy(this.skyColor);
    this.hemiLight.intensity = 0.92 - nf * 0.52;
    this.sunLight.intensity = 1.2 - nf * 0.72;

    // Additive Night Glows (max 40)
    let usedLights = 0;
    if (nf > 0.05) {
      const rangeSq = 32 * 32;
      for (const v of vehicles) {
        if (usedLights >= this.maxLights) break;
        if (v.hp <= 0 || (v.isParked && v.driverId === null)) continue;
        const vx = v.x * PX_TO_3D;
        const vz = v.y * PX_TO_3D;
        const dx = vx - playerX3d;
        const dz = vz - playerZ3d;
        if (dx * dx + dz * dz > rangeSq) continue;
        const hx = vx + Math.cos(v.angle) * 1.4;
        const hz = vz + Math.sin(v.angle) * 1.4;
        this.dummy.position.set(hx, 0.06, hz);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(0.85, 1, 0.85);
        this.dummy.updateMatrix();
        this.nightGlowMesh.setMatrixAt(usedLights, this.dummy.matrix);
        this.nightGlowMesh.setColorAt(
          usedLights,
          this.tmpColor.setHex(0xfff0b0),
        );
        usedLights++;
      }

      for (let i = 0; i < lamps.length && usedLights < this.maxLights; i++) {
        const l = lamps[i]!;
        const dx = l.x - playerX3d;
        const dz = l.z - playerZ3d;
        if (dx * dx + dz * dz > rangeSq) continue;
        this.dummy.position.set(l.x, 0.05, l.z);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(1.15, 1, 1.15);
        this.dummy.updateMatrix();
        this.nightGlowMesh.setMatrixAt(usedLights, this.dummy.matrix);
        this.nightGlowMesh.setColorAt(
          usedLights,
          this.tmpColor.setHex(0xffd07a),
        );
        usedLights++;
      }
    }
    this.nightGlowMesh.count = usedLights;
    this.nightGlowMesh.instanceMatrix.needsUpdate = true;
    if (this.nightGlowMesh.instanceColor)
      this.nightGlowMesh.instanceColor.needsUpdate = true;
    this.activeLights = usedLights;

    // Rain Particles (max 300)
    const rainCount =
      weather.intensity <= 0.02 ? 0 : Math.floor(MAX_RAIN * weather.intensity);
    for (let i = 0; i < rainCount; i++) {
      const rp = this.rainPositions[i]!;
      rp.y -= rp.speed * dt;
      rp.x -= 2.5 * dt;
      if (rp.y < 0) {
        rp.y = 16 + Math.random() * 4;
        rp.x = (Math.random() - 0.5) * 44;
        rp.z = (Math.random() - 0.5) * 44;
      }
      this.dummy.position.set(playerX3d + rp.x, rp.y, playerZ3d + rp.z);
      this.dummy.rotation.set(0, 0, 0.14);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.rainMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.rainMesh.count = rainCount;
    this.rainMesh.instanceMatrix.needsUpdate = true;
  }

  getActiveLightCount(): number {
    return this.activeLights;
  }

  getActiveRainCount(): number {
    return this.rainMesh.count;
  }

  destroy(): void {
    this.scene.remove(
      this.hemiLight,
      this.sunLight,
      this.sunLight.target,
      this.nightGlowMesh,
      this.rainMesh,
    );
    this.nightGlowMesh.geometry.dispose();
    this.rainMesh.geometry.dispose();
  }
}
