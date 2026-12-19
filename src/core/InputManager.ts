import { clamp } from "../utils/math.ts";

export type LogicalAction =
  | "moveUp"
  | "moveDown"
  | "moveLeft"
  | "moveRight"
  | "sprint"
  | "attack"
  | "interact"
  | "nextWeapon"
  | "prevWeapon"
  | "reload"
  | "useMedkit"
  | "pause"
  | "toggleDebug"
  | "toggleMapZoom"
  | "openMissions"
  | "cycleCamera";

export type KeyBindings = Record<LogicalAction, string[]>;

export const DEFAULT_KEY_BINDINGS: KeyBindings = {
  moveUp: ["KeyW", "ArrowUp"],
  moveDown: ["KeyS", "ArrowDown"],
  moveLeft: ["KeyA", "ArrowLeft"],
  moveRight: ["KeyD", "ArrowRight"],
  sprint: ["ShiftLeft", "ShiftRight"],
  attack: ["Space"],
  interact: ["KeyE"],
  nextWeapon: ["KeyQ"],
  prevWeapon: [],
  reload: ["KeyR"],
  useMedkit: ["KeyH"],
  pause: ["Escape"],
  toggleDebug: ["F3"],
  toggleMapZoom: ["KeyM"],
  openMissions: ["KeyJ"],
  cycleCamera: ["KeyV"],
};

export interface InputSnapshot {
  moveX: number;
  moveY: number;
  sprint: boolean;
  attackHeld: boolean;
  attackPressed: boolean;
  interactPressed: boolean;
  nextWeaponPressed: boolean;
  prevWeaponPressed: boolean;
  reloadPressed: boolean;
  useMedkitPressed: boolean;
  pausePressed: boolean;
  toggleDebugPressed: boolean;
  toggleMapZoomPressed: boolean;
  openMissionsPressed: boolean;
  cycleCameraPressed: boolean;
  wheelDeltaY: number;
  pointerScreenX: number;
  pointerScreenY: number;
  pointerActive: boolean;
  usingTouch: boolean;
}

export class InputManager {
  private bindings: KeyBindings;
  private readonly heldKeys = new Set<string>();
  private readonly justPressedKeys = new Set<string>();
  private pointerDown = false;
  private pointerJustPressed = false;
  private pointerX = 640;
  private pointerY = 360;
  private pointerActive = false;
  private wheelDeltaY = 0;

  private touchMoveX = 0;
  private touchMoveY = 0;
  private touchSprint = false;
  private touchAttackHeld = false;
  private readonly virtualJustPressed = new Set<LogicalAction>();
  private usingTouch = false;

  private boundTarget: Window | null = null;
  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onKeyUpBound: (e: KeyboardEvent) => void;
  private readonly onMouseMoveBound: (e: MouseEvent) => void;
  private readonly onMouseDownBound: (e: MouseEvent) => void;
  private readonly onMouseUpBound: (e: MouseEvent) => void;
  private readonly onWheelBound: (e: WheelEvent) => void;
  private readonly onBlurBound: () => void;

  constructor(customBindings?: Partial<KeyBindings>) {
    this.bindings = {
      ...cloneBindings(DEFAULT_KEY_BINDINGS),
      ...(customBindings ? clonePartialBindings(customBindings) : {}),
    };

    this.onKeyDownBound = (e) => this.handleKeyDown(e);
    this.onKeyUpBound = (e) => this.handleKeyUp(e);
    this.onMouseMoveBound = (e) => {
      this.pointerX = e.clientX;
      this.pointerY = e.clientY;
      this.pointerActive = true;
    };
    this.onMouseDownBound = (e) => {
      if (e.button === 0 && !isInteractiveUiTarget(e.target)) {
        this.pointerDown = true;
        this.pointerJustPressed = true;
        this.pointerX = e.clientX;
        this.pointerY = e.clientY;
        this.pointerActive = true;
        this.usingTouch = false;
      }
    };
    this.onMouseUpBound = (e) => {
      if (e.button === 0) {
        this.pointerDown = false;
      }
    };
    this.onWheelBound = (e) => {
      this.wheelDeltaY += e.deltaY;
    };
    this.onBlurBound = () => this.clearAllInputs();
  }

  attach(win: Window): void {
    if (this.boundTarget === win) return;
    this.detach();
    this.boundTarget = win;
    win.addEventListener("keydown", this.onKeyDownBound);
    win.addEventListener("keyup", this.onKeyUpBound);
    win.addEventListener("mousemove", this.onMouseMoveBound);
    win.addEventListener("mousedown", this.onMouseDownBound);
    win.addEventListener("mouseup", this.onMouseUpBound);
    win.addEventListener("wheel", this.onWheelBound, { passive: true });
    win.addEventListener("blur", this.onBlurBound);
  }

  detach(): void {
    if (!this.boundTarget) return;
    const win = this.boundTarget;
    win.removeEventListener("keydown", this.onKeyDownBound);
    win.removeEventListener("keyup", this.onKeyUpBound);
    win.removeEventListener("mousemove", this.onMouseMoveBound);
    win.removeEventListener("mousedown", this.onMouseDownBound);
    win.removeEventListener("mouseup", this.onMouseUpBound);
    win.removeEventListener("wheel", this.onWheelBound);
    win.removeEventListener("blur", this.onBlurBound);
    this.boundTarget = null;
  }

  setBindings(bindings: KeyBindings): void {
    this.bindings = cloneBindings(bindings);
  }

  getBindings(): KeyBindings {
    return cloneBindings(this.bindings);
  }

  rebindAction(action: LogicalAction, code: string): void {
    this.bindings[action] = [code];
  }

