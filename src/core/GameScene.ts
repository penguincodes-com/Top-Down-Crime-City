import * as THREE from "three";
import balanceData from "../../data/balance.json";
import { EventBus } from "./EventBus.ts";
import { FixedLoop } from "./FixedLoop.ts";
import { InputManager } from "./InputManager.ts";
import { Profiler } from "./Profiler.ts";
import { createInitialPlayerState } from "../entities/PlayerState.ts";
import type { PlayerState } from "../entities/types.ts";
import { MissionRunner } from "../missions/MissionRunner.ts";
import { EntityRenderer3D } from "../render/EntityRenderer3D.ts";
import { LightingWeatherRenderer3D } from "../render/LightingWeatherRenderer3D.ts";
import {
  createCityTextures3D,
  type CityTextures3D,
} from "../render/ProceduralTextures3D.ts";
import { WebAudioAdapter } from "../render/WebAudioAdapter.ts";
import { WorldRenderer3D } from "../render/WorldRenderer3D.ts";
import { SaveManager } from "../save/SaveManager.ts";
import type { GameSettings } from "../save/SaveSchema.ts";
import { AudioSystem } from "../systems/AudioSystem.ts";
import { CombatSystem } from "../systems/CombatSystem.ts";
import { DayNightSystem } from "../systems/DayNightSystem.ts";
import { EconomySystem } from "../systems/EconomySystem.ts";
import { updatePlayerOnFoot } from "../systems/MovementSystem.ts";
import { PedestrianSystem } from "../systems/PedestrianSystem.ts";
import { PickupSystem } from "../systems/PickupSystem.ts";
import { PoliceSystem } from "../systems/PoliceSystem.ts";
import { TrafficLightSystem } from "../systems/TrafficLightSystem.ts";
import { TrafficSystem } from "../systems/TrafficSystem.ts";
import {
  findVehicleById,
  GarageStorage,
  tryEnterOrExitVehicle,
  updatePlayerVehicle,
} from "../systems/VehicleSystem.ts";
import { WantedSystem } from "../systems/WantedSystem.ts";
import { DebugOverlay } from "../ui/DebugOverlay.ts";
import { GameHud } from "../ui/GameHud.ts";
import { MenuController } from "../ui/MenuController.ts";
import { Minimap } from "../ui/Minimap.ts";
import { ShopContactPanel } from "../ui/ShopContactPanel.ts";
import { TouchControls } from "../ui/TouchControls.ts";
import { clamp, distance, TILE_SIZE, worldToTile } from "../utils/math.ts";
import { ChunkStreamer } from "../world/ChunkStreamer.ts";
import { generateBroadCity } from "../world/CityGenerator.ts";
import type { BuildingInfo, CityMetadata } from "../world/CityMeta.ts";
import { WeatherSystem, type WeatherType } from "../world/WeatherSystem.ts";
import type { WorldGrid } from "../world/WorldGrid.ts";

const PX_TO_3D = 1 / TILE_SIZE;
export type CameraViewMode = "chase" | "low" | "tactical";

declare global {
  interface Window {
    __GAME_DEBUG__?: {
      getPlayer: () => PlayerState;
      getProfiler: () => Profiler;
      getInput: () => InputManager;
      toggleDebug: () => boolean;
      setTimeHours: (hours: number) => void;
      setWeather: (weather: WeatherType) => void;
      getWeather: () => WeatherSystem;
      getTraffic: () => TrafficSystem;
      getCombat: () => CombatSystem;
      getPolice: () => PoliceSystem;
      getWanted: () => WantedSystem;
      getEconomy: () => EconomySystem;
      getMissions: () => MissionRunner;
      getGarage: () => GarageStorage;
      getPickups: () => PickupSystem;
      getSaveManager: () => SaveManager;
      getMenu: () => MenuController | null;
      saveNow: () => boolean;
      cycleCamera: () => CameraViewMode;
    };
  }
}

export class GameScene3D {
  readonly eventsBus = new EventBus();
  readonly inputManager = new InputManager();
  readonly fixedLoop = new FixedLoop(60);
  readonly profiler = new Profiler();

  private readonly container: HTMLElement;
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private textures!: CityTextures3D;

  private worldRenderer!: WorldRenderer3D;
  private entityRenderer!: EntityRenderer3D;
  private lightingWeatherRenderer!: LightingWeatherRenderer3D;

