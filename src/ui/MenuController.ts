import type { LogicalAction } from "../core/InputManager.ts";
import type { GameSettings } from "../save/SaveSchema.ts";

export type MenuScreen = "none" | "main" | "pause" | "settings" | "credits";

const REBINDABLE_ACTIONS: Array<{ action: LogicalAction; label: string }> = [
  { action: "moveUp", label: "Move Up / Accelerate" },
  { action: "moveDown", label: "Move Down / Brake" },
  { action: "moveLeft", label: "Move Left / Steer Left" },
  { action: "moveRight", label: "Move Right / Steer Right" },
  { action: "sprint", label: "Sprint" },
  { action: "attack", label: "Attack / Shoot / Handbrake" },
  { action: "interact", label: "Enter/Exit Vehicle & Interact" },
  { action: "nextWeapon", label: "Next Weapon" },
  { action: "reload", label: "Reload" },
  { action: "useMedkit", label: "Use Medkit" },
  { action: "openMissions", label: "Missions & Contacts" },
  { action: "toggleMapZoom", label: "Minimap Zoom" },
  { action: "cycleCamera", label: "Cycle 3D Camera" },
];

export interface MenuCallbacks {
  hasSave: () => boolean;
  onNewGame: () => void;
  onContinueGame: () => void;
  onResumeGame: () => void;
  onSaveGame: () => void;
  onQuitToMenu: () => void;
  onSettingsChanged: (settings: GameSettings) => void;
}

export class MenuController {
  private readonly root: HTMLDivElement;
  private screen: MenuScreen = "main";
  private returnTo: "main" | "pause" = "main";
  private settings: GameSettings;
  private readonly callbacks: MenuCallbacks;
  private awaitingRebind: LogicalAction | null = null;
  private readonly onRebindKeyDown: (e: KeyboardEvent) => void;

  constructor(
    parent: HTMLElement,
    initialSettings: GameSettings,
    callbacks: MenuCallbacks,
  ) {
    this.settings = initialSettings;
    this.callbacks = callbacks;

    this.root = document.createElement("div");
    this.root.id = "menu-overlay";
    this.root.className = "menu-overlay ui-interactive";
    parent.appendChild(this.root);

    this.onRebindKeyDown = (e: KeyboardEvent) => {
      if (!this.awaitingRebind) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.code !== "Escape") {
        this.settings.keyBindings[this.awaitingRebind] = [e.code];
        this.callbacks.onSettingsChanged(this.settings);
      }
      this.awaitingRebind = null;
      this.render();
    };
    window.addEventListener("keydown", this.onRebindKeyDown, true);

