import * as THREE from "three";
import type { TrafficLightSystem } from "../systems/TrafficLightSystem.ts";
import type { ChunkCoord } from "../world/ChunkStreamer.ts";
import type { WorldGrid } from "../world/WorldGrid.ts";
import { CHUNK_TILES } from "../utils/math.ts";
import type { CityTextures3D } from "./ProceduralTextures3D.ts";

interface ChunkGroundSlot {
  chunkKey: string | null;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  mesh: THREE.Mesh;
}

const MAX_STATIC_BUILDINGS = 6000;
const MAX_STATIC_ROOFS = 3000;
const MAX_STATIC_TREES = 1800;
const MAX_STATIC_PROPS = 2600;
const MAX_STATIC_LAMPS = 900;
const MAX_TRAFFIC_LIGHTS = 220;

/**
 * Renders the expansive 512x512 city in true 3D by streaming 16x16 chunk ground canvases
 * and batching all 3D buildings, roofs, trees, containers, cranes, and lamps into global InstancedMeshes.
 */
export class WorldRenderer3D {
  private readonly scene: THREE.Scene;
  private readonly textures: CityTextures3D;
  private readonly grid: WorldGrid;

  private readonly chunkSlots = new Map<string, ChunkGroundSlot>();
  private readonly freeSlots: ChunkGroundSlot[] = [];
  private readonly groundGeo = new THREE.PlaneGeometry(
    CHUNK_TILES,
    CHUNK_TILES,
  );