  private worldGrid!: WorldGrid;
  private cityMeta!: CityMetadata;
  private chunkStreamer!: ChunkStreamer;
  private trafficLights!: TrafficLightSystem;
  private dayNight!: DayNightSystem;
  private weatherSystem!: WeatherSystem;
  private pedestrianSystem!: PedestrianSystem;
  private trafficSystem!: TrafficSystem;
  private combatSystem!: CombatSystem;
  private policeSystem!: PoliceSystem;
  private wantedSystem!: WantedSystem;
  private economySystem!: EconomySystem;
  private pickupSystem!: PickupSystem;
  private missionRunner!: MissionRunner;
  private garageStorage!: GarageStorage;
  private saveManager!: SaveManager;
  private audioSystem!: AudioSystem;
  private settings!: GameSettings;
  private player!: PlayerState;

  private debugOverlay: DebugOverlay | null = null;
  private modalPanel: ShopContactPanel | null = null;
  private gameHud: GameHud | null = null;
  private minimap: Minimap | null = null;
  private menuController: MenuController | null = null;
  private touchControls: TouchControls | null = null;
  private contextPromptEl: HTMLDivElement | null = null;
  private waypointArrowEl: HTMLDivElement | null = null;
  private toastStackEl: HTMLDivElement | null = null;

  private paused = false;
  private elapsedRealSec = 0;
  private autosaveTimerSec = 0;
  private spawnPos = { x: 0, y: 0 };
  private cameraMode: CameraViewMode = "chase";
  private shakeTimerSec = 0;
  private shakeIntensity = 0;

  private rafId = 0;
  private lastFrameMs = 0;
  private disposed = false;

  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly groundPlane = new THREE.Plane(
    new THREE.Vector3(0, 1, 0),
    -0.7,
  );
  private readonly hitPoint = new THREE.Vector3();
  private readonly projVec = new THREE.Vector3();
  private readonly camPosTarget = new THREE.Vector3();
  private readonly camLookTarget = new THREE.Vector3();

  private readonly onResizeBound = () => this.handleResize();

  constructor(container: HTMLElement) {
    this.container = container;
  }

  start(): void {
    const width = Math.max(
      320,
      this.container.clientWidth || window.innerWidth,
    );
    const height = Math.max(
      240,
      this.container.clientHeight || window.innerHeight,
    );

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(width, height);
    const isCoarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    this.renderer.shadowMap.enabled = !isCoarse;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      width < height ? 62 : 50,
      width / height,
      0.5,
      130,
    );

    // Generate expansive 512x512 (1,024-chunk) 4-district city
    const generated = generateBroadCity(512);
    this.worldGrid = generated.grid;
    this.cityMeta = generated.meta;

    this.textures = createCityTextures3D();
    this.worldRenderer = new WorldRenderer3D(
      this.scene,
      this.worldGrid,
      this.textures,
      48,
    );
    this.entityRenderer = new EntityRenderer3D(this.scene);
    this.lightingWeatherRenderer = new LightingWeatherRenderer3D(
      this.scene,
      this.textures,
      balanceData.world.maxNightLights,
      !isCoarse,
    );

    this.chunkStreamer = new ChunkStreamer(
      this.worldGrid.widthTiles,
      this.worldGrid.heightTiles,
      this.cityMeta.chunkTiles,
      1,
    );

    this.trafficLights = new TrafficLightSystem(this.cityMeta.intersections, {
      greenSec: balanceData.world.trafficGreenSec,
      yellowSec: balanceData.world.trafficYellowSec,
      redSec: balanceData.world.trafficRedSec,
    });
    this.dayNight = new DayNightSystem(
      balanceData.world.dayLengthRealMinutes,
      balanceData.world.nightVisibilityMultiplier,
    );
    this.weatherSystem = new WeatherSystem(
      balanceData.world.rainVehicleSpeedMultiplier,
    );
    this.pedestrianSystem = new PedestrianSystem();
    this.trafficSystem = new TrafficSystem();
    this.trafficSystem.spawnParkedVehicles(
      this.cityMeta.parkedSpots,
      this.worldGrid,
    );
    this.combatSystem = new CombatSystem();
    this.policeSystem = new PoliceSystem();
    this.wantedSystem = new WantedSystem(balanceData.wanted);
    this.economySystem = new EconomySystem();
    this.pickupSystem = new PickupSystem();
    this.missionRunner = new MissionRunner();
    this.garageStorage = new GarageStorage();
    this.saveManager = new SaveManager();
    this.settings = this.saveManager.loadSettings();

    this.audioSystem = new AudioSystem(new WebAudioAdapter());
    this.applySettings(this.settings);
    this.audioSystem.attachBus(this.eventsBus);

    const unlockAudio = () => this.audioSystem.unlock();
    window.addEventListener("pointerdown", unlockAudio, { once: true });
    window.addEventListener("keydown", unlockAudio, { once: true });