  /** Programmatic injection for tests or touch UI buttons. */
  setKeyState(code: string, pressed: boolean): void {
    if (pressed) {
      if (!this.heldKeys.has(code)) {
        this.justPressedKeys.add(code);
      }
      this.heldKeys.add(code);
      this.usingTouch = false;
    } else {
      this.heldKeys.delete(code);
    }
  }

  setTouchStick(x: number, y: number, sprint = false): void {
    this.touchMoveX = clamp(x, -1, 1);
    this.touchMoveY = clamp(y, -1, 1);
    this.touchSprint = sprint;
    this.usingTouch = true;
  }

  setTouchAttack(held: boolean): void {
    if (held && !this.touchAttackHeld) {
      this.virtualJustPressed.add("attack");
    }
    this.touchAttackHeld = held;
    this.usingTouch = true;
  }

  triggerVirtualAction(action: LogicalAction): void {
    this.virtualJustPressed.add(action);
    this.usingTouch = true;
  }

  isTouchMode(): boolean {
    return this.usingTouch;
  }

  sample(): InputSnapshot {
    let moveX = 0;
    let moveY = 0;
    if (this.isActionHeld("moveLeft")) moveX -= 1;
    if (this.isActionHeld("moveRight")) moveX += 1;
    if (this.isActionHeld("moveUp")) moveY -= 1;
    if (this.isActionHeld("moveDown")) moveY += 1;

    if (
      moveX === 0 &&
      moveY === 0 &&
      (this.touchMoveX !== 0 || this.touchMoveY !== 0)
    ) {
      moveX = this.touchMoveX;
      moveY = this.touchMoveY;
    }

    const len = Math.hypot(moveX, moveY);
    if (len > 1) {
      moveX /= len;
      moveY /= len;
    }

    return {
      moveX,
      moveY,
      sprint: this.isActionHeld("sprint") || this.touchSprint,
      attackHeld:
        this.isActionHeld("attack") || this.pointerDown || this.touchAttackHeld,
      attackPressed:
        this.wasActionJustPressed("attack") ||
        this.pointerJustPressed ||
        this.virtualJustPressed.has("attack"),
      interactPressed: this.wasActionJustPressed("interact"),
      nextWeaponPressed: this.wasActionJustPressed("nextWeapon"),
      prevWeaponPressed: this.wasActionJustPressed("prevWeapon"),
      reloadPressed: this.wasActionJustPressed("reload"),
      useMedkitPressed: this.wasActionJustPressed("useMedkit"),
      pausePressed: this.wasActionJustPressed("pause"),
      toggleDebugPressed: this.wasActionJustPressed("toggleDebug"),
      toggleMapZoomPressed: this.wasActionJustPressed("toggleMapZoom"),
      openMissionsPressed: this.wasActionJustPressed("openMissions"),
      cycleCameraPressed: this.wasActionJustPressed("cycleCamera"),
      wheelDeltaY: this.wheelDeltaY,
      pointerScreenX: this.pointerX,
      pointerScreenY: this.pointerY,
      pointerActive: this.pointerActive,
      usingTouch: this.usingTouch,
    };
  }

  consumeUiActions(): void {
    for (const action of [
      "pause",
      "toggleDebug",
      "toggleMapZoom",
      "openMissions",
      "cycleCamera",
    ] as const) {
      this.virtualJustPressed.delete(action);
      for (const code of this.bindings[action]) {
        this.justPressedKeys.delete(code);
      }
    }
  }

  endFrame(): void {
    this.justPressedKeys.clear();
    this.virtualJustPressed.clear();
    this.pointerJustPressed = false;
    this.wheelDeltaY = 0;
  }

  clearAllInputs(): void {
    this.heldKeys.clear();
    this.justPressedKeys.clear();
    this.virtualJustPressed.clear();
    this.pointerDown = false;
    this.pointerJustPressed = false;
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.touchSprint = false;
    this.touchAttackHeld = false;
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (isTextInput(e.target)) return;
    if (e.code === "F3" || e.code === "Space" || e.code.startsWith("Arrow")) {
      e.preventDefault();
    }
    this.usingTouch = false;
    if (!this.heldKeys.has(e.code)) {
      this.justPressedKeys.add(e.code);
    }
    this.heldKeys.add(e.code);
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.heldKeys.delete(e.code);
  }

  private isActionHeld(action: LogicalAction): boolean {
    const codes = this.bindings[action];
    for (const code of codes) {
      if (this.heldKeys.has(code)) return true;
    }
    return false;
  }

  private wasActionJustPressed(action: LogicalAction): boolean {
    if (this.virtualJustPressed.has(action)) return true;
    const codes = this.bindings[action];
    for (const code of codes) {
      if (this.justPressedKeys.has(code)) return true;
    }
    return false;
  }
}

function cloneBindings(src: KeyBindings): KeyBindings {
  const out = {} as KeyBindings;
  for (const key of Object.keys(src) as LogicalAction[]) {
    out[key] = [...src[key]];
  }
  return out;
}

function clonePartialBindings(src: Partial<KeyBindings>): Partial<KeyBindings> {
  const out: Partial<KeyBindings> = {};
  for (const key of Object.keys(src) as LogicalAction[]) {
    const list = src[key];
    if (list) out[key] = [...list];
  }
  return out;
}

function isTextInput(target: EventTarget | null): boolean {
  if (
    !target ||
    typeof HTMLElement === "undefined" ||
    !(target instanceof HTMLElement)
  ) {
    return false;
  }
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || target.isContentEditable;
}

function isInteractiveUiTarget(target: EventTarget | null): boolean {
  if (
    !target ||
    typeof HTMLElement === "undefined" ||
    !(target instanceof HTMLElement)
  ) {
    return false;
  }
  return Boolean(
    target.closest(
      "#ui-root button, #ui-root input, #ui-root select, #ui-root .ui-interactive",
    ),
  );
}
