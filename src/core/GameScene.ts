import Phaser from "phaser";
import balanceData from "../../data/balance.json";
import cityMetaRaw from "../../data/city_meta.json";
import { EventBus } from "../core/EventBus.ts";
import { FixedLoop } from "../core/FixedLoop.ts";
import { InputManager } from "../core/InputManager.ts";
import { Profiler } from "../core/Profiler.ts";
import { createInitialPlayerState } from "../entities/PlayerState.ts";
import type { PlayerState } from "../entities/types.ts";
import { EntityRenderer } from "../render/EntityRenderer.ts";
import { LightingRenderer } from "../render/LightingRenderer.ts";
import { WorldRenderer } from "../render/WorldRenderer.ts";
import { CombatSystem, getWeaponSpec } from "../systems/CombatSystem.ts";
import { DayNightSystem } from "../systems/DayNightSystem.ts";
import { updatePlayerOnFoot } from "../systems/MovementSystem.ts";
import { PedestrianSystem } from "../systems/PedestrianSystem.ts";
import { PoliceSystem } from "../systems/PoliceSystem.ts";
import { TrafficLightSystem } from "../systems/TrafficLightSystem.ts";
import { TrafficSystem } from "../systems/TrafficSystem.ts";
import {
  findVehicleById,
  pxPerSecToKmh,
  tryEnterOrExitVehicle,
  updatePlayerVehicle,
} from "../systems/VehicleSystem.ts";
import { WantedSystem } from "../systems/WantedSystem.ts";
import { DebugOverlay } from "../ui/DebugOverlay.ts";
import { ChunkStreamer } from "../world/ChunkStreamer.ts";
import type { CityMetadata } from "../world/CityMeta.ts";
import {
  createWorldGridFromTiled,
  type WorldGrid,
} from "../world/WorldGrid.ts";
import { CHUNK_TILES, TILE_SIZE, worldToTile } from "../utils/math.ts";

const CITY_META = cityMetaRaw as CityMetadata;

declare global {
  interface Window {
    __GAME_DEBUG__?: {
      getPlayer: () => PlayerState;
      getProfiler: () => Profiler;
      getInput: () => InputManager;
      toggleDebug: () => boolean;
      setTimeHours: (hours: number) => void;
      getTraffic: () => TrafficSystem;
      getCombat: () => CombatSystem;
      getPolice: () => PoliceSystem;
      getWanted: () => WantedSystem;
    };
  }
}

export class GameScene extends Phaser.Scene {
  readonly eventsBus = new EventBus();
  readonly inputManager = new InputManager();
  readonly fixedLoop = new FixedLoop(60);
  readonly profiler = new Profiler();

  private worldRenderer!: WorldRenderer;
  private entityRenderer!: EntityRenderer;
  private lightingRenderer!: LightingRenderer;
  private worldGrid!: WorldGrid;
  private chunkStreamer!: ChunkStreamer;
  private trafficLights!: TrafficLightSystem;
  private dayNight!: DayNightSystem;
  private pedestrianSystem!: PedestrianSystem;
  private trafficSystem!: TrafficSystem;
  private combatSystem!: CombatSystem;
  private policeSystem!: PoliceSystem;
  private wantedSystem!: WantedSystem;
  private player!: PlayerState;
  private debugOverlay: DebugOverlay | null = null;
  private hudStrip: HTMLDivElement | null = null;
  private paused = false;

  constructor() {
    super({ key: "GameScene" });
  }

  preload(): void {
    this.load.image("city_tileset", "./assets/tiles/city_tileset.png");
    this.load.atlas(
      "atlas",
      "./assets/sprites/atlas.png",
      "./assets/sprites/atlas.json",
    );
    this.load.tilemapTiledJSON("city_map", "./maps/city.json");
  }