    this.eventsBus.on("weapon:fired", ({ isPlayer, weaponId }) => {
      if (isPlayer && this.settings.screenShake) {
        this.shakeTimerSec = 0.12;
        this.shakeIntensity = weaponId === "shotgun" ? 0.35 : 0.16;
      }
    });
    this.eventsBus.on("mission:completed", () => this.saveGameState("mission"));
    this.eventsBus.on("save:requested", ({ reason }) =>
      this.saveGameState(reason),
    );
    this.eventsBus.on("crime:committed", (evt) => {
      if (!evt.perpetratorIsPlayer) return;
      const vis = this.dayNight.getState().visibilityMultiplier;
      const escalated = this.wantedSystem.reportCrime(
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
      if (evt.type === "kill_civilian" || evt.type === "car_theft") {
        this.pickupSystem.spawn("cash", evt.x + 8, evt.y + 8, 35);
      }
      if (escalated) {
        this.economySystem.addReputation(
          this.player,
          balanceData.economy.crimeRepGain,
          this.eventsBus,
        );
      }
    });
    this.eventsBus.on("wanted:changed", ({ stars, previousStars, reason }) => {
      if (stars === 0 && previousStars > 0 && reason === "evaded") {
        this.economySystem.addReputation(this.player, 2, this.eventsBus);
        this.eventsBus.emit("ui:toast", {
          text: "Escaped Police! +2 Reputation",
          tone: "success",
        });
      }
    });
    this.eventsBus.on("ui:toast", ({ text }) => this.pushToast(text));

    const spawnX = this.cityMeta.spawnTile.tx * TILE_SIZE + 16;
    const spawnY = this.cityMeta.spawnTile.ty * TILE_SIZE + 16;
    this.spawnPos = { x: spawnX, y: spawnY };
    this.player = createInitialPlayerState(spawnX, spawnY);

    this.pickupSystem.spawn("cash", spawnX + 80, spawnY + 40, 50);
    this.pickupSystem.spawn("ammo", spawnX - 96, spawnY + 32, 24);
    this.pickupSystem.spawn("medkit", spawnX + 64, spawnY - 48, 1);

    // Position initial 3D camera & stream chunks
    this.snapCameraToPlayer();
    const initDiff = this.chunkStreamer.update(
      this.player.x - 960,
      this.player.y - 1050,
      1920,
      1920,
    );
    this.worldRenderer.syncChunks(
      initDiff.loaded,
      initDiff.unloaded,
      initDiff.active,
    );

    this.inputManager.attach(window);
    window.addEventListener("resize", this.onResizeBound);

    const uiRoot = document.getElementById("ui-root");
    if (uiRoot) {
      this.debugOverlay = new DebugOverlay(uiRoot);
      this.modalPanel = new ShopContactPanel(uiRoot);
      this.gameHud = new GameHud(
        uiRoot,
        () => this.toggleMissionsModal(),
        () => {
          this.paused = true;
          this.menuController?.show("pause");
        },
        () => {
          const mode = this.cycleCameraMode();
          this.pushToast(`Camera: ${mode.toUpperCase()}`);
        },
      );
      this.minimap = new Minimap(uiRoot);
      this.minimap.initBaseMap(this.worldGrid);
      this.touchControls = new TouchControls(uiRoot, this.inputManager);

      this.contextPromptEl = document.createElement("div");
      this.contextPromptEl.id = "context-prompt";
      this.contextPromptEl.className = "context-prompt hidden";
      uiRoot.appendChild(this.contextPromptEl);

      this.waypointArrowEl = document.createElement("div");
      this.waypointArrowEl.id = "waypoint-arrow";
      this.waypointArrowEl.className = "waypoint-arrow hidden";
      uiRoot.appendChild(this.waypointArrowEl);

      this.toastStackEl = document.createElement("div");
      this.toastStackEl.id = "toast-stack";
      this.toastStackEl.className = "toast-stack";
      uiRoot.appendChild(this.toastStackEl);

      this.menuController = new MenuController(uiRoot, this.settings, {
        hasSave: () => this.saveManager.hasSave(),
        onNewGame: () => {
          this.audioSystem.unlock();
          this.eventsBus.emit("audio:play", { key: "ui_click" });
          this.startNewGame();
        },
        onContinueGame: () => {
          this.audioSystem.unlock();
          this.eventsBus.emit("audio:play", { key: "ui_click" });
          this.continueFromSave();
        },
        onResumeGame: () => {
          this.eventsBus.emit("audio:play", { key: "ui_click" });
          this.paused = false;
        },
        onSaveGame: () => {
          this.eventsBus.emit("audio:play", { key: "ui_click" });
          const ok = this.saveGameState("manual");
          this.pushToast(ok ? "Game Saved!" : "Save failed!");
        },
        onQuitToMenu: () => {
          this.eventsBus.emit("audio:play", { key: "ui_click" });
          this.paused = false;
          this.modalPanel?.close();
        },
        onSettingsChanged: (nextSettings) => {
          this.settings = nextSettings;
          this.applySettings(nextSettings);
          this.saveManager.saveSettings(nextSettings);
        },
      });
    }

    window.__GAME_DEBUG__ = {
      getPlayer: () => this.player,
      getProfiler: () => this.profiler,
      getInput: () => this.inputManager,
      toggleDebug: () => this.profiler.toggle(),
      setTimeHours: (h: number) => this.dayNight.setTime(h),
      setWeather: (w: WeatherType) => this.weatherSystem.setWeather(w),
      getWeather: () => this.weatherSystem,
      getTraffic: () => this.trafficSystem,
      getCombat: () => this.combatSystem,
      getPolice: () => this.policeSystem,
      getWanted: () => this.wantedSystem,
      getEconomy: () => this.economySystem,
      getMissions: () => this.missionRunner,
      getGarage: () => this.garageStorage,
      getPickups: () => this.pickupSystem,
      getSaveManager: () => this.saveManager,
      getMenu: () => this.menuController,
      saveNow: () => this.saveGameState("manual"),
      cycleCamera: () => this.cycleCameraMode(),
    };

    this.lastFrameMs = performance.now();
    this.rafId = requestAnimationFrame((t) => this.loop(t));
  }