  private readonly buildingMat: THREE.MeshLambertMaterial;
  private readonly solidMat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
  });
  private readonly lampBulbMat = new THREE.MeshBasicMaterial({
    color: 0xffe49a,
  });
  private readonly signalBulbMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
  });

  private readonly buildingsMesh: THREE.InstancedMesh;
  private readonly roofsMesh: THREE.InstancedMesh;
  private readonly treeTrunksMesh: THREE.InstancedMesh;
  private readonly treeCanopiesMesh: THREE.InstancedMesh;
  private readonly propsMesh: THREE.InstancedMesh;
  private readonly lampPolesMesh: THREE.InstancedMesh;
  private readonly lampBulbsMesh: THREE.InstancedMesh;
  private readonly signalPolesMesh: THREE.InstancedMesh;
  private readonly signalBulbsMesh: THREE.InstancedMesh;

  private readonly activeLampPositions: Array<{ x: number; z: number }> = [];
  private readonly activeSignalTiles: Array<{
    tx: number;
    ty: number;
    idx: number;
  }> = [];

  private readonly dummy = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();

  constructor(
    scene: THREE.Scene,
    grid: WorldGrid,
    textures: CityTextures3D,
    initialSlots = 56,
  ) {
    this.scene = scene;
    this.grid = grid;
    this.textures = textures;
    this.groundGeo.rotateX(-Math.PI * 0.5);

    for (let i = 0; i < initialSlots; i++) {
      this.freeSlots.push(this.createChunkSlot());
    }

    this.buildingMat = new THREE.MeshLambertMaterial({
      map: textures.buildingFacade,
      emissiveMap: textures.buildingEmissive,
      emissive: new THREE.Color(0xffdfa0),
      emissiveIntensity: 0,
    });

    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const roofGeo = new THREE.ConeGeometry(0.75, 0.7, 4);
    roofGeo.rotateY(Math.PI * 0.25);
    const trunkGeo = new THREE.CylinderGeometry(0.12, 0.16, 1.0, 6);
    const canopyGeo = new THREE.DodecahedronGeometry(0.55, 0);
    const poleGeo = new THREE.CylinderGeometry(0.06, 0.08, 1.0, 6);
    const bulbGeo = new THREE.BoxGeometry(0.24, 0.16, 0.24);

    this.buildingsMesh = new THREE.InstancedMesh(
      boxGeo,
      this.buildingMat,
      MAX_STATIC_BUILDINGS,
    );
    this.buildingsMesh.castShadow = true;
    this.buildingsMesh.receiveShadow = true;

    this.roofsMesh = new THREE.InstancedMesh(
      roofGeo,
      this.solidMat,
      MAX_STATIC_ROOFS,
    );
    this.roofsMesh.castShadow = true;

    this.treeTrunksMesh = new THREE.InstancedMesh(
      trunkGeo,
      this.solidMat,
      MAX_STATIC_TREES,
    );
    this.treeCanopiesMesh = new THREE.InstancedMesh(
      canopyGeo,
      this.solidMat,
      MAX_STATIC_TREES,
    );
    this.treeCanopiesMesh.castShadow = true;

    this.propsMesh = new THREE.InstancedMesh(
      boxGeo,
      this.solidMat,
      MAX_STATIC_PROPS,
    );
    this.propsMesh.castShadow = true;

    this.lampPolesMesh = new THREE.InstancedMesh(
      poleGeo,
      this.solidMat,
      MAX_STATIC_LAMPS,
    );
    this.lampBulbsMesh = new THREE.InstancedMesh(
      bulbGeo,
      this.lampBulbMat,
      MAX_STATIC_LAMPS,
    );

    this.signalPolesMesh = new THREE.InstancedMesh(
      poleGeo,
      this.solidMat,
      MAX_TRAFFIC_LIGHTS,
    );
    this.signalBulbsMesh = new THREE.InstancedMesh(
      bulbGeo,
      this.signalBulbMat,
      MAX_TRAFFIC_LIGHTS,
    );

    for (const m of [
      this.buildingsMesh,
      this.roofsMesh,
      this.treeTrunksMesh,
      this.treeCanopiesMesh,
      this.propsMesh,
      this.lampPolesMesh,
      this.lampBulbsMesh,
      this.signalPolesMesh,
      this.signalBulbsMesh,
    ]) {
      m.frustumCulled = false;
      m.count = 0;
      this.scene.add(m);
    }
  }

  syncChunks(
    loaded: ChunkCoord[],
    unloaded: ChunkCoord[],
    activeChunks: ChunkCoord[],
  ): boolean {
    if (loaded.length === 0 && unloaded.length === 0) return false;

    for (const coord of unloaded) {
      const slot = this.chunkSlots.get(coord.key);
      if (slot) {
        slot.chunkKey = null;
        slot.mesh.visible = false;
        this.chunkSlots.delete(coord.key);
        this.freeSlots.push(slot);
      }
    }

    for (const coord of loaded) {
      if (this.chunkSlots.has(coord.key)) continue;
      const slot = this.freeSlots.pop() ?? this.createChunkSlot();
      this.populateChunkGround(slot, coord.cx, coord.cy, coord.key);
      this.chunkSlots.set(coord.key, slot);
    }

    this.rebuildStaticInstances(activeChunks);
    return true;
  }

  setNightEmissive(nightFactor: number): void {
    this.buildingMat.emissiveIntensity = nightFactor * 1.1;
    const bulbBright = 0.35 + nightFactor * 0.65;
    this.lampBulbMat.color.setRGB(
      bulbBright,
      bulbBright * 0.9,
      bulbBright * 0.62,
    );
  }

  syncTrafficLights(trafficLights: TrafficLightSystem): void {
    for (const sig of this.activeSignalTiles) {
      const light = trafficLights.getLightAtIntersection(
        sig.tx + 1,
        sig.ty + 1,
      );
      const color = light?.nsColor ?? "green";
      this.tmpColor.setHex(
        color === "green" ? 0x3ad65a : color === "yellow" ? 0xf2c938 : 0xe54646,
      );
      this.signalBulbsMesh.setColorAt(sig.idx, this.tmpColor);
    }
    if (this.signalBulbsMesh.instanceColor) {
      this.signalBulbsMesh.instanceColor.needsUpdate = true;
    }
  }

  getActiveLampPositions(): readonly { x: number; z: number }[] {
    return this.activeLampPositions;
  }

  getActiveChunkCount(): number {
    return this.chunkSlots.size;
  }

  destroy(): void {
    for (const slot of this.chunkSlots.values()) {
      this.scene.remove(slot.mesh);
      slot.texture.dispose();
    }
    for (const slot of this.freeSlots) {
      this.scene.remove(slot.mesh);
      slot.texture.dispose();
    }
    this.chunkSlots.clear();
    this.freeSlots.length = 0;
    this.groundGeo.dispose();

    for (const m of [
      this.buildingsMesh,
      this.roofsMesh,
      this.treeTrunksMesh,
      this.treeCanopiesMesh,
      this.propsMesh,
      this.lampPolesMesh,
      this.lampBulbsMesh,
      this.signalPolesMesh,
      this.signalBulbsMesh,
    ]) {
      this.scene.remove(m);
      m.geometry.dispose();
    }
    this.buildingMat.dispose();
    this.solidMat.dispose();
    this.lampBulbMat.dispose();
    this.signalBulbMat.dispose();
  }

  private createChunkSlot(): ChunkGroundSlot {
    const canvas = document.createElement("canvas");
    canvas.width = CHUNK_TILES * 16;
    canvas.height = CHUNK_TILES * 16;
    const ctx = canvas.getContext("2d")!;
    const texture = new THREE.CanvasTexture(canvas);
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshLambertMaterial({ map: texture });
    const mesh = new THREE.Mesh(this.groundGeo, mat);
    mesh.receiveShadow = true;
    mesh.visible = false;
    this.scene.add(mesh);
    return { chunkKey: null, canvas, ctx, texture, mesh };
  }

  private populateChunkGround(
    slot: ChunkGroundSlot,
    cx: number,
    cy: number,
    key: string,
  ): void {
    const baseTx = cx * CHUNK_TILES;
    const baseTy = cy * CHUNK_TILES;
    const w = this.grid.widthTiles;
    const h = this.grid.heightTiles;
    const ts = 16;

    for (let ly = 0; ly < CHUNK_TILES; ly++) {
      const ty = baseTy + ly;
      for (let lx = 0; lx < CHUNK_TILES; lx++) {
        const tx = baseTx + lx;
        let gid = 1;
        if (tx >= 0 && ty >= 0 && tx < w && ty < h) {
          gid = this.grid.ground[ty * w + tx] ?? 1;
          if (gid <= 0) gid = 1;
        }
        const idx = gid - 1;
        const sx = (idx % 16) * ts;
        const sy = Math.floor(idx / 16) * ts;
        slot.ctx.drawImage(
          this.textures.tilesetImage,
          sx,
          sy,
          ts,
          ts,
          lx * ts,
          ly * ts,
          ts,
          ts,
        );
      }
    }

    slot.texture.needsUpdate = true;
    slot.mesh.position.set(
      baseTx + CHUNK_TILES * 0.5,
      0,
      baseTy + CHUNK_TILES * 0.5,
    );
    slot.mesh.visible = true;
    slot.chunkKey = key;
  }

  private rebuildStaticInstances(activeChunks: ChunkCoord[]): void {
    let bCount = 0;
    let rCount = 0;
    let tCount = 0;
    let pCount = 0;
    let lCount = 0;
    let sCount = 0;

    this.activeLampPositions.length = 0;
    this.activeSignalTiles.length = 0;

    const w = this.grid.widthTiles;
    const h = this.grid.heightTiles;

    for (const chunk of activeChunks) {
      const baseTx = chunk.cx * CHUNK_TILES;
      const baseTy = chunk.cy * CHUNK_TILES;

      for (let ly = 0; ly < CHUNK_TILES; ly++) {
        const ty = baseTy + ly;
        if (ty < 0 || ty >= h) continue;
        for (let lx = 0; lx < CHUNK_TILES; lx++) {
          const tx = baseTx + lx;
          if (tx < 0 || tx >= w) continue;

          const i = ty * w + tx;
          const wall = this.grid.walls[i] ?? 0;
          const ground = this.grid.ground[i] ?? 0;
          const stories = Math.max(1, this.grid.heights[i] ?? 1);
          const wx = tx + 0.5;
          const wz = ty + 0.5;

          // Street lamps
          if (ground === 25 && lCount < MAX_STATIC_LAMPS) {
            this.dummy.position.set(wx, 1.35, wz);
            this.dummy.rotation.set(0, 0, 0);
            this.dummy.scale.set(1, 2.7, 1);
            this.dummy.updateMatrix();
            this.lampPolesMesh.setMatrixAt(lCount, this.dummy.matrix);
            this.lampPolesMesh.setColorAt(
              lCount,
              this.tmpColor.setHex(0x4a505a),
            );

            this.dummy.position.set(wx, 2.75, wz);
            this.dummy.scale.set(1, 1, 1);
            this.dummy.updateMatrix();
            this.lampBulbsMesh.setMatrixAt(lCount, this.dummy.matrix);
            this.activeLampPositions.push({ x: wx, z: wz });
            lCount++;
          }

          // Traffic light poles
          if (ground === 26 && sCount < MAX_TRAFFIC_LIGHTS) {
            this.dummy.position.set(wx, 1.25, wz);
            this.dummy.rotation.set(0, 0, 0);
            this.dummy.scale.set(1, 2.5, 1);
            this.dummy.updateMatrix();
            this.signalPolesMesh.setMatrixAt(sCount, this.dummy.matrix);
            this.signalPolesMesh.setColorAt(
              sCount,
              this.tmpColor.setHex(0x282c32),
            );

            this.dummy.position.set(wx, 2.55, wz);
            this.dummy.scale.set(1.2, 1.4, 1.2);
            this.dummy.updateMatrix();
            this.signalBulbsMesh.setMatrixAt(sCount, this.dummy.matrix);
            this.activeSignalTiles.push({ tx, ty, idx: sCount });
            sCount++;
          }

          if (wall === 0 || wall === 9) continue;

          // Buildings (14 downtown, 15 residential, 16 industrial, 17 harbor)
          if (wall >= 14 && wall <= 17 && bCount < MAX_STATIC_BUILDINGS) {
            const bHeight =
              wall === 14
                ? stories * 0.92
                : wall === 15
                  ? stories * 0.8 + 0.5
                  : stories * 0.82;
            this.dummy.position.set(wx, bHeight * 0.5, wz);
            this.dummy.rotation.set(0, 0, 0);
            this.dummy.scale.set(1.0, bHeight, 1.0);
            this.dummy.updateMatrix();
            this.buildingsMesh.setMatrixAt(bCount, this.dummy.matrix);

            const tint =
              wall === 14
                ? (tx + ty) % 3 === 0
                  ? 0x5c7296
                  : 0x7a8ca8
                : wall === 15
                  ? 0xc97b62
                  : wall === 16
                    ? 0x8e939c
                    : 0x4b749c;
            this.buildingsMesh.setColorAt(bCount, this.tmpColor.setHex(tint));
            bCount++;

            // Residential gabled roofs & downtown rooftop units
            if (wall === 15 && rCount < MAX_STATIC_ROOFS) {
              this.dummy.position.set(wx, bHeight + 0.35, wz);
              this.dummy.scale.set(1.05, 0.9, 1.05);
              this.dummy.updateMatrix();
              this.roofsMesh.setMatrixAt(rCount, this.dummy.matrix);
              this.roofsMesh.setColorAt(rCount, this.tmpColor.setHex(0x8c3a2b));
              rCount++;
            } else if (
              wall === 14 &&
              (tx + ty) % 4 === 0 &&
              pCount < MAX_STATIC_PROPS
            ) {
              this.dummy.position.set(wx, bHeight + 0.2, wz);
              this.dummy.scale.set(0.45, 0.4, 0.45);
              this.dummy.updateMatrix();
              this.propsMesh.setMatrixAt(pCount, this.dummy.matrix);
              this.propsMesh.setColorAt(pCount, this.tmpColor.setHex(0x525864));
              pCount++;
            }
            continue;
          }

          // Trees & Hedges (19 tree, 30 hedge)
          if (wall === 19 && tCount < MAX_STATIC_TREES) {
            this.dummy.position.set(wx, 0.55, wz);
            this.dummy.rotation.set(0, 0, 0);
            this.dummy.scale.set(1, 1.1, 1);
            this.dummy.updateMatrix();
            this.treeTrunksMesh.setMatrixAt(tCount, this.dummy.matrix);
            this.treeTrunksMesh.setColorAt(
              tCount,
              this.tmpColor.setHex(0x6b472c),
            );

            this.dummy.position.set(wx, 1.4, wz);
            this.dummy.scale.set(1.05, 1.15, 1.05);
            this.dummy.updateMatrix();
            this.treeCanopiesMesh.setMatrixAt(tCount, this.dummy.matrix);
            this.treeCanopiesMesh.setColorAt(
              tCount,
              this.tmpColor.setHex(0x2d7a36),
            );
            tCount++;
            continue;
          }

          if (wall === 30 && pCount < MAX_STATIC_PROPS) {
            this.dummy.position.set(wx, 0.35, wz);
            this.dummy.rotation.set(0, 0, 0);
            this.dummy.scale.set(0.92, 0.7, 0.92);
            this.dummy.updateMatrix();
            this.propsMesh.setMatrixAt(pCount, this.dummy.matrix);
            this.propsMesh.setColorAt(pCount, this.tmpColor.setHex(0x2c6e34));
            pCount++;
            continue;
          }

          // Fences (18), Crates / Containers (27), Harbor Cranes (28)
          if (pCount < MAX_STATIC_PROPS) {
            if (wall === 18) {
              this.dummy.position.set(wx, 0.45, wz);
              this.dummy.scale.set(0.95, 0.9, 0.2);
              this.tmpColor.setHex(0x707884);
            } else if (wall === 27) {
              const ch = stories * 0.75;
              this.dummy.position.set(wx, ch * 0.5, wz);
              this.dummy.scale.set(0.88, ch, 0.88);
              const containerColors = [0xc2483c, 0x3b76b8, 0xd49c34, 0x458e58];
              this.tmpColor.setHex(
                containerColors[(tx + ty) % containerColors.length]!,
              );
            } else {
              // Crane tower
              const ch = 4.6;
              this.dummy.position.set(wx, ch * 0.5, wz);
              this.dummy.scale.set(0.75, ch, 0.75);
              this.tmpColor.setHex(0xe0aa26);
            }
            this.dummy.rotation.set(0, 0, 0);
            this.dummy.updateMatrix();
            this.propsMesh.setMatrixAt(pCount, this.dummy.matrix);
            this.propsMesh.setColorAt(pCount, this.tmpColor);
            pCount++;
          }
        }
      }
    }

    this.buildingsMesh.count = bCount;
    this.roofsMesh.count = rCount;
    this.treeTrunksMesh.count = tCount;
    this.treeCanopiesMesh.count = tCount;
    this.propsMesh.count = pCount;
    this.lampPolesMesh.count = lCount;
    this.lampBulbsMesh.count = lCount;
    this.signalPolesMesh.count = sCount;
    this.signalBulbsMesh.count = sCount;

    for (const m of [
      this.buildingsMesh,
      this.roofsMesh,
      this.treeTrunksMesh,
      this.treeCanopiesMesh,
      this.propsMesh,
      this.lampPolesMesh,
      this.lampBulbsMesh,
      this.signalPolesMesh,
      this.signalBulbsMesh,
    ]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }
}