  create(): void {
    this.worldRenderer = new WorldRenderer();
    this.entityRenderer = new EntityRenderer(this);
    this.lightingRenderer = new LightingRenderer(
      this,
      balanceData.world.maxNightLights,
    );

    const rawMap = this.worldRenderer.parseTiledMap(this, "city_map");
    this.worldGrid = createWorldGridFromTiled(rawMap);

    this.chunkStreamer = new ChunkStreamer(
      this.worldGrid.widthTiles,
      this.worldGrid.heightTiles,
      CHUNK_TILES,
      1,
    );
    this.worldRenderer.initChunked(this, this.worldGrid, "city_tileset", 30);

    this.trafficLights = new TrafficLightSystem(CITY_META.intersections, {
      greenSec: balanceData.world.trafficGreenSec,
      yellowSec: balanceData.world.trafficYellowSec,
      redSec: balanceData.world.trafficRedSec,
    });
    this.dayNight = new DayNightSystem(
      balanceData.world.dayLengthRealMinutes,
      balanceData.world.nightVisibilityMultiplier,
    );
    this.pedestrianSystem = new PedestrianSystem();
    this.trafficSystem = new TrafficSystem();
    this.trafficSystem.spawnParkedVehicles(
      CITY_META.parkedSpots,
      this.worldGrid,
    );
    this.combatSystem = new CombatSystem();
    this.policeSystem = new PoliceSystem();
    this.wantedSystem = new WantedSystem(balanceData.wanted);

    this.eventsBus.on("crime:committed", (evt) => {
      if (!evt.perpetratorIsPlayer) return;
      const vis = this.dayNight.getState().visibilityMultiplier;
      this.wantedSystem.reportCrime(
        evt.type,
        evt.x,
        evt.y,
        this.player,
        this.worldGrid,
        this.pedestrianSystem.pool.active,
        this.policeSystem.officers.active,
        vis,
        this.eventsBus,
      );
    });

    const spawnObj = this.worldGrid.spawns.find(
      (s) => s.name === "player_spawn",
    );
    const spawnX = spawnObj
      ? spawnObj.x
      : CITY_META.spawnTile.tx * TILE_SIZE + 16;
    const spawnY = spawnObj
      ? spawnObj.y
      : CITY_META.spawnTile.ty * TILE_SIZE + 16;
    this.player = createInitialPlayerState(spawnX, spawnY);

    this.entityRenderer.initPools(
      this.pedestrianSystem.maxActive,
      this.trafficSystem.maxVehicles,
      this.combatSystem.maxProjectiles,
      96,
      this.policeSystem.maxOfficers,
    );
    this.entityRenderer.initPlayer(this.player);
    this.lightingRenderer.init();

    const cam = this.cameras.main;
    cam.setBounds(0, 0, this.worldGrid.widthPx, this.worldGrid.heightPx);
    cam.centerOn(this.player.x, this.player.y);

    // Stream initial chunks immediately around spawn
    const initDiff = this.chunkStreamer.update(
      cam.scrollX,
      cam.scrollY,
      cam.width,
      cam.height,
    );
    this.worldRenderer.syncChunks(initDiff.loaded, initDiff.unloaded);

    this.inputManager.attach(window);

    const uiRoot = document.getElementById("ui-root");
    if (uiRoot) {
      this.debugOverlay = new DebugOverlay(uiRoot);
      this.hudStrip = document.createElement("div");
      this.hudStrip.id = "m1-hud";
      this.hudStrip.className = "hud-pill";
      uiRoot.appendChild(this.hudStrip);
    }

    window.__GAME_DEBUG__ = {
      getPlayer: () => this.player,
      getProfiler: () => this.profiler,
      getInput: () => this.inputManager,
      toggleDebug: () => this.profiler.toggle(),
      setTimeHours: (h: number) => this.dayNight.setTime(h),
      getTraffic: () => this.trafficSystem,
      getCombat: () => this.combatSystem,
      getPolice: () => this.policeSystem,
      getWanted: () => this.wantedSystem,
    };

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.inputManager.detach();
      this.debugOverlay?.destroy();
      this.hudStrip?.remove();
      this.lightingRenderer.destroy();
      this.entityRenderer.destroy();
      this.worldRenderer.destroy();
    });
  }

  override update(_time: number, deltaMs: number): void {
    const snapInput = this.inputManager.sample();

    if (snapInput.toggleDebugPressed) {
      const enabled = this.profiler.toggle();
      this.eventsBus.emit("game:debugToggled", { enabled });
    }
    if (snapInput.pausePressed) {
      this.paused = !this.paused;
      this.eventsBus.emit("game:pauseToggled", { paused: this.paused });
    }
    this.inputManager.consumeUiActions();

    const cam = this.cameras.main;
    const chunkDiff = this.chunkStreamer.update(
      cam.scrollX,
      cam.scrollY,
      cam.width,
      cam.height,
    );
    if (chunkDiff.loaded.length > 0 || chunkDiff.unloaded.length > 0) {
      this.worldRenderer.syncChunks(chunkDiff.loaded, chunkDiff.unloaded);
    }

    const simStart = performance.now();
    let simSteps = 0;
    if (!this.paused) {
      const camCenterX = cam.scrollX + cam.width * 0.5;
      const camCenterY = cam.scrollY + cam.height * 0.5;

      let aimWorldX: number | null = null;
      let aimWorldY: number | null = null;
      if (snapInput.pointerActive) {
        const worldPt = cam.getWorldPoint(
          snapInput.pointerScreenX *
            (cam.width / Math.max(1, this.scale.displaySize.width)),
          snapInput.pointerScreenY *
            (cam.height / Math.max(1, this.scale.displaySize.height)),
        );
        aimWorldX = worldPt.x;
        aimWorldY = worldPt.y;
      }

      const stepInput = { ...snapInput };
      const tickRes = this.fixedLoop.tick(deltaMs / 1000, (dt) => {
        if (stepInput.interactPressed) {
          tryEnterOrExitVehicle(
            this.player,
            this.trafficSystem,
            this.pedestrianSystem,
            this.worldGrid,
            this.eventsBus,
            balanceData.vehicles,
          );
        }

        if (this.player.vehicleId !== null) {
          updatePlayerVehicle(
            this.player,
            this.trafficSystem,
            this.pedestrianSystem,
            this.worldGrid,
            this.eventsBus,
            stepInput,
            balanceData.vehicles,
            dt,
            1,
            this.policeSystem.roadblocks,
          );
        } else {
          updatePlayerOnFoot(
            this.player,
            stepInput,
            this.worldGrid,
            balanceData.player,
            dt,
          );
        }

        const policeTargets = this.policeSystem.getCombatTargets();
        this.combatSystem.updatePlayerCombat(
          this.player,
          stepInput,
          aimWorldX,
          aimWorldY,
          this.pedestrianSystem,
          this.eventsBus,
          policeTargets,
          dt,
        );
        this.combatSystem.updateProjectilesAndEffects(
          dt,
          this.worldGrid,
          this.player,
          this.pedestrianSystem,
          this.trafficSystem,
          policeTargets,
          this.eventsBus,
        );

        this.trafficLights.update(dt);
        this.dayNight.update(dt);
        const vis = this.dayNight.getState().visibilityMultiplier;
        this.pedestrianSystem.update(
          dt,
          this.worldGrid,
          this.trafficLights,
          this.player,
          chunkDiff.active,
          camCenterX,
          camCenterY,
          cam.width,
          cam.height,
        );
        this.trafficSystem.update(
          dt,
          this.worldGrid,
          this.trafficLights,
          this.pedestrianSystem.pool.active,
          chunkDiff.active,
          camCenterX,
          camCenterY,
          cam.width,
          cam.height,
          this.player.vehicleId,
        );

        const policeRes = this.policeSystem.update(
          dt,
          this.worldGrid,
          this.player,
          this.trafficSystem,
          this.combatSystem,
          CITY_META.intersections,
          vis,
          camCenterX,
          camCenterY,
          cam.width,
          cam.height,
          this.eventsBus,
        );
        this.wantedSystem.update(
          dt,
          this.player,
          policeRes.spottedByPolice,
          this.eventsBus,
        );

        if (policeRes.shouldArrestPlayer || this.player.hp <= 0) {
          this.wantedSystem.arrestOrHospitalizePlayer(
            this.player,
            CITY_META.buildings,
            this.eventsBus,
            policeRes.shouldArrestPlayer,
          );
          this.policeSystem.clearWantedAssets(this.trafficSystem);
        }

        // Consume one-shot edge triggers after the first fixed simulation step
        stepInput.attackPressed = false;
        stepInput.interactPressed = false;
        stepInput.nextWeaponPressed = false;
        stepInput.prevWeaponPressed = false;
        stepInput.reloadPressed = false;
        stepInput.useMedkitPressed = false;
        stepInput.wheelDeltaY = 0;
      });
      simSteps = tickRes.steps;
    } else {
      this.inputManager.endFrame();
    }
    const simTimeMs = performance.now() - simStart;

    // Smooth camera follow
    const lerpFactor = 1 - Math.exp(-10 * (deltaMs / 1000));
    const targetScrollX = this.player.x - cam.width * 0.5;
    const targetScrollY = this.player.y - cam.height * 0.5;
    cam.scrollX += (targetScrollX - cam.scrollX) * lerpFactor;
    cam.scrollY += (targetScrollY - cam.scrollY) * lerpFactor;

    const dayNightState = this.dayNight.getState();
    this.worldRenderer.syncTrafficLights(
      this.trafficLights,
      cam.scrollX,
      cam.scrollY,
      cam.width,
      cam.height,
    );
    this.entityRenderer.syncPlayer(this.player);
    this.entityRenderer.syncPedestrians(this.pedestrianSystem.pool.active);
    this.entityRenderer.syncPolice(
      this.policeSystem.officers.active,
      this.policeSystem.roadblocks,
      this.policeSystem.spikeStrips,
    );
    this.entityRenderer.syncVehicles(
      this.trafficSystem.pool.active,
      deltaMs / 1000,
    );
    this.entityRenderer.syncProjectilesAndEffects(
      this.combatSystem.projectiles.active,
      this.combatSystem.effects,
    );
    this.lightingRenderer.update(
      dayNightState,
      CITY_META.lamps,
      this.trafficSystem.pool.active,
      cam.scrollX,
      cam.scrollY,
      cam.width,
      cam.height,
    );

    const drawCalls =
      this.worldRenderer.getDrawCallEstimate() +
      this.entityRenderer.getDrawCallEstimate() +
      this.lightingRenderer.getDrawCallEstimate();
    this.profiler.recordFrame(deltaMs, simTimeMs);
    this.profiler.setCounts({
      drawCalls,
      activeChunks: this.worldRenderer.getActiveSlotCount(),
      pedestrians: this.pedestrianSystem.pool.activeCount,
      vehicles: this.trafficSystem.pool.activeCount,
      police: this.policeSystem.officers.activeCount,
      projectiles: this.combatSystem.projectiles.activeCount,
      lights: this.lightingRenderer.getActiveLightCount(),
    });

    this.debugOverlay?.update(
      this.profiler,
      this.player,
      this.worldGrid,
      dayNightState,
    );
    this.updateMinimalHud(
      dayNightState.day,
      dayNightState.formattedTime,
      dayNightState.phase,
    );
    if (simSteps > 0) {
      this.inputManager.endFrame();
    }
  }

  private updateMinimalHud(day: number, timeStr: string, phase: string): void {
    if (!this.hudStrip) return;
    const district = this.worldGrid.getDistrictAtTile(
      worldToTile(this.player.x),
      worldToTile(this.player.y),
    );
    const activeWeapon = this.player.weapons[this.player.activeWeaponIndex];
    const weaponLabel = activeWeapon
      ? getWeaponSpec(activeWeapon.id).label
      : "None";
    const ammoText =
      activeWeapon && getWeaponSpec(activeWeapon.id).kind !== "melee"
        ? ` ${activeWeapon.ammoInMag}/${activeWeapon.reserveAmmo}`
        : "";
    const veh =
      this.player.vehicleId !== null
        ? findVehicleById(this.trafficSystem.pool.active, this.player.vehicleId)
        : undefined;
    const vehText = veh
      ? ` | Car ${Math.round(pxPerSecToKmh(veh.speed))} km/h (HP ${Math.round(veh.hp)})`
      : "";
    const starsText =
      this.player.wantedStars > 0
        ? ` | ${"★".repeat(this.player.wantedStars)}${"☆".repeat(5 - this.player.wantedStars)}`
        : "";
    const pauseTag = this.paused ? " | PAUSED" : "";
    this.hudStrip.textContent = `HP ${Math.round(this.player.hp)} | Stam ${Math.round(this.player.stamina)} | $${this.player.cash}${starsText} | ${weaponLabel}${ammoText}${vehText} | ${district.toUpperCase()} | Day ${day} ${timeStr} (${phase})${pauseTag}`;
  }
}