  private loop(nowMs: number): void {
    if (this.disposed) return;
    const deltaMs = Math.min(100, Math.max(1, nowMs - this.lastFrameMs));
    this.lastFrameMs = nowMs;
    this.updateFrame(deltaMs);
    this.renderer.render(this.scene, this.camera);
    this.rafId = requestAnimationFrame((t) => this.loop(t));
  }

  private updateFrame(deltaMs: number): void {
    this.elapsedRealSec += deltaMs / 1000;
    const snapInput = this.inputManager.sample();

    if (snapInput.toggleDebugPressed) {
      const enabled = this.profiler.toggle();
      this.eventsBus.emit("game:debugToggled", { enabled });
    }
    if (snapInput.toggleMapZoomPressed) {
      this.minimap?.cycleZoom();
    }
    if (snapInput.cycleCameraPressed) {
      const mode = this.cycleCameraMode();
      this.pushToast(`Camera: ${mode.toUpperCase()}`);
    }
    const menuBlocking = Boolean(this.menuController?.isBlockingGameplay());
    if (snapInput.openMissionsPressed && !menuBlocking) {
      this.toggleMissionsModal();
    }
    if (snapInput.pausePressed && this.menuController?.getScreen() !== "main") {
      if (this.modalPanel?.getIsOpen()) {
        this.modalPanel.close();
      } else if (this.menuController?.getScreen() === "pause") {
        this.menuController.show("none");
        this.paused = false;
        this.eventsBus.emit("game:pauseToggled", { paused: false });
      } else if (this.menuController?.getScreen() === "none") {
        this.paused = true;
        this.menuController.show("pause");
        this.eventsBus.emit("game:pauseToggled", { paused: true });
      }
    }
    this.inputManager.consumeUiActions();

    const modalOpen = Boolean(this.modalPanel?.getIsOpen());
    const simPaused = this.paused || modalOpen || menuBlocking;

    // Stream chunks across a broad ~90x90 tile window biased toward the forward 3D view
    const chunkDiff = this.chunkStreamer.update(
      this.player.x - 960,
      this.player.y - 1050,
      1920,
      1920,
    );
    if (chunkDiff.loaded.length > 0 || chunkDiff.unloaded.length > 0) {
      this.worldRenderer.syncChunks(
        chunkDiff.loaded,
        chunkDiff.unloaded,
        chunkDiff.active,
      );
    }

    const simStart = performance.now();
    let simSteps = 0;
    const nearbyFacility = this.findNearbyFacility();

    if (!simPaused) {
      let aimWorldX: number | null = null;
      let aimWorldY: number | null = null;
      if (snapInput.pointerActive) {
        const rect = this.renderer.domElement.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          this.ndc.set(
            ((snapInput.pointerScreenX - rect.left) / rect.width) * 2 - 1,
            -((snapInput.pointerScreenY - rect.top) / rect.height) * 2 + 1,
          );
          this.raycaster.setFromCamera(this.ndc, this.camera);
          if (
            this.raycaster.ray.intersectPlane(this.groundPlane, this.hitPoint)
          ) {
            aimWorldX = this.hitPoint.x * TILE_SIZE;
            aimWorldY = this.hitPoint.z * TILE_SIZE;
          }
        }
      }

      const stepInput = { ...snapInput };
      const tickRes = this.fixedLoop.tick(deltaMs / 1000, (dt) => {
        if (stepInput.interactPressed) {
          const handledFacility = this.handleFacilityInteract(nearbyFacility);
          if (!handledFacility) {
            tryEnterOrExitVehicle(
              this.player,
              this.trafficSystem,
              this.pedestrianSystem,
              this.worldGrid,
              this.eventsBus,
              balanceData.vehicles,
            );
          }
        }

        const weatherState = this.weatherSystem.getState();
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
            weatherState.vehicleSpeedMultiplier,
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

        const extraTargets = [
          ...this.policeSystem.getCombatTargets(),
          ...this.missionRunner.getCombatTargets(),
        ];
        this.combatSystem.updatePlayerCombat(
          this.player,
          stepInput,
          aimWorldX,
          aimWorldY,
          this.pedestrianSystem,
          this.eventsBus,
          extraTargets,
          dt,
        );
        this.combatSystem.updateProjectilesAndEffects(
          dt,
          this.worldGrid,
          this.player,
          this.pedestrianSystem,
          this.trafficSystem,
          extraTargets,
          this.eventsBus,
        );

        this.pickupSystem.update(
          dt,
          this.player,
          this.economySystem,
          this.combatSystem,
          this.eventsBus,
        );
        this.missionRunner.update(
          dt,
          this.player,
          stepInput,
          this.worldGrid,
          this.combatSystem,
          this.economySystem,
          this.eventsBus,
        );
        this.economySystem.updateSideJob(dt, this.player, this.eventsBus);

        this.trafficLights.update(dt);
        this.dayNight.update(dt);
        this.weatherSystem.update(dt);
        const vis = this.dayNight.getState().visibilityMultiplier;

        this.pedestrianSystem.update(
          dt,
          this.worldGrid,
          this.trafficLights,
          this.player,
          chunkDiff.active,
          this.player.x,
          this.player.y,
          1600,
          1200,
        );
        this.trafficSystem.update(
          dt,
          this.worldGrid,
          this.trafficLights,
          this.pedestrianSystem.pool.active,
          chunkDiff.active,
          this.player.x,
          this.player.y,
          1800,
          1400,
          this.player.vehicleId,
        );

        const policeRes = this.policeSystem.update(
          dt,
          this.worldGrid,
          this.player,
          this.trafficSystem,
          this.combatSystem,
          this.cityMeta.intersections,
          vis,
          this.player.x,
          this.player.y,
          1600,
          1200,
          this.eventsBus,
        );
        this.wantedSystem.update(
          dt,
          this.player,
          policeRes.spottedByPolice,
          this.eventsBus,
        );

        if (policeRes.shouldArrestPlayer || this.player.hp <= 0) {
          this.missionRunner.notifyArrestedOrDied(
            policeRes.shouldArrestPlayer,
            this.eventsBus,
          );
          this.wantedSystem.arrestOrHospitalizePlayer(
            this.player,
            this.cityMeta.buildings,
            this.eventsBus,
            policeRes.shouldArrestPlayer,
          );
          this.policeSystem.clearWantedAssets(this.trafficSystem);
        }

        this.audioSystem.update(
          dt,
          this.player,
          this.worldGrid,
          this.trafficSystem.pool.active,
          !simPaused,
        );

        this.autosaveTimerSec += dt;
        if (this.autosaveTimerSec >= 300) {
          this.autosaveTimerSec = 0;
          this.saveGameState("autosave");
        }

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

    // Update 3D Camera smoothly
    this.updateCamera3D(deltaMs / 1000);

    // Sync 3D Scene
    const dayNightState = this.dayNight.getState();
    const weatherState = this.weatherSystem.getState();
    const objective = this.missionRunner.getObjectiveView();
    const sideJob = this.economySystem.getActiveSideJob();
    const markerX = objective?.targetX ?? sideJob?.targetX ?? null;
    const markerY = objective?.targetY ?? sideJob?.targetY ?? null;

    this.worldRenderer.setNightEmissive(dayNightState.nightFactor);
    this.worldRenderer.syncTrafficLights(this.trafficLights);

    this.entityRenderer.syncPlayer(
      this.player,
      this.economySystem.getOutfitTint(),
    );
    this.entityRenderer.syncHumans(
      this.pedestrianSystem.pool.active,
      this.policeSystem.officers.active,
      this.missionRunner.getActiveTarget(),
    );
    this.entityRenderer.syncVehicles(
      this.trafficSystem.pool.active,
      deltaMs / 1000,
      this.elapsedRealSec,
    );
    this.entityRenderer.syncWorldPropsAndEffects(
      this.combatSystem.projectiles.active,
      this.combatSystem.effects,
      this.pickupSystem.pool.active,
      this.policeSystem.roadblocks,
      this.policeSystem.spikeStrips,
      markerX,
      markerY,
      this.elapsedRealSec,
    );

    this.lightingWeatherRenderer.update(
      deltaMs / 1000,
      this.player.x * PX_TO_3D,
      this.player.y * PX_TO_3D,
      dayNightState,
      weatherState,
      this.worldRenderer.getActiveLampPositions(),
      this.trafficSystem.pool.active,
    );

    this.profiler.recordFrame(deltaMs, simTimeMs);
    this.profiler.setCounts({
      drawCalls: this.renderer.info.render.calls,
      activeChunks: this.worldRenderer.getActiveChunkCount(),
      pedestrians: this.pedestrianSystem.pool.activeCount,
      vehicles: this.trafficSystem.pool.activeCount,
      police: this.policeSystem.officers.activeCount,
      projectiles: this.combatSystem.projectiles.activeCount,
      lights: this.lightingWeatherRenderer.getActiveLightCount(),
    });

    this.debugOverlay?.update(
      this.profiler,
      this.player,
      this.worldGrid,
      dayNightState,
    );

    const showHud = !menuBlocking;
    this.gameHud?.setVisible(showHud);
    this.minimap?.setVisible(showHud);
    this.touchControls?.setSuppressed(!showHud || modalOpen);

    if (showHud) {
      const district = this.worldGrid.getDistrictAtTile(
        worldToTile(this.player.x),
        worldToTile(this.player.y),
      );
      const activeVeh =
        this.player.vehicleId !== null
          ? findVehicleById(
              this.trafficSystem.pool.active,
              this.player.vehicleId,
            )
          : undefined;
      this.gameHud?.update(
        this.player,
        dayNightState,
        district,
        objective,
        sideJob,
        activeVeh,
        this.settings.colorblindWanted,
      );
      this.minimap?.render(
        this.player,
        this.policeSystem.officers.active,
        this.trafficSystem.pool.active,
        this.cityMeta.buildings,
        markerX,
        markerY,
        this.elapsedRealSec,
      );
    }

    this.updatePromptsAndWaypoint(
      nearbyFacility,
      markerX,
      markerY,
      menuBlocking,
    );
    if (simSteps > 0) {
      this.inputManager.endFrame();
    }
  }

  private cycleCameraMode(): CameraViewMode {
    const order: CameraViewMode[] = ["chase", "low", "tactical"];
    this.cameraMode =
      order[(order.indexOf(this.cameraMode) + 1) % order.length]!;
    return this.cameraMode;
  }

  private snapCameraToPlayer(): void {
    const px = this.player.x * PX_TO_3D;
    const pz = this.player.y * PX_TO_3D;
    this.camera.position.set(px, 14.5, pz + 12.5);
    this.camera.lookAt(px, 0.8, pz);
  }

  private updateCamera3D(dt: number): void {
    const px = this.player.x * PX_TO_3D;
    const pz = this.player.y * PX_TO_3D;
    const speed3d = Math.hypot(this.player.vx, this.player.vy) * PX_TO_3D;
    const speedBoost = clamp(speed3d / 14, 0, 1);

    let camHeight = 14.0 + speedBoost * 4.5;
    let camBack = 12.0 + speedBoost * 3.5;
    let lookAhead = 1.6 + speedBoost * 1.4;

    if (this.cameraMode === "low") {
      camHeight = 7.2 + speedBoost * 2.5;
      camBack = 9.5 + speedBoost * 2.2;
      lookAhead = 2.6 + speedBoost * 1.5;
    } else if (this.cameraMode === "tactical") {
      camHeight = 25.0 + speedBoost * 4.0;
      camBack = 6.5;
      lookAhead = 0.5;
    }

    const fwdX = Math.cos(this.player.aimAngle);
    const fwdZ = Math.sin(this.player.aimAngle);
    this.camPosTarget.set(px, camHeight, pz + camBack);
    this.camLookTarget.set(px + fwdX * lookAhead, 0.8, pz + fwdZ * lookAhead);

    if (this.shakeTimerSec > 0) {
      this.shakeTimerSec = Math.max(0, this.shakeTimerSec - dt);
      this.camPosTarget.x += (Math.random() - 0.5) * this.shakeIntensity;
      this.camPosTarget.y += (Math.random() - 0.5) * this.shakeIntensity;
    }

    const lerpT = 1 - Math.exp(-8.5 * dt);
    this.camera.position.lerp(this.camPosTarget, lerpT);
    this.camera.lookAt(this.camLookTarget);
  }

  private handleResize(): void {
    const w = Math.max(320, this.container.clientWidth || window.innerWidth);
    const h = Math.max(240, this.container.clientHeight || window.innerHeight);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.fov = w < h ? 62 : 50;
    this.camera.updateProjectionMatrix();
  }

  private applySettings(s: GameSettings): void {
    document.documentElement.style.setProperty("--ui-scale", String(s.uiScale));
    this.inputManager.setBindings(s.keyBindings);
    this.audioSystem.setVolumes(s.masterVolume, s.musicVolume, s.sfxVolume);
  }

  private startNewGame(): void {
    this.paused = false;
    this.autosaveTimerSec = 0;
    this.player = createInitialPlayerState(this.spawnPos.x, this.spawnPos.y);
    this.garageStorage.setStored([]);
    this.missionRunner.setCompletedIds([]);
    this.missionRunner.clearLastFailure();
    this.economySystem.setOutfitTint(0xffffff);
    this.dayNight.setTime(9.0, 1);
    this.policeSystem.clearAll();
    this.pedestrianSystem.clearAll();
    this.trafficSystem.clearAll();
    this.trafficSystem.spawnParkedVehicles(
      this.cityMeta.parkedSpots,
      this.worldGrid,
    );
    this.pickupSystem.clearAll();
    this.pickupSystem.spawn(
      "cash",
      this.spawnPos.x + 80,
      this.spawnPos.y + 40,
      50,
    );
    this.pickupSystem.spawn(
      "ammo",
      this.spawnPos.x - 96,
      this.spawnPos.y + 32,
      24,
    );
    this.pickupSystem.spawn(
      "medkit",
      this.spawnPos.x + 64,
      this.spawnPos.y - 48,
      1,
    );
    this.snapCameraToPlayer();
  }

  private continueFromSave(): void {
    const res = this.saveManager.loadGame();
    if (!res.ok || !res.data) {
      this.startNewGame();
      this.pushToast(res.message);
      return;
    }
    const d = res.data;
    this.paused = false;
    this.autosaveTimerSec = 0;
    this.player = createInitialPlayerState(d.player.x, d.player.y);
    this.player.hp = d.player.hp;
    this.player.cash = d.player.cash;
    this.player.reputation = d.player.reputation;
    this.player.weapons = d.player.weapons.map((w) => ({ ...w }));
    this.player.activeWeaponIndex = d.player.activeWeaponIndex;
    this.player.medkits = d.player.medkits;
    this.economySystem.setOutfitTint(d.player.outfitTint);
    this.garageStorage.setStored(d.garage);
    this.missionRunner.setCompletedIds(d.completedMissions);
    this.dayNight.setTime(d.world.hours, d.world.day);
    if (d.activeMissionId) {
      this.missionRunner.startMission(
        d.activeMissionId,
        this.player,
        this.eventsBus,
        true,
      );
    }
    this.policeSystem.clearAll();
    this.snapCameraToPlayer();
    this.pushToast("Loaded saved game.");
  }

  private saveGameState(
    reason: "manual" | "autosave" | "mission" | "garage",
  ): boolean {
    const dn = this.dayNight.getState();
    const ok = this.saveManager.saveGame({
      player: {
        x: this.player.x,
        y: this.player.y,
        hp: this.player.hp,
        cash: this.player.cash,
        reputation: this.player.reputation,
        weapons: this.player.weapons.map((w) => ({ ...w })),
        activeWeaponIndex: this.player.activeWeaponIndex,
        medkits: this.player.medkits,
        outfitTint: this.economySystem.getOutfitTint(),
      },
      garage: [...this.garageStorage.getStored()],
      completedMissions: this.missionRunner.getCompletedIds(),
      activeMissionId: this.missionRunner.getActiveMission()?.id ?? null,
      unlockedDistricts: this.economySystem.getUnlockedDistricts(
        this.player.reputation,
      ),
      world: { day: dn.day, hours: dn.hours },
    });
    this.eventsBus.emit("save:completed", {
      ok,
      message: ok ? `Saved (${reason})` : "Save failed",
    });
    return ok;
  }

  private toggleMissionsModal(): void {
    if (!this.modalPanel) return;
    if (this.modalPanel.getIsOpen()) {
      this.modalPanel.close();
    } else {
      this.modalPanel.openMissions(
        this.player,
        this.missionRunner,
        this.economySystem,
        this.worldGrid,
        this.eventsBus,
      );
    }
  }

  private findNearbyFacility(): BuildingInfo | null {
    const maxDist = 2.6 * TILE_SIZE;
    let best: BuildingInfo | null = null;
    let bestDist = Infinity;
    for (const b of this.cityMeta.buildings) {
      if (
        b.role !== "shop_weapons" &&
        b.role !== "shop_clothing" &&
        b.role !== "shop_repair" &&
        b.role !== "garage" &&
        b.role !== "chop_shop"
      ) {
        continue;
      }
      const dx = b.doorTile.tx * TILE_SIZE + 16;
      const dy = (b.doorTile.ty + 1) * TILE_SIZE + 16;
      const d = distance(this.player.x, this.player.y, dx, dy);
      if (d <= maxDist && d < bestDist) {
        bestDist = d;
        best = b;
      }
    }
    return best;
  }

  private handleFacilityInteract(facility: BuildingInfo | null): boolean {
    if (!facility) return false;
    const inCar = this.player.vehicleId !== null;
    if (
      inCar &&
      facility.role !== "shop_repair" &&
      facility.role !== "garage" &&
      facility.role !== "chop_shop"
    ) {
      return false;
    }

    if (facility.role === "chop_shop") {
      if (!inCar) return false;
      const res = this.economySystem.sellVehicleAtChopShop(
        this.player,
        this.trafficSystem,
        this.eventsBus,
      );
      this.eventsBus.emit("ui:toast", {
        text: res.message,
        tone: res.ok ? "success" : "warn",
      });
      return true;
    }

    if (facility.role === "garage") {
      this.saveGameState("garage");
      this.modalPanel?.openGarage(
        facility.doorTile.tx * TILE_SIZE + 16,
        (facility.doorTile.ty + 1) * TILE_SIZE + 16,
        this.player,
        this.garageStorage,
        this.trafficSystem,
        this.eventsBus,
      );
      return true;
    }

    this.modalPanel?.openShop(
      facility.role,
      this.player,
      this.combatSystem,
      this.economySystem,
      this.trafficSystem,
      this.eventsBus,
    );
    return true;
  }

  private updatePromptsAndWaypoint(
    facility: BuildingInfo | null,
    markerX: number | null,
    markerY: number | null,
    hidePrompts: boolean,
  ): void {
    if (this.contextPromptEl) {
      if (facility && !hidePrompts) {
        const label =
          facility.role === "chop_shop"
            ? this.player.vehicleId !== null
              ? "[E] Sell Vehicle at Chop Shop"
              : "Bring a stolen vehicle here to sell"
            : facility.role === "garage"
              ? `[E] Open ${facility.label} (${this.garageStorage.getStored().length}/3)`
              : `[E] Enter ${facility.label}`;
        this.contextPromptEl.textContent = label;
        this.contextPromptEl.classList.remove("hidden");
      } else {
        this.contextPromptEl.classList.add("hidden");
      }
    }

    if (this.waypointArrowEl) {
      if (!hidePrompts && markerX !== null && markerY !== null) {
        const vw = this.renderer.domElement.clientWidth || window.innerWidth;
        const vh = this.renderer.domElement.clientHeight || window.innerHeight;
        this.projVec.set(markerX * PX_TO_3D, 1.0, markerY * PX_TO_3D);
        this.projVec.project(this.camera);

        const behind = this.projVec.z > 1;
        let sx = (this.projVec.x * 0.5 + 0.5) * vw;
        let sy = (-this.projVec.y * 0.5 + 0.5) * vh;
        if (behind) {
          sx = vw - sx;
          sy = vh - sy;
        }
        const offScreen =
          behind || sx < 24 || sx > vw - 24 || sy < 24 || sy > vh - 24;
        if (offScreen) {
          const cx = vw * 0.5;
          const cy = vh * 0.5;
          const ang = Math.atan2(sy - cy, sx - cx);
          const margin = 36;
          const ex = clamp(
            cx + Math.cos(ang) * (cx - margin),
            margin,
            vw - margin,
          );
          const ey = clamp(
            cy + Math.sin(ang) * (cy - margin),
            margin,
            vh - margin,
          );
          this.waypointArrowEl.style.left = `${(ex / vw) * 100}%`;
          this.waypointArrowEl.style.top = `${(ey / vh) * 100}%`;
          this.waypointArrowEl.style.transform = `translate(-50%, -50%) rotate(${(ang * 180) / Math.PI}deg)`;
          this.waypointArrowEl.textContent = "➤";
          this.waypointArrowEl.classList.remove("hidden");
        } else {
          this.waypointArrowEl.classList.add("hidden");
        }
      } else {
        this.waypointArrowEl.classList.add("hidden");
      }
    }
  }

  private pushToast(text: string): void {
    if (!this.toastStackEl) return;
    const item = document.createElement("div");
    item.className = "toast-item";
    item.textContent = text;
    this.toastStackEl.appendChild(item);
    while (this.toastStackEl.children.length > 4) {
      this.toastStackEl.firstElementChild?.remove();
    }
    setTimeout(() => item.remove(), 3200);
  }

  destroy(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener("resize", this.onResizeBound);
    this.audioSystem.destroy();
    this.inputManager.detach();
    this.debugOverlay?.destroy();
    this.modalPanel?.destroy();
    this.gameHud?.destroy();
    this.minimap?.destroy();
    this.touchControls?.destroy();
    this.menuController?.destroy();
    this.contextPromptEl?.remove();
    this.waypointArrowEl?.remove();
    this.toastStackEl?.remove();
    this.lightingWeatherRenderer.destroy();
    this.entityRenderer.destroy();
    this.worldRenderer.destroy();
    this.textures.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
