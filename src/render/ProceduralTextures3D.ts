import * as THREE from "three";

export interface CityTextures3D {
  tilesetImage: HTMLCanvasElement;
  buildingFacade: THREE.CanvasTexture;
  buildingEmissive: THREE.CanvasTexture;
  radialGlow: THREE.CanvasTexture;
  dispose: () => void;
}

function hash2d(x: number, y: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/**
 * Generates crisp procedural textures for ground tiles, lit skyscraper facades,
 * and additive light glows without external image dependencies or extra network requests.
 */
export function createCityTextures3D(): CityTextures3D {
  const tilesetImage = buildTilesetCanvas();
  const { facade, emissive } = buildBuildingFacadeTextures();
  const radialGlow = buildRadialGlowTexture();

  return {
    tilesetImage,
    buildingFacade: facade,
    buildingEmissive: emissive,
    radialGlow,
    dispose: () => {
      facade.dispose();
      emissive.dispose();
      radialGlow.dispose();
    },
  };
}

function buildTilesetCanvas(): HTMLCanvasElement {
  const cols = 16;
  const rows = 4;
  const ts = 16; // 16px per tile -> 256x256 chunk canvas = super crisp & fast blitting
  const canvas = document.createElement("canvas");
  canvas.width = cols * ts;
  canvas.height = rows * ts;
  const ctx = canvas.getContext("2d")!;

  const draw = (gid: number, fn: (ox: number, oy: number) => void) => {
    const idx = gid - 1;
    const ox = (idx % cols) * ts;
    const oy = Math.floor(idx / cols) * ts;
    fn(ox, oy);
  };

  const rect = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };

  // 1: Grass
  draw(1, (ox, oy) => {
    rect(ox, oy, ts, ts, "#3f8442");
    for (let y = 0; y < ts; y += 2) {
      for (let x = 0; x < ts; x += 2) {
        if (hash2d(x + 5, y + 9) < 0.25) rect(ox + x, oy + y, 1, 1, "#509952");
      }
    }
  });
  // 2: Sidewalk
  draw(2, (ox, oy) => {
    rect(ox, oy, ts, ts, "#9aa0a8");
    ctx.strokeStyle = "#7e848c";
    ctx.strokeRect(ox + 0.5, oy + 0.5, ts - 1, ts - 1);
  });
  // 3: Asphalt
  draw(3, (ox, oy) => rect(ox, oy, ts, ts, "#2e323b"));
  // 4: Road H
  draw(4, (ox, oy) => {
    rect(ox, oy, ts, ts, "#2e323b");
    rect(ox + 2, oy + 7, 5, 1, "#e8be3c");
    rect(ox + 9, oy + 7, 5, 1, "#e8be3c");
    rect(ox, oy, ts, 1, "#4c515c");
    rect(ox, oy + ts - 1, ts, 1, "#4c515c");
  });
  // 5: Road V
  draw(5, (ox, oy) => {
    rect(ox, oy, ts, ts, "#2e323b");
    rect(ox + 7, oy + 2, 1, 5, "#e8be3c");
    rect(ox + 7, oy + 9, 1, 5, "#e8be3c");
    rect(ox, oy, 1, ts, "#4c515c");
    rect(ox + ts - 1, oy, 1, ts, "#4c515c");
  });
  // 6: Intersection
  draw(6, (ox, oy) => rect(ox, oy, ts, ts, "#282c34"));
  // 7: Crosswalk H
  draw(7, (ox, oy) => {
    rect(ox, oy, ts, ts, "#2e323b");
    for (let x = 1; x < ts - 1; x += 3) rect(ox + x, oy + 2, 2, 12, "#e2e5ec");
  });
  // 8: Crosswalk V
  draw(8, (ox, oy) => {
    rect(ox, oy, ts, ts, "#2e323b");
    for (let y = 1; y < ts - 1; y += 3) rect(ox + 2, oy + y, 12, 2, "#e2e5ec");
  });
  // 9: Water
  draw(9, (ox, oy) => {
    rect(ox, oy, ts, ts, "#1f5c96");
    rect(ox + 2, oy + 4, 5, 1, "#3c85c6");
    rect(ox + 8, oy + 11, 6, 1, "#4e9be0");
  });
  // 10: Pier
  draw(10, (ox, oy) => {
    rect(ox, oy, ts, ts, "#8c603a");
    for (let y = 0; y < ts; y += 4) rect(ox, oy + y, ts, 1, "#614125");
  });
  // 11: Bridge
  draw(11, (ox, oy) => {
    rect(ox, oy, ts, ts, "#59606c");
    rect(ox, oy, ts, 2, "#9ba2b0");
    rect(ox, oy + ts - 2, ts, 2, "#9ba2b0");
    rect(ox + 2, oy + 7, 12, 1, "#e8be3c");
  });
  // 12: Cargo Pad
  draw(12, (ox, oy) => {
    rect(ox, oy, ts, ts, "#6e737a");
    ctx.strokeStyle = "#55595e";
    ctx.strokeRect(ox + 0.5, oy + 0.5, ts - 1, ts - 1);
  });
  // 13: Park Path
  draw(13, (ox, oy) => {
    rect(ox, oy, ts, ts, "#bcae8e");
    ctx.strokeStyle = "#998b6d";
    ctx.strokeRect(ox + 0.5, oy + 0.5, ts - 1, ts - 1);
  });
  // 20-26 special floor pads
  draw(20, (ox, oy) => {
    rect(ox, oy, ts, ts, "#9aa0a8");
    rect(ox + 2, oy + 2, 12, 12, "#e25648");
  });
  draw(21, (ox, oy) => {
    rect(ox, oy, ts, ts, "#848992");
    rect(ox + 2, oy + 2, 12, 12, "#e5aa2d");
  });
  draw(22, (ox, oy) => {
    rect(ox, oy, ts, ts, "#787d84");
    rect(ox + 2, oy + 2, 12, 12, "#48ad5c");
  });
  draw(23, (ox, oy) => {
    rect(ox, oy, ts, ts, "#eef0f5");
    rect(ox + 6, oy + 3, 4, 10, "#d63434");
    rect(ox + 3, oy + 6, 10, 4, "#d63434");
  });
  draw(24, (ox, oy) => {
    rect(ox, oy, ts, ts, "#9aa0a8");
    rect(ox + 2, oy + 2, 12, 12, "#2d57a8");
  });
  draw(25, (ox, oy) => {
    rect(ox, oy, ts, ts, "#9aa0a8");
    rect(ox + 6, oy + 6, 4, 4, "#444a54");
  });
  draw(26, (ox, oy) => {
    rect(ox, oy, ts, ts, "#9aa0a8");
    rect(ox + 6, oy + 6, 4, 4, "#2a2d33");
  });

  // Fallback fill for remaining GIDs on ground
  for (const gid of [14, 15, 16, 17, 18, 19, 27, 28, 29, 30]) {
    draw(gid, (ox, oy) => rect(ox, oy, ts, ts, "#7d828a"));
  }

  return canvas;
}

