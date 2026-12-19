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
import { WeatherRenderer } from "../render/WeatherRenderer.ts";
import { WorldRenderer } from "../render/WorldRenderer.ts";
import { MissionRunner } from "../missions/MissionRunner.ts";
import { PhaserAudioAdapter } from "../render/PhaserAudioAdapter.ts";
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
import { ChunkStreamer } from "../world/ChunkStreamer.ts";
import type { BuildingInfo, CityMetadata } from "../world/CityMeta.ts";
import { WeatherSystem, type WeatherType } from "../world/WeatherSystem.ts";
import {
  createWorldGridFromTiled,
  type WorldGrid,
} from "../world/WorldGrid.ts";
import {
  CHUNK_TILES,
  clamp,
  distance,
  TILE_SIZE,
  worldToTile,
} from "../utils/math.ts";

const CITY_META = cityMetaRaw as CityMetadata;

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
  private weatherRenderer!: WeatherRenderer;
  private worldGrid!: WorldGrid;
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

    const audioKeys = [
      "footstep",
      "pistol",
      "smg",
      "shotgun",
      "melee",
      "ui_click",
      "pickup",
      "mission_complete",
      "mission_failed",
      "siren",
      "engine",
    ];
    for (const key of audioKeys) {
      this.load.audio(key, `./assets/audio/${key}.wav`);
    }
  }

  create(): void {
    this.worldRenderer = new WorldRenderer();
    this.entityRenderer = new EntityRenderer(this);
    this.lightingRenderer = new LightingRenderer(
      this,
      balanceData.world.maxNightLights,
    );
    this.weatherRenderer = new WeatherRenderer(
      this,
      balanceData.world.maxRainParticles,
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
    this.weatherSystem = new WeatherSystem(
      balanceData.world.rainVehicleSpeedMultiplier,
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
    this.economySystem = new EconomySystem();
    this.pickupSystem = new PickupSystem();
    this.missionRunner = new MissionRunner();
    this.garageStorage = new GarageStorage();
    this.saveManager = new SaveManager();
    this.settings = this.saveManager.loadSettings();
    this.applySettings(this.settings);
    this.audioSystem = new AudioSystem(new PhaserAudioAdapter(this));
    this.audioSystem.setVolumes(
      this.settings.masterVolume,
      this.settings.musicVolume,
      this.settings.sfxVolume,
    );
    const unsubAudio = this.audioSystem.attachBus(this.eventsBus);

    const unlockAudio = () => {
      this.audioSystem.unlock();
    };
    window.addEventListener("pointerdown", unlockAudio, { once: true });
    window.addEventListener("keydown", unlockAudio, { once: true });

    this.eventsBus.on("weapon:fired", ({ isPlayer, weaponId }) => {
      if (isPlayer && this.settings.screenShake) {
        const intensity = weaponId === "shotgun" ? 0.0055 : 0.0025;
        this.cameras.main.shake(90, intensity);
      }
    });

    this.eventsBus.on("mission:completed", () => {
      this.saveGameState("mission");
    });

    this.eventsBus.on("save:requested", ({ reason }) => {
      this.saveGameState(reason);
    });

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

    this.eventsBus.on("ui:toast", ({ text }) => {
      this.pushToast(text);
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
    this.spawnPos = { x: spawnX, y: spawnY };
    this.player = createInitialPlayerState(spawnX, spawnY);

    // Seed initial street pickups near Downtown Plaza
    this.pickupSystem.spawn("cash", spawnX + 80, spawnY + 40, 50);
    this.pickupSystem.spawn("ammo", spawnX - 96, spawnY + 32, 24);
    this.pickupSystem.spawn("medkit", spawnX + 64, spawnY - 48, 1);

    this.entityRenderer.initPools(
      this.pedestrianSystem.maxActive,
      this.trafficSystem.maxVehicles,
      this.combatSystem.maxProjectiles,
      96,
      this.policeSystem.maxOfficers,
    );
    this.entityRenderer.initPlayer(this.player);
    this.lightingRenderer.init();
    this.weatherRenderer.init();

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
      this.modalPanel = new ShopContactPanel(uiRoot);
      this.gameHud = new GameHud(
        uiRoot,
        () => this.toggleMissionsModal(),
        () => {
          this.paused = true;
          this.menuController?.show("pause");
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
    };

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      unsubAudio();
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
      this.weatherRenderer.destroy();
      this.lightingRenderer.destroy();
      this.entityRenderer.destroy();
      this.worldRenderer.destroy();
    });
  }

  override update(_time: number, deltaMs: number): void {
    this.elapsedRealSec += deltaMs / 1000;
    const snapInput = this.inputManager.sample();

    if (snapInput.toggleDebugPressed) {
      const enabled = this.profiler.toggle();
      this.eventsBus.emit("game:debugToggled", { enabled });
    }
    if (snapInput.toggleMapZoomPressed) {
      this.minimap?.cycleZoom();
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
    const nearbyFacility = this.findNearbyFacility();
    if (!simPaused) {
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
          this.missionRunner.notifyArrestedOrDied(
            policeRes.shouldArrestPlayer,
            this.eventsBus,
          );
          this.wantedSystem.arrestOrHospitalizePlayer(
            this.player,
            CITY_META.buildings,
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

        // 5-minute periodic autosave
        this.autosaveTimerSec += dt;
        if (this.autosaveTimerSec >= 300) {
          this.autosaveTimerSec = 0;
          this.saveGameState("autosave");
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
    const objective = this.missionRunner.getObjectiveView();
    const sideJob = this.economySystem.getActiveSideJob();
    const markerX = objective?.targetX ?? sideJob?.targetX ?? null;
    const markerY = objective?.targetY ?? sideJob?.targetY ?? null;

    this.entityRenderer.syncPlayer(
      this.player,
      this.economySystem.getOutfitTint(),
    );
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
    this.entityRenderer.syncPickupsAndMission(
      this.pickupSystem.pool.active,
      markerX,
      markerY,
      this.missionRunner.getActiveTarget(),
      this.elapsedRealSec,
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
    this.weatherRenderer.update(
      deltaMs / 1000,
      this.weatherSystem.getState(),
      cam.width,
      cam.height,
    );

    const drawCalls =
      this.worldRenderer.getDrawCallEstimate() +
      this.entityRenderer.getDrawCallEstimate() +
      this.lightingRenderer.getDrawCallEstimate() +
      (this.weatherRenderer.getActiveCount() > 0 ? 1 : 0);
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
        CITY_META.buildings,
        markerX,
        markerY,
        this.elapsedRealSec,
      );
    }
    this.updateMissionAndPrompts(nearbyFacility, markerX, markerY, cam);
    if (simSteps > 0) {
      this.inputManager.endFrame();
    }
  }

  private applySettings(s: GameSettings): void {
    document.documentElement.style.setProperty("--ui-scale", String(s.uiScale));
    this.inputManager.setBindings(s.keyBindings);
    this.audioSystem?.setVolumes(s.masterVolume, s.musicVolume, s.sfxVolume);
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
      CITY_META.parkedSpots,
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
    this.cameras.main.centerOn(this.player.x, this.player.y);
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
    this.cameras.main.centerOn(this.player.x, this.player.y);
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
    for (const b of CITY_META.buildings) {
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

  private updateMissionAndPrompts(
    facility: BuildingInfo | null,
    markerX: number | null,
    markerY: number | null,
    cam: Phaser.Cameras.Scene2D.Camera,
  ): void {
    const hidePrompts = Boolean(this.menuController?.isBlockingGameplay());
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
        const sx = markerX - cam.scrollX;
        const sy = markerY - cam.scrollY;
        const offScreen =
          sx < 24 || sx > cam.width - 24 || sy < 24 || sy > cam.height - 24;
        if (offScreen) {
          const cx = cam.width * 0.5;
          const cy = cam.height * 0.5;
          const ang = Math.atan2(sy - cy, sx - cx);
          const margin = 36;
          const ex = clamp(
            cx + Math.cos(ang) * (cx - margin),
            margin,
            cam.width - margin,
          );
          const ey = clamp(
            cy + Math.sin(ang) * (cy - margin),
            margin,
            cam.height - margin,
          );
          this.waypointArrowEl.style.left = `${(ex / cam.width) * 100}%`;
          this.waypointArrowEl.style.top = `${(ey / cam.height) * 100}%`;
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
}
