import Phaser from "phaser";
import balanceData from "../../data/balance.json";
import { EventBus } from "../core/EventBus.ts";
import { FixedLoop } from "../core/FixedLoop.ts";
import { InputManager } from "../core/InputManager.ts";
import { Profiler } from "../core/Profiler.ts";
import { createInitialPlayerState } from "../entities/PlayerState.ts";
import type { PlayerState } from "../entities/types.ts";
import { EntityRenderer } from "../render/EntityRenderer.ts";
import { WorldRenderer } from "../render/WorldRenderer.ts";
import { updatePlayerOnFoot } from "../systems/MovementSystem.ts";
import { DebugOverlay } from "../ui/DebugOverlay.ts";
import {
  createWorldGridFromTiled,
  type WorldGrid,
} from "../world/WorldGrid.ts";
import { TILE_SIZE } from "../utils/math.ts";

declare global {
  interface Window {
    __GAME_DEBUG__?: {
      getPlayer: () => PlayerState;
      getProfiler: () => Profiler;
      getInput: () => InputManager;
      toggleDebug: () => boolean;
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
  private worldGrid!: WorldGrid;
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
    this.load.tilemapTiledJSON("test_map", "./maps/test_map.json");
  }

  create(): void {
    this.worldRenderer = new WorldRenderer();
    this.entityRenderer = new EntityRenderer(this);

    const rawMap = this.worldRenderer.buildFromTiledMap(
      this,
      "test_map",
      "city_tileset",
    );
    this.worldGrid = createWorldGridFromTiled(rawMap);

    const spawnObj = this.worldGrid.spawns.find(
      (s) => s.name === "player_spawn",
    );
    const spawnX = spawnObj ? spawnObj.x : 22 * TILE_SIZE + 16;
    const spawnY = spawnObj ? spawnObj.y : 26 * TILE_SIZE + 16;
    this.player = createInitialPlayerState(spawnX, spawnY);

    this.entityRenderer.initPlayer(this.player);

    const cam = this.cameras.main;
    cam.setBounds(0, 0, this.worldGrid.widthPx, this.worldGrid.heightPx);
    cam.centerOn(this.player.x, this.player.y);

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
    };

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.inputManager.detach();
      this.debugOverlay?.destroy();
      this.hudStrip?.remove();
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

    const simStart = performance.now();
    if (!this.paused) {
      this.fixedLoop.tick(deltaMs / 1000, (dt) => {
        updatePlayerOnFoot(
          this.player,
          snapInput,
          this.worldGrid,
          balanceData.player,
          dt,
        );
      });
    }
    const simTimeMs = performance.now() - simStart;

    // Smooth camera follow
    const cam = this.cameras.main;
    const lerpFactor = 1 - Math.exp(-10 * (deltaMs / 1000));
    const targetScrollX = this.player.x - cam.width * 0.5;
    const targetScrollY = this.player.y - cam.height * 0.5;
    cam.scrollX += (targetScrollX - cam.scrollX) * lerpFactor;
    cam.scrollY += (targetScrollY - cam.scrollY) * lerpFactor;

    this.entityRenderer.syncPlayer(this.player);

    const drawCalls =
      this.worldRenderer.getDrawCallEstimate() +
      this.entityRenderer.getDrawCallEstimate();
    this.profiler.recordFrame(deltaMs, simTimeMs);
    this.profiler.setCounts({
      drawCalls,
      activeChunks: 1,
      pedestrians: 0,
      vehicles: 0,
      police: 0,
      projectiles: 0,
      lights: 0,
    });

    this.debugOverlay?.update(this.profiler, this.player);
    this.updateMinimalHud();
    this.inputManager.endFrame();
  }

  private updateMinimalHud(): void {
    if (!this.hudStrip) return;
    const pauseTag = this.paused ? " | PAUSED" : "";
    this.hudStrip.textContent = `HP ${Math.round(this.player.hp)} | Stamina ${Math.round(this.player.stamina)} | WASD Move · Shift Sprint · F3 Debug${pauseTag}`;
  }
}