function buildBuildingFacadeTextures(): {
  facade: THREE.CanvasTexture;
  emissive: THREE.CanvasTexture;
} {
  const w = 128;
  const h = 128;
  const colCanvas = document.createElement("canvas");
  colCanvas.width = w;
  colCanvas.height = h;
  const cCtx = colCanvas.getContext("2d")!;

  const emCanvas = document.createElement("canvas");
  emCanvas.width = w;
  emCanvas.height = h;
  const eCtx = emCanvas.getContext("2d")!;

  cCtx.fillStyle = "#c8d0dc";
  cCtx.fillRect(0, 0, w, h);
  eCtx.fillStyle = "#000000";
  eCtx.fillRect(0, 0, w, h);

  // Subtle architectural grid & lit windows
  for (let y = 6; y < h - 4; y += 16) {
    cCtx.fillStyle = "#8b95a6";
    cCtx.fillRect(0, y + 12, w, 2);
    for (let x = 6; x < w - 6; x += 16) {
      const lit = hash2d(x, y) > 0.38;
      cCtx.fillStyle = lit ? "#a8d5f5" : "#4a5a72";
      cCtx.fillRect(x, y, 10, 10);
      if (lit) {
        eCtx.fillStyle = hash2d(x + 3, y + 7) > 0.5 ? "#ffd98a" : "#bfe3ff";
        eCtx.fillRect(x + 1, y + 1, 8, 8);
      }
    }
  }

  const facade = new THREE.CanvasTexture(colCanvas);
  facade.wrapS = THREE.RepeatWrapping;
  facade.wrapT = THREE.RepeatWrapping;
  facade.colorSpace = THREE.SRGBColorSpace;

  const emissive = new THREE.CanvasTexture(emCanvas);
  emissive.wrapS = THREE.RepeatWrapping;
  emissive.wrapT = THREE.RepeatWrapping;
  emissive.colorSpace = THREE.SRGBColorSpace;

  return { facade, emissive };
}

function buildRadialGlowTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createRadialGradient(32, 32, 1, 32, 32, 31);
  grad.addColorStop(0, "rgba(255, 244, 195, 0.95)");
  grad.addColorStop(0.45, "rgba(255, 214, 120, 0.42)");
  grad.addColorStop(1, "rgba(255, 200, 90, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
