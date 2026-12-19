import type { InputManager } from "../core/InputManager.ts";
import { clamp } from "../utils/math.ts";

export class TouchControls {
  private readonly root: HTMLDivElement;
  private readonly stickZone: HTMLDivElement;
  private readonly stickKnob: HTMLDivElement;
  private readonly input: InputManager;
  private stickTouchId: number | null = null;
  private stickCenterX = 0;
  private stickCenterY = 0;
  private lastTapMs = 0;
  private doubleTapSprint = false;
  private visible = false;
  private suppressed = false;

  private readonly onWindowTouchStart: () => void;
  private readonly onWindowKeyDown: () => void;

  constructor(parent: HTMLElement, input: InputManager) {
    this.input = input;
    this.root = document.createElement("div");
    this.root.id = "touch-controls";
    this.root.className = "touch-controls hidden";

    // Left Virtual Joystick
    this.stickZone = document.createElement("div");
    this.stickZone.id = "touch-joystick";
    this.stickZone.className = "touch-joystick ui-interactive";
    this.stickKnob = document.createElement("div");
    this.stickKnob.className = "touch-knob";
    this.stickZone.appendChild(this.stickKnob);

    // Right Action Buttons
    const rightPad = document.createElement("div");
    rightPad.className = "touch-actions ui-interactive";

    const btnInteract = document.createElement("button");
    btnInteract.id = "touch-btn-interact";
    btnInteract.className = "touch-btn touch-btn-sm";
    btnInteract.textContent = "CAR / E";

    const btnWeapon = document.createElement("button");
    btnWeapon.id = "touch-btn-weapon";
    btnWeapon.className = "touch-btn touch-btn-sm";
    btnWeapon.textContent = "WPN";

    const btnAttack = document.createElement("button");
    btnAttack.id = "touch-btn-attack";
    btnAttack.className = "touch-btn touch-btn-lg";
    btnAttack.textContent = "FIRE";

    rightPad.appendChild(btnInteract);
    rightPad.appendChild(btnWeapon);
    rightPad.appendChild(btnAttack);

    this.root.appendChild(this.stickZone);
    this.root.appendChild(rightPad);
    parent.appendChild(this.root);

    this.bindJoystickEvents();
    this.bindActionButtons(btnAttack, btnWeapon, btnInteract);

    // Show automatically on coarse-pointer / touch devices; hide on keyboard input
    const isTouchCapable =
      typeof window !== "undefined" &&
      (window.matchMedia?.("(pointer: coarse)").matches ||
        navigator.maxTouchPoints > 0);
    if (isTouchCapable) {
      this.setVisible(true);
    }

    this.onWindowTouchStart = () => {
      this.setVisible(true);
    };
    this.onWindowKeyDown = () => {
      this.setVisible(false);
    };
    window.addEventListener("touchstart", this.onWindowTouchStart, {
      passive: true,
    });
    window.addEventListener("keydown", this.onWindowKeyDown, { passive: true });
  }

  setVisible(show: boolean): void {
    this.visible = show;
    this.root.classList.toggle("hidden", !show || this.suppressed);
  }

  setSuppressed(suppressed: boolean): void {
    if (this.suppressed === suppressed) return;
    this.suppressed = suppressed;
    this.root.classList.toggle("hidden", !this.visible || this.suppressed);
  }

  isVisible(): boolean {
    return this.visible;
  }

  private bindJoystickEvents(): void {
    const maxRadius = 42;

    this.stickZone.addEventListener(
      "touchstart",
      (e) => {
        e.preventDefault();
        const touch = e.changedTouches[0];
        if (!touch) return;
        const now = performance.now();
        if (now - this.lastTapMs < 280) {
          this.doubleTapSprint = true;
        }
        this.lastTapMs = now;

        const rect = this.stickZone.getBoundingClientRect();
        this.stickTouchId = touch.identifier;
        this.stickCenterX = rect.left + rect.width * 0.5;
        this.stickCenterY = rect.top + rect.height * 0.5;
        this.updateStickFromTouch(touch.clientX, touch.clientY, maxRadius);
      },
      { passive: false },
    );

    this.stickZone.addEventListener(
      "touchmove",
      (e) => {
        if (this.stickTouchId === null) return;
        e.preventDefault();
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i]!;
          if (t.identifier === this.stickTouchId) {
            this.updateStickFromTouch(t.clientX, t.clientY, maxRadius);
            break;
          }
        }
      },
      { passive: false },
    );

    const endStick = (e: TouchEvent) => {
      if (this.stickTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i]!.identifier === this.stickTouchId) {
          this.stickTouchId = null;
          this.doubleTapSprint = false;
          this.stickKnob.style.transform = "translate(0px, 0px)";
          this.input.setTouchStick(0, 0, false);
          break;
        }
      }
    };
    this.stickZone.addEventListener("touchend", endStick);
    this.stickZone.addEventListener("touchcancel", endStick);
  }

  private updateStickFromTouch(
    clientX: number,
    clientY: number,
    maxRadius: number,
  ): void {
    const dx = clientX - this.stickCenterX;
    const dy = clientY - this.stickCenterY;
    const dist = Math.hypot(dx, dy);
    const clampedDist = Math.min(dist, maxRadius);
    const nx = dist > 0 ? (dx / dist) * (clampedDist / maxRadius) : 0;
    const ny = dist > 0 ? (dy / dist) * (clampedDist / maxRadius) : 0;
    const kx = clamp(dx, -maxRadius, maxRadius);
    const ky = clamp(dy, -maxRadius, maxRadius);
    this.stickKnob.style.transform = `translate(${kx}px, ${ky}px)`;
    this.input.setTouchStick(nx, ny, this.doubleTapSprint);
  }

  private bindActionButtons(
    btnAttack: HTMLButtonElement,
    btnWeapon: HTMLButtonElement,
    btnInteract: HTMLButtonElement,
  ): void {
    btnAttack.addEventListener(
      "touchstart",
      (e) => {
        e.preventDefault();
        this.input.setTouchAttack(true);
      },
      { passive: false },
    );
    btnAttack.addEventListener("touchend", () =>
      this.input.setTouchAttack(false),
    );
    btnAttack.addEventListener("touchcancel", () =>
      this.input.setTouchAttack(false),
    );
    btnAttack.addEventListener("click", () =>
      this.input.triggerVirtualAction("attack"),
    );

    btnWeapon.addEventListener("touchstart", (e) => {
      e.preventDefault();
      this.input.triggerVirtualAction("nextWeapon");
    });
    btnWeapon.addEventListener("click", () =>
      this.input.triggerVirtualAction("nextWeapon"),
    );

    btnInteract.addEventListener("touchstart", (e) => {
      e.preventDefault();
      this.input.triggerVirtualAction("interact");
    });
    btnInteract.addEventListener("click", () =>
      this.input.triggerVirtualAction("interact"),
    );
  }

  destroy(): void {
    window.removeEventListener("touchstart", this.onWindowTouchStart);
    window.removeEventListener("keydown", this.onWindowKeyDown);
    this.root.remove();
  }
}