    this.render();
  }

  getScreen(): MenuScreen {
    return this.screen;
  }

  isBlockingGameplay(): boolean {
    return this.screen !== "none";
  }

  show(screen: MenuScreen): void {
    this.screen = screen;
    this.awaitingRebind = null;
    this.render();
  }

  private render(): void {
    if (this.screen === "none") {
      this.root.classList.add("hidden");
      this.root.innerHTML = "";
      return;
    }

    this.root.classList.remove("hidden");

    if (this.screen === "main") {
      const canContinue = this.callbacks.hasSave();
      this.root.innerHTML = `
        <div class="menu-card">
          <h1 class="menu-title">TOP-DOWN CRIME CITY</h1>
          <p class="menu-subtitle">Explore 4 districts, pull heists, evade the heat.</p>
          <div class="menu-buttons">
            <button class="btn-primary" id="btn-new-game">New Game</button>
            <button class="btn-secondary" id="btn-continue-game" ${canContinue ? "" : "disabled"}>Continue</button>
            <button class="btn-secondary" id="btn-main-settings">Settings</button>
            <button class="btn-close" id="btn-main-credits">Credits</button>
          </div>
        </div>
      `;
      this.root
        .querySelector("#btn-new-game")
        ?.addEventListener("click", () => {
          this.screen = "none";
          this.render();
          this.callbacks.onNewGame();
        });
      this.root
        .querySelector("#btn-continue-game")
        ?.addEventListener("click", () => {
          this.screen = "none";
          this.render();
          this.callbacks.onContinueGame();
        });
      this.root
        .querySelector("#btn-main-settings")
        ?.addEventListener("click", () => {
          this.returnTo = "main";
          this.show("settings");
        });
      this.root
        .querySelector("#btn-main-credits")
        ?.addEventListener("click", () => {
          this.returnTo = "main";
          this.show("credits");
        });
      return;
    }

    if (this.screen === "pause") {
      this.root.innerHTML = `
        <div class="menu-card">
          <h2 class="menu-title">PAUSED</h2>
          <div class="menu-buttons">
            <button class="btn-primary" id="btn-resume-game">Resume</button>
            <button class="btn-secondary" id="btn-save-game">Save Game</button>
            <button class="btn-secondary" id="btn-pause-settings">Settings</button>
            <button class="btn-danger" id="btn-quit-menu">Quit to Menu</button>
          </div>
        </div>
      `;
      this.root
        .querySelector("#btn-resume-game")
        ?.addEventListener("click", () => {
          this.show("none");
          this.callbacks.onResumeGame();
        });
      this.root
        .querySelector("#btn-save-game")
        ?.addEventListener("click", () => {
          this.callbacks.onSaveGame();
        });
      this.root
        .querySelector("#btn-pause-settings")
        ?.addEventListener("click", () => {
          this.returnTo = "pause";
          this.show("settings");
        });
      this.root
        .querySelector("#btn-quit-menu")
        ?.addEventListener("click", () => {
          this.callbacks.onQuitToMenu();
          this.show("main");
        });
      return;
    }

    if (this.screen === "credits") {
      this.root.innerHTML = `
        <div class="menu-card">
          <h2>Credits &amp; Licenses</h2>
          <p class="muted" style="margin: 10px 0;">
            Built with TypeScript, Three.js WebGL 3D, and Vite.<br>
            All procedural textures, 3D geometries, and synthesized WAV sound effects are CC0 original project assets.
          </p>
          <button class="btn-primary" id="btn-credits-back">Back</button>
        </div>
      `;
      this.root
        .querySelector("#btn-credits-back")
        ?.addEventListener("click", () => this.show(this.returnTo));
      return;
    }

    // Settings screen
    const rebindRows = REBINDABLE_ACTIONS.map(({ action, label }) => {
      const code = this.settings.keyBindings[action]?.[0] ?? "Unbound";
      const waiting = this.awaitingRebind === action;
      return `
        <div class="settings-row">
          <span>${label}</span>
          <button class="btn-secondary btn-sm" data-rebind="${action}">
            ${waiting ? "Press key..." : code}
          </button>
        </div>`;
    }).join("");

    this.root.innerHTML = `
      <div class="menu-card menu-card-wide">
        <div class="panel-header">
          <h2>Settings</h2>
          <button class="btn-primary" id="btn-settings-back">Done</button>
        </div>
        <div class="settings-grid">
          <label class="settings-row">
            <span>Master Volume (<span id="lbl-master">${Math.round(this.settings.masterVolume * 100)}</span>%)</span>
            <input type="range" id="set-master" min="0" max="100" value="${Math.round(this.settings.masterVolume * 100)}" />
          </label>
          <label class="settings-row">
            <span>Music Volume (<span id="lbl-music">${Math.round(this.settings.musicVolume * 100)}</span>%)</span>
            <input type="range" id="set-music" min="0" max="100" value="${Math.round(this.settings.musicVolume * 100)}" />
          </label>
          <label class="settings-row">
            <span>SFX Volume (<span id="lbl-sfx">${Math.round(this.settings.sfxVolume * 100)}</span>%)</span>
            <input type="range" id="set-sfx" min="0" max="100" value="${Math.round(this.settings.sfxVolume * 100)}" />
          </label>
          <label class="settings-row">
            <span>Screen Shake</span>
            <input type="checkbox" id="set-shake" ${this.settings.screenShake ? "checked" : ""} />
          </label>
          <label class="settings-row">
            <span>Colorblind Wanted Indicator</span>
            <input type="checkbox" id="set-cb" ${this.settings.colorblindWanted ? "checked" : ""} />
          </label>
          <label class="settings-row">
            <span>Text / UI Scale</span>
            <select id="set-scale">
              <option value="0.9" ${this.settings.uiScale === 0.9 ? "selected" : ""}>Compact (90%)</option>
              <option value="1" ${this.settings.uiScale === 1 ? "selected" : ""}>Standard (100%)</option>
              <option value="1.15" ${this.settings.uiScale === 1.15 ? "selected" : ""}>Large (115%)</option>
              <option value="1.3" ${this.settings.uiScale === 1.3 ? "selected" : ""}>Extra Large (130%)</option>
            </select>
          </label>
        </div>
        <h3 style="margin: 12px 0 8px;">Key Bindings</h3>
        <div class="rebind-list">${rebindRows}</div>
      </div>
    `;

    this.root
      .querySelector("#btn-settings-back")
      ?.addEventListener("click", () => {
        this.awaitingRebind = null;
        this.show(this.returnTo);
      });

    this.root
      .querySelector<HTMLInputElement>("#set-master")
      ?.addEventListener("input", (e) => {
        const val = Number((e.target as HTMLInputElement).value);
        this.settings.masterVolume = val / 100;
        const lbl = this.root.querySelector("#lbl-master");
        if (lbl) lbl.textContent = String(val);
        this.callbacks.onSettingsChanged(this.settings);
      });
    this.root
      .querySelector<HTMLInputElement>("#set-music")
      ?.addEventListener("input", (e) => {
        const val = Number((e.target as HTMLInputElement).value);
        this.settings.musicVolume = val / 100;
        const lbl = this.root.querySelector("#lbl-music");
        if (lbl) lbl.textContent = String(val);
        this.callbacks.onSettingsChanged(this.settings);
      });
    this.root
      .querySelector<HTMLInputElement>("#set-sfx")
      ?.addEventListener("input", (e) => {
        const val = Number((e.target as HTMLInputElement).value);
        this.settings.sfxVolume = val / 100;
        const lbl = this.root.querySelector("#lbl-sfx");
        if (lbl) lbl.textContent = String(val);
        this.callbacks.onSettingsChanged(this.settings);
      });
    this.root
      .querySelector<HTMLInputElement>("#set-shake")
      ?.addEventListener("change", (e) => {
        this.settings.screenShake = (e.target as HTMLInputElement).checked;
        this.callbacks.onSettingsChanged(this.settings);
      });
    this.root
      .querySelector<HTMLInputElement>("#set-cb")
      ?.addEventListener("change", (e) => {
        this.settings.colorblindWanted = (e.target as HTMLInputElement).checked;
        this.callbacks.onSettingsChanged(this.settings);
      });
    this.root
      .querySelector<HTMLSelectElement>("#set-scale")
      ?.addEventListener("change", (e) => {
        this.settings.uiScale = Number((e.target as HTMLSelectElement).value);
        this.callbacks.onSettingsChanged(this.settings);
      });
    this.root
      .querySelectorAll<HTMLButtonElement>("[data-rebind]")
      .forEach((btn) => {
        btn.addEventListener("click", () => {
          this.awaitingRebind = btn.dataset.rebind as LogicalAction;
          this.render();
        });
      });
  }

  destroy(): void {
    window.removeEventListener("keydown", this.onRebindKeyDown, true);
    this.root.remove();
  }
}
