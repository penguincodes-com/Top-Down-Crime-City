import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(import.meta.dirname, '..');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

// --- Minimal PNG encoder (RGBA 8-bit) ---
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter none
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

class Canvas {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.data = Buffer.alloc(width * height * 4);
  }

  setPixel(x, y, r, g, b, a = 255) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || iy < 0 || ix >= this.width || iy >= this.height) return;
    const idx = (iy * this.width + ix) * 4;
    if (a >= 255) {
      this.data[idx] = r;
      this.data[idx + 1] = g;
      this.data[idx + 2] = b;
      this.data[idx + 3] = 255;
    } else if (a > 0) {
      const srcA = a / 255;
      const dstA = this.data[idx + 3] / 255;
      const outA = srcA + dstA * (1 - srcA);
      if (outA > 0) {
        this.data[idx] = Math.round((r * srcA + this.data[idx] * dstA * (1 - srcA)) / outA);
        this.data[idx + 1] = Math.round((g * srcA + this.data[idx + 1] * dstA * (1 - srcA)) / outA);
        this.data[idx + 2] = Math.round((b * srcA + this.data[idx + 2] * dstA * (1 - srcA)) / outA);
        this.data[idx + 3] = Math.round(outA * 255);
      }
    }
  }

  fillRect(x, y, w, h, color) {
    const [r, g, b, a = 255] = color;
    for (let py = y; py < y + h; py++) {
      for (let px = x; px < x + w; px++) {
        this.setPixel(px, py, r, g, b, a);
      }
    }
  }

  strokeRect(x, y, w, h, color) {
    this.fillRect(x, y, w, 1, color);
    this.fillRect(x, y + h - 1, w, 1, color);
    this.fillRect(x, y, 1, h, color);
    this.fillRect(x + w - 1, y, 1, h, color);
  }

  fillCircle(cx, cy, radius, color) {
    const [r, g, b, a = 255] = color;
    const r2 = radius * radius;
    const minX = Math.floor(cx - radius);
    const maxX = Math.ceil(cx + radius);
    const minY = Math.floor(cy - radius);
    const maxY = Math.ceil(cy + radius);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy <= r2) {
          this.setPixel(x, y, r, g, b, a);
        }
      }
    }
  }

  savePNG(filePath) {
    ensureDir(path.dirname(filePath));
    fs.writeFileSync(filePath, encodePNG(this.width, this.height, this.data));
  }
}

function hash2d(x, y) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function generateTileset() {
  const cols = 16;
  const rows = 4;
  const ts = 32;
  const c = new Canvas(cols * ts, rows * ts);

  const drawTile = (gid, fn) => {
    const idx = gid - 1;
    const ox = (idx % cols) * ts;
    const oy = Math.floor(idx / cols) * ts;
    fn(ox, oy);
  };

  // 1: Grass
  drawTile(1, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [64, 128, 66]);
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        const h = hash2d(x + 11, y + 7);
        if (h < 0.14) c.setPixel(ox + x, oy + y, 52, 110, 56);
        else if (h > 0.88) c.setPixel(ox + x, oy + y, 82, 146, 78);
      }
    }
  });

  // 2: Sidewalk
  drawTile(2, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [156, 160, 166]);
    c.strokeRect(ox, oy, 32, 32, [132, 136, 142]);
    c.fillRect(ox, oy + 16, 32, 1, [138, 142, 148]);
    c.fillRect(ox + 16, oy, 1, 32, [138, 142, 148]);
    c.fillRect(ox + 2, oy + 2, 12, 12, [166, 170, 175]);
  });

  // 3: Asphalt plain
  drawTile(3, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [54, 58, 66]);
    for (let y = 0; y < 32; y += 2) {
      for (let x = 0; x < 32; x += 2) {
        if (hash2d(x * 3, y * 5) < 0.25) c.setPixel(ox + x, oy + y, 62, 66, 74);
      }
    }
  });

  // 4: Road Horizontal (dashed yellow center)
  drawTile(4, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [54, 58, 66]);
    c.fillRect(ox + 3, oy + 15, 10, 2, [232, 192, 62]);
    c.fillRect(ox + 19, oy + 15, 10, 2, [232, 192, 62]);
    c.fillRect(ox, oy, 32, 1, [82, 86, 94]);
    c.fillRect(ox, oy + 31, 32, 1, [82, 86, 94]);
  });

  // 5: Road Vertical
  drawTile(5, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [54, 58, 66]);
    c.fillRect(ox + 15, oy + 3, 2, 10, [232, 192, 62]);
    c.fillRect(ox + 15, oy + 19, 2, 10, [232, 192, 62]);
    c.fillRect(ox, oy, 1, 32, [82, 86, 94]);
    c.fillRect(ox + 31, oy, 1, 32, [82, 86, 94]);
  });

  // 6: Intersection
  drawTile(6, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [50, 54, 62]);
    c.fillRect(ox + 1, oy + 1, 4, 4, [72, 76, 84]);
    c.fillRect(ox + 27, oy + 1, 4, 4, [72, 76, 84]);
    c.fillRect(ox + 1, oy + 27, 4, 4, [72, 76, 84]);
    c.fillRect(ox + 27, oy + 27, 4, 4, [72, 76, 84]);
  });

  // 7: Crosswalk Horizontal
  drawTile(7, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [54, 58, 66]);
    for (let x = 2; x < 30; x += 6) {
      c.fillRect(ox + x, oy + 4, 4, 24, [230, 232, 236]);
    }
  });

  // 8: Crosswalk Vertical
  drawTile(8, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [54, 58, 66]);
    for (let y = 2; y < 30; y += 6) {
      c.fillRect(ox + 4, oy + y, 24, 4, [230, 232, 236]);
    }
  });

  // 9: Water
  drawTile(9, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [34, 92, 148]);
    c.fillRect(ox + 4, oy + 7, 10, 2, [58, 128, 186]);
    c.fillRect(ox + 16, oy + 19, 12, 2, [58, 128, 186]);
    c.fillRect(ox + 8, oy + 26, 8, 1, [94, 162, 214]);
  });

  // 10: Pier
  drawTile(10, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [138, 96, 58]);
    for (let y = 0; y < 32; y += 6) {
      c.fillRect(ox, oy + y, 32, 1, [98, 66, 38]);
      c.fillRect(ox + 4, oy + y + 2, 2, 2, [74, 50, 30]);
      c.fillRect(ox + 26, oy + y + 2, 2, 2, [74, 50, 30]);
    }
  });

  // 11: Bridge
  drawTile(11, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [96, 102, 112]);
    c.fillRect(ox, oy, 32, 3, [142, 148, 158]);
    c.fillRect(ox, oy + 29, 32, 3, [142, 148, 158]);
    c.fillRect(ox + 4, oy + 15, 24, 2, [215, 185, 70]);
  });

  // 12: Cargo Pad
  drawTile(12, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [118, 122, 126]);
    c.strokeRect(ox + 1, oy + 1, 30, 30, [92, 95, 98]);
    c.fillRect(ox + 3, oy + 3, 6, 2, [218, 174, 46]);
    c.fillRect(ox + 23, oy + 27, 6, 2, [218, 174, 46]);
  });

  // 13: Park Path
  drawTile(13, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [188, 170, 138]);
    c.strokeRect(ox, oy, 32, 32, [160, 142, 112]);
  });

  // 14: Downtown Building (glass/steel roof)
  drawTile(14, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [44, 56, 78]);
    c.strokeRect(ox, oy, 32, 32, [26, 34, 48]);
    c.fillRect(ox + 4, oy + 4, 24, 24, [58, 76, 106]);
    c.fillRect(ox + 8, oy + 8, 6, 6, [110, 152, 198]);
    c.fillRect(ox + 18, oy + 8, 6, 6, [110, 152, 198]);
    c.fillRect(ox + 8, oy + 18, 6, 6, [110, 152, 198]);
    c.fillRect(ox + 18, oy + 18, 6, 6, [110, 152, 198]);
  });

  // 15: Residential House Roof
  drawTile(15, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [158, 76, 56]);
    c.strokeRect(ox, oy, 32, 32, [110, 48, 34]);
    for (let y = 4; y < 28; y += 6) {
      c.fillRect(ox + 2, oy + y, 28, 2, [132, 60, 44]);
    }
    c.fillRect(ox + 15, oy + 2, 2, 28, [186, 98, 74]);
  });

  // 16: Industrial Warehouse
  drawTile(16, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [104, 108, 114]);
    c.strokeRect(ox, oy, 32, 32, [68, 72, 78]);
    for (let x = 4; x < 28; x += 4) {
      c.fillRect(ox + x, oy + 2, 2, 28, [88, 92, 98]);
    }
  });

  // 17: Harbor Depot
  drawTile(17, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [58, 94, 126]);
    c.strokeRect(ox, oy, 32, 32, [38, 64, 88]);
    for (let x = 4; x < 28; x += 4) {
      c.fillRect(ox + x, oy + 2, 2, 28, [46, 78, 106]);
    }
  });

  // 18: Fence (on sidewalk/ground)
  drawTile(18, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [118, 122, 126]);
    c.fillRect(ox, oy + 12, 32, 8, [64, 68, 74]);
    for (let x = 2; x < 32; x += 6) {
      c.fillRect(ox + x, oy + 10, 2, 12, [196, 200, 208]);
    }
  });

  // 19: Tree (on grass)
  drawTile(19, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [64, 128, 66]);
    c.fillCircle(ox + 16, oy + 16, 12, [34, 88, 42]);
    c.fillCircle(ox + 15, oy + 14, 9, [48, 114, 54]);
    c.fillCircle(ox + 13, oy + 12, 5, [72, 142, 72]);
  });

  // 20: Shop Door
  drawTile(20, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [156, 160, 166]);
    c.fillRect(ox + 4, oy + 4, 24, 12, [218, 78, 64]);
    c.fillRect(ox + 8, oy + 4, 4, 12, [240, 240, 240]);
    c.fillRect(ox + 18, oy + 4, 4, 12, [240, 240, 240]);
    c.fillRect(ox + 8, oy + 16, 16, 12, [74, 198, 224]);
  });

  // 21: Garage Door
  drawTile(21, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [130, 134, 140]);
    c.fillRect(ox + 3, oy + 3, 26, 26, [224, 168, 48]);
    for (let y = 7; y < 27; y += 5) {
      c.fillRect(ox + 5, oy + y, 22, 2, [164, 118, 30]);
    }
  });

  // 22: Chop Shop Door
  drawTile(22, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [120, 124, 128]);
    c.fillRect(ox + 3, oy + 3, 26, 26, [72, 168, 92]);
    c.fillRect(ox + 12, oy + 8, 8, 16, [236, 236, 236]);
    c.fillRect(ox + 8, oy + 12, 16, 8, [236, 236, 236]);
  });

  // 23: Hospital Entrance
  drawTile(23, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [236, 238, 244]);
    c.fillRect(ox + 13, oy + 6, 6, 20, [212, 48, 48]);
    c.fillRect(ox + 6, oy + 13, 20, 6, [212, 48, 48]);
  });

  // 24: Police Precinct Entrance
  drawTile(24, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [156, 160, 166]);
    c.fillRect(ox + 4, oy + 4, 24, 24, [42, 82, 164]);
    c.fillRect(ox + 11, oy + 11, 10, 10, [238, 204, 68]);
  });

  // 25: Street Lamp Post (on sidewalk)
  drawTile(25, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [156, 160, 166]);
    c.strokeRect(ox, oy, 32, 32, [132, 136, 142]);
    c.fillCircle(ox + 16, oy + 16, 5, [68, 72, 80]);
    c.fillCircle(ox + 16, oy + 16, 3, [252, 224, 130]);
  });

  // 26: Traffic Light Post
  drawTile(26, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [156, 160, 166]);
    c.fillRect(ox + 12, oy + 6, 8, 20, [40, 42, 46]);
    c.fillCircle(ox + 16, oy + 10, 2, [230, 64, 64]);
    c.fillCircle(ox + 16, oy + 16, 2, [238, 198, 52]);
    c.fillCircle(ox + 16, oy + 22, 2, [64, 214, 96]);
  });

  // 27: Crate
  drawTile(27, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [118, 122, 126]);
    c.fillRect(ox + 4, oy + 4, 24, 24, [168, 118, 62]);
    c.strokeRect(ox + 4, oy + 4, 24, 24, [104, 68, 32]);
    c.fillRect(ox + 7, oy + 7, 18, 18, [186, 134, 76]);
  });

  // 28: Crane Base
  drawTile(28, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [118, 122, 126]);
    c.fillRect(ox + 3, oy + 3, 26, 26, [224, 172, 36]);
    c.strokeRect(ox + 3, oy + 3, 26, 26, [44, 44, 44]);
    c.fillRect(ox + 10, oy + 10, 12, 12, [44, 44, 44]);
  });

  // 29: Roadblock Barrier
  drawTile(29, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [54, 58, 66]);
    c.fillRect(ox + 2, oy + 10, 28, 12, [228, 112, 36]);
    c.fillRect(ox + 7, oy + 10, 5, 12, [242, 242, 242]);
    c.fillRect(ox + 19, oy + 10, 5, 12, [242, 242, 242]);
  });

  // 30: Hedge
  drawTile(30, (ox, oy) => {
    c.fillRect(ox, oy, 32, 32, [64, 128, 66]);
    c.fillRect(ox + 2, oy + 4, 28, 24, [38, 96, 44]);
    c.fillRect(ox + 5, oy + 7, 22, 18, [54, 122, 60]);
  });

  c.savePNG(path.join(ROOT, 'assets/tiles/city_tileset.png'));
}

function generateAtlas() {
  const w = 512;
  const h = 512;
  const c = new Canvas(w, h);
  const frames = {};

  const addFrame = (name, x, y, fw, fh) => {
    frames[name] = {
      frame: { x, y, w: fw, h: fh },
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: fw, h: fh },
      sourceSize: { w: fw, h: fh },
    };
  };

  // Characters: 6 roles, each 16 frames of 32x32 on one row (y = roleIdx * 32)
  const roles = [
    { name: 'player', shirt: [224, 68, 56], pants: [46, 56, 78], hair: [42, 32, 26], skin: [236, 192, 152], hat: null },
    { name: 'civ0', shirt: [68, 162, 186], pants: [58, 64, 76], hair: [92, 58, 36], skin: [228, 182, 144], hat: null },
    { name: 'civ1', shirt: [226, 182, 64], pants: [48, 72, 98], hair: [34, 34, 38], skin: [188, 134, 96], hat: null },
    { name: 'civ2', shirt: [132, 182, 86], pants: [66, 56, 48], hair: [168, 122, 62], skin: [242, 206, 174], hat: null },
    { name: 'police', shirt: [42, 84, 168], pants: [28, 44, 92], hair: [36, 32, 28], skin: [232, 186, 148], hat: [30, 62, 136] },
    { name: 'swat', shirt: [42, 48, 56], pants: [30, 34, 40], hair: [28, 28, 32], skin: [212, 170, 136], hat: [24, 28, 34] },
  ];
  const dirs = ['down', 'up', 'left', 'right'];
  const poses = ['idle_0', 'walk_0', 'walk_1', 'attack_0'];

  roles.forEach((role, rIdx) => {
    const oy = rIdx * 32;
    dirs.forEach((dir, dIdx) => {
      poses.forEach((pose, pIdx) => {
        const ox = (dIdx * 4 + pIdx) * 32;
        const name = `${role.name}_${dir}_${pose}`;
        addFrame(name, ox, oy, 32, 32);

        const stride = pose === 'walk_0' ? -2 : pose === 'walk_1' ? 2 : 0;
        const attackExt = pose === 'attack_0' ? 4 : 0;

        // Shadow
        c.fillCircle(ox + 16, oy + 24, 7, [0, 0, 0, 75]);

        // Legs/feet (top-down offset)
        if (dir === 'down' || dir === 'up') {
          c.fillRect(ox + 11, oy + 19 + stride, 4, 6, role.pants);
          c.fillRect(ox + 17, oy + 19 - stride, 4, 6, role.pants);
        } else {
          c.fillRect(ox + 13 + stride, oy + 20, 6, 5, role.pants);
        }

        // Torso
        c.fillRect(ox + 9, oy + 11, 14, 10, role.shirt);
        c.strokeRect(ox + 9, oy + 11, 14, 10, [20, 22, 26]);

        // Arms / Attack arm
        if (dir === 'down') {
          c.fillRect(ox + 6, oy + 13, 3, 6 + attackExt, role.skin);
          c.fillRect(ox + 23, oy + 13, 3, 6, role.skin);
        } else if (dir === 'up') {
          c.fillRect(ox + 6, oy + 11 - attackExt, 3, 6 + attackExt, role.skin);
          c.fillRect(ox + 23, oy + 11, 3, 6, role.skin);
        } else if (dir === 'left') {
          c.fillRect(ox + 6 - attackExt, oy + 14, 5 + attackExt, 4, role.skin);
        } else {
          c.fillRect(ox + 21, oy + 14, 5 + attackExt, 4, role.skin);
        }

        // Head
        c.fillCircle(ox + 16, oy + 10, 6, role.skin);
        if (role.hat) {
          c.fillCircle(ox + 16, oy + 9, 6, role.hat);
        } else if (dir === 'up') {
          c.fillCircle(ox + 16, oy + 9, 6, role.hair);
        } else {
          c.fillRect(ox + 11, oy + 4, 10, 4, role.hair);
        }

        // Eyes showing facing direction
        if (dir === 'down') {
          c.setPixel(ox + 14, oy + 12, 24, 24, 28);
          c.setPixel(ox + 18, oy + 12, 24, 24, 28);
        } else if (dir === 'left') {
          c.setPixel(ox + 11, oy + 10, 24, 24, 28);
        } else if (dir === 'right') {
          c.setPixel(ox + 21, oy + 10, 24, 24, 28);
        }
      });
    });
  });

  // Vehicles (facing RIGHT = 0 radians, so Phaser rotation aligns directly with angle!)
  const drawCar = (name, x, y, vw, vh, body, accent, isPolice = false, isSwat = false) => {
    addFrame(name, x, y, vw, vh);
    // Wheels
    c.fillRect(x + 6, y, 10, 3, [24, 24, 28]);
    c.fillRect(x + vw - 16, y, 10, 3, [24, 24, 28]);
    c.fillRect(x + 6, y + vh - 3, 10, 3, [24, 24, 28]);
    c.fillRect(x + vw - 16, y + vh - 3, 10, 3, [24, 24, 28]);
    // Body
    c.fillRect(x + 2, y + 2, vw - 4, vh - 4, body);
    c.strokeRect(x + 2, y + 2, vw - 4, vh - 4, [24, 26, 32]);
    // Roof & windshields
    const roofX = Math.floor(vw * 0.25);
    const roofW = Math.floor(vw * 0.45);
    c.fillRect(x + roofX, y + 5, roofW, vh - 10, accent);
    // Front windshield (right side)
    c.fillRect(x + roofX + roofW - 3, y + 5, 7, vh - 10, [110, 174, 212]);
    // Rear window
    c.fillRect(x + roofX - 4, y + 5, 4, vh - 10, [82, 134, 168]);
    // Headlights (front = right)
    c.fillRect(x + vw - 4, y + 4, 2, 4, [252, 244, 170]);
    c.fillRect(x + vw - 4, y + vh - 8, 2, 4, [252, 244, 170]);
    // Taillights (rear = left)
    c.fillRect(x + 2, y + 4, 2, 4, [232, 54, 54]);
    c.fillRect(x + 2, y + vh - 8, 2, 4, [232, 54, 54]);

    if (isPolice) {
      c.fillRect(x + Math.floor(vw * 0.35), y + 3, Math.floor(vw * 0.3), vh - 6, [240, 242, 246]);
      c.fillRect(x + Math.floor(vw * 0.46), y + 6, 4, Math.floor((vh - 12) / 2), [232, 46, 56]);
      c.fillRect(x + Math.floor(vw * 0.46), y + Math.floor(vh / 2), 4, Math.floor((vh - 12) / 2), [48, 126, 244]);
    }
    if (isSwat) {
      c.fillRect(x + 8, y + 6, vw - 22, vh - 12, [34, 38, 46]);
      c.fillRect(x + Math.floor(vw * 0.52), y + 8, 4, vh - 16, [48, 126, 244]);
    }
  };

  drawCar('vehicle_compact', 0, 196, 48, 28, [224, 178, 52], [202, 156, 42]);
  drawCar('vehicle_sedan', 56, 196, 56, 30, [64, 128, 196], [52, 108, 170]);
  drawCar('vehicle_sports', 120, 196, 58, 30, [216, 52, 52], [238, 238, 242]);
  drawCar('vehicle_van', 186, 196, 64, 34, [228, 228, 232], [198, 202, 208]);
  drawCar('vehicle_cruiser', 258, 196, 58, 30, [34, 38, 46], [238, 240, 245], true);
  drawCar('vehicle_swat_van', 324, 196, 72, 36, [42, 48, 58], [32, 36, 44], false, true);

  // Motorcycle
  addFrame('vehicle_motorcycle', 404, 196, 36, 18);
  c.fillRect(404 + 2, 196 + 6, 8, 6, [24, 24, 28]);
  c.fillRect(404 + 26, 196 + 6, 8, 6, [24, 24, 28]);
  c.fillRect(404 + 8, 196 + 4, 20, 10, [186, 52, 48]);
  c.fillRect(404 + 22, 196 + 2, 4, 14, [190, 196, 204]);
  c.fillRect(404 + 32, 196 + 7, 2, 4, [252, 244, 170]);

  // Helicopter body (80x80) at (0, 240)
  addFrame('vehicle_helicopter', 0, 240, 80, 80);
  c.fillRect(10, 36, 36, 8, [46, 62, 86]); // tail boom
  c.fillRect(8, 32, 6, 16, [34, 46, 66]); // tail fin
  c.fillCircle(50, 40 + 240, 16, [52, 74, 108]);
  // wait: y coordinate offset +240! Let's fill accurately:
  c.fillRect(10, 276, 36, 8, [46, 62, 86]);
  c.fillRect(8, 272, 6, 16, [34, 46, 66]);
  c.fillCircle(50, 280, 16, [44, 64, 96]);
  c.fillCircle(56, 280, 11, [120, 188, 224]);
  c.fillRect(42, 260, 24, 3, [140, 146, 156]);
  c.fillRect(42, 297, 24, 3, [140, 146, 156]);

  // Helicopter rotor (88x88) at (88, 240)
  addFrame('helicopter_rotor', 88, 240, 88, 88);
  c.fillRect(88 + 42, 240 + 4, 4, 80, [220, 224, 232, 180]);
  c.fillRect(88 + 4, 240 + 42, 80, 4, [220, 224, 232, 180]);
  c.fillCircle(88 + 44, 240 + 44, 6, [48, 52, 58]);

  // Radial light (128x128) at (184, 240)
  addFrame('light_radial', 184, 240, 128, 128);
  for (let ly = 0; ly < 128; ly++) {
    for (let lx = 0; lx < 128; lx++) {
      const dx = (lx - 63.5) / 64;
      const dy = (ly - 63.5) / 64;
      const dist = Math.hypot(dx, dy);
      if (dist < 1) {
        const falloff = Math.pow(1 - dist, 2);
        const alpha = Math.round(falloff * 210);
        c.setPixel(184 + lx, 240 + ly, 255, 242, 200, alpha);
      }
    }
  }

  // Small effects & pickups at y = 380
  addFrame('bullet', 0, 380, 10, 4);
  c.fillRect(0, 380, 10, 4, [255, 224, 96]);
  c.fillRect(4, 381, 6, 2, [255, 255, 230]);

  addFrame('muzzle_flash', 16, 380, 16, 16);
  c.fillCircle(24, 388, 6, [255, 188, 64, 220]);
  c.fillCircle(24, 388, 3, [255, 248, 196]);

  addFrame('smoke_puff', 40, 380, 24, 24);
  c.fillCircle(52, 392, 9, [146, 150, 158, 140]);
  c.fillCircle(50, 390, 6, [186, 190, 196, 160]);

  addFrame('spike_strip', 72, 380, 32, 12);
  c.fillRect(72, 384, 32, 4, [42, 44, 48]);
  for (let sx = 74; sx < 102; sx += 5) {
    c.fillRect(sx, 381, 2, 10, [218, 222, 230]);
  }

  // Pickups (24x24)
  addFrame('pickup_cash', 112, 380, 24, 24);
  c.fillRect(115, 385, 18, 14, [66, 176, 86]);
  c.strokeRect(115, 385, 18, 14, [32, 98, 44]);
  c.fillRect(122, 388, 4, 8, [224, 248, 224]);

  addFrame('pickup_medkit', 144, 380, 24, 24);
  c.fillRect(147, 384, 18, 16, [242, 244, 248]);
  c.strokeRect(147, 384, 18, 16, [140, 146, 156]);
  c.fillRect(154, 387, 4, 10, [216, 48, 48]);
  c.fillRect(151, 390, 10, 4, [216, 48, 48]);

  addFrame('pickup_ammo', 176, 380, 24, 24);
  c.fillRect(179, 385, 18, 14, [82, 96, 62]);
  c.strokeRect(179, 385, 18, 14, [42, 52, 32]);
  c.fillRect(183, 388, 3, 8, [228, 192, 68]);
  c.fillRect(188, 388, 3, 8, [228, 192, 68]);
  c.fillRect(193, 388, 3, 8, [228, 192, 68]);

  addFrame('pickup_weapon', 208, 380, 24, 24);
  c.fillRect(212, 388, 16, 5, [54, 58, 66]);
  c.fillRect(214, 393, 5, 6, [118, 76, 44]);

  addFrame('rain_drop', 240, 380, 2, 10);
  c.fillRect(240, 380, 2, 10, [168, 206, 248, 150]);

  addFrame('mission_marker', 250, 380, 32, 32);
  c.fillCircle(266, 396, 12, [242, 196, 54, 90]);
  c.fillCircle(266, 396, 7, [242, 196, 54, 180]);

  c.savePNG(path.join(ROOT, 'assets/sprites/atlas.png'));
  fs.writeFileSync(
    path.join(ROOT, 'assets/sprites/atlas.json'),
    JSON.stringify({
      frames,
      meta: {
        app: 'generate-assets.mjs',
        version: '1.0',
        image: 'atlas.png',
        format: 'RGBA8888',
        size: { w, h },
        scale: '1',
      },
    }, null, 2),
  );
}

function generateTestMap() {
  const width = 48;
  const height = 48;
  const ground = new Array(width * height).fill(1); // grass
  const walls = new Array(width * height).fill(0); // 0 = empty

  const setG = (x, y, gid) => {
    if (x >= 0 && y >= 0 && x < width && y < height) ground[y * width + x] = gid;
  };
  const setW = (x, y, gid) => {
    if (x >= 0 && y >= 0 && x < width && y < height) walls[y * width + x] = gid;
  };

  // Perimeter border walls (trees/fences)
  for (let i = 0; i < width; i++) {
    setW(i, 0, 18);
    setW(i, height - 1, 18);
    setW(0, i, 18);
    setW(width - 1, i, 18);
  }

  // Fill urban inner area with sidewalks
  for (let y = 2; y < 46; y++) {
    for (let x = 2; x < 46; x++) {
      setG(x, y, 2);
    }
  }

  // Horizontal 2-lane avenue across y = 22..25 and y = 10..11
  for (let x = 2; x < 46; x++) {
    setG(x, 22, 4);
    setG(x, 23, 4);
    setG(x, 10, 4);
    setG(x, 11, 4);
    setG(x, 36, 4);
    setG(x, 37, 4);
  }
  // Vertical 2-lane avenues at x = 14..15 and x = 30..31
  for (let y = 2; y < 46; y++) {
    setG(14, y, 5);
    setG(15, y, 5);
    setG(30, y, 5);
    setG(31, y, 5);
  }
  // Intersections & crosswalks
  for (const ix of [14, 30]) {
    for (const iy of [10, 22, 36]) {
      setG(ix, iy, 6);
      setG(ix + 1, iy, 6);
      setG(ix, iy + 1, 6);
      setG(ix + 1, iy + 1, 6);
      setG(ix - 1, iy, 7);
      setG(ix - 1, iy + 1, 7);
      setG(ix + 2, iy, 7);
      setG(ix + 2, iy + 1, 7);
      setG(ix, iy - 1, 8);
      setG(ix + 1, iy - 1, 8);
      setG(ix, iy + 2, 8);
      setG(ix + 1, iy + 2, 8);
    }
  }

  // Downtown building blocks (with L-shaped walls to verify smooth sliding!)
  const addBuilding = (bx, by, bw, bh, gid) => {
    for (let y = by; y < by + bh; y++) {
      for (let x = bx; x < bx + bw; x++) {
        setW(x, y, gid);
      }
    }
  };
  addBuilding(5, 4, 6, 4, 14);
  addBuilding(18, 4, 8, 4, 14);
  addBuilding(18, 14, 7, 5, 15);
  addBuilding(5, 14, 6, 5, 16);
  addBuilding(34, 4, 8, 4, 14);
  addBuilding(34, 14, 7, 5, 15);

  // Diagonal-testing obstacle pillars near spawn (around tile 22, 27)
  addBuilding(20, 28, 3, 2, 16);
  addBuilding(26, 27, 2, 4, 27);

  // Park in bottom-left with grass & trees
  for (let y = 27; y < 35; y++) {
    for (let x = 4; x < 12; x++) {
      setG(x, y, 1);
    }
  }
  setW(6, 29, 19);
  setW(9, 31, 19);
  setW(6, 33, 19);

  // Harbor corner in bottom-right with water + bridge
  for (let y = 39; y < 46; y++) {
    for (let x = 33; x < 46; x++) {
      setG(x, y, 9);
      setW(x, y, 9);
    }
  }
  // Walkable bridge over water at x = 37..38
  for (let y = 39; y < 46; y++) {
    setG(37, y, 11);
    setG(38, y, 11);
    setW(37, y, 0);
    setW(38, y, 0);
  }

  // Street lamps
  for (const [lx, ly] of [
    [13, 21],
    [16, 21],
    [29, 21],
    [32, 21],
    [23, 26],
  ]) {
    setG(lx, ly, 25);
  }

  const mapJson = {
    compressionlevel: -1,
    height,
    infinite: false,
    layers: [
      {
        data: ground,
        height,
        id: 1,
        name: 'ground',
        opacity: 1,
        type: 'tilelayer',
        visible: true,
        width,
        x: 0,
        y: 0,
      },
      {
        data: walls,
        height,
        id: 2,
        name: 'walls',
        opacity: 1,
        type: 'tilelayer',
        visible: true,
        width,
        x: 0,
        y: 0,
      },
      {
        draworder: 'topdown',
        id: 3,
        name: 'spawns',
        objects: [
          {
            id: 1,
            name: 'player_spawn',
            type: 'spawn',
            x: 22 * 32 + 16,
            y: 26 * 32 + 16,
            width: 32,
            height: 32,
          },
        ],
        opacity: 1,
        type: 'objectgroup',
        visible: true,
        x: 0,
        y: 0,
      },
    ],
    nextlayerid: 4,
    nextobjectid: 2,
    orientation: 'orthogonal',
    renderorder: 'right-down',
    tiledversion: '1.11.0',
    tileheight: 32,
    tilesets: [
      {
        columns: 16,
        firstgid: 1,
        image: '../assets/tiles/city_tileset.png',
        imageheight: 128,
        imagewidth: 512,
        margin: 0,
        name: 'city_tileset',
        spacing: 0,
        tilecount: 64,
        tileheight: 32,
        tilewidth: 32,
      },
    ],
    tilewidth: 32,
    type: 'map',
    version: '1.10',
    width,
  };

  ensureDir(path.join(ROOT, 'maps'));
  fs.writeFileSync(path.join(ROOT, 'maps/test_map.json'), JSON.stringify(mapJson));
}

// --- Tiny PCM WAV synthesizer for CC0 audio assets ---
function writeWav(filePath, sampleRate, samplesFloat) {
  const numSamples = samplesFloat.length;
  const dataBytes = numSamples * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // PCM
  buf.writeUInt16LE(1, 20); // linear PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samplesFloat[i]));
    buf.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, buf);
}

function synthAudio() {
  const sr = 22050;
  const makeSamples = (durSec, fn) => {
    const n = Math.floor(sr * durSec);
    const arr = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      arr[i] = fn(i / sr, i / n);
    }
    return arr;
  };

  // Footstep
  writeWav(
    path.join(ROOT, 'assets/audio/footstep.wav'),
    sr,
    makeSamples(0.08, (t, p) => (Math.random() * 2 - 1) * (1 - p) * 0.25 * Math.sin(t * 900)),
  );
  // Pistol shot
  writeWav(
    path.join(ROOT, 'assets/audio/pistol.wav'),
    sr,
    makeSamples(0.16, (t, p) => (Math.random() * 2 - 1) * Math.pow(1 - p, 2) * 0.65 + Math.sin(t * 420 * (1 - p)) * (1 - p) * 0.35),
  );
  // SMG shot
  writeWav(
    path.join(ROOT, 'assets/audio/smg.wav'),
    sr,
    makeSamples(0.1, (t, p) => (Math.random() * 2 - 1) * Math.pow(1 - p, 2) * 0.55 + Math.sin(t * 620) * (1 - p) * 0.25),
  );
  // Shotgun blast
  writeWav(
    path.join(ROOT, 'assets/audio/shotgun.wav'),
    sr,
    makeSamples(0.28, (t, p) => (Math.random() * 2 - 1) * Math.pow(1 - p, 1.4) * 0.75 + Math.sin(t * 180 * (1 - p)) * (1 - p) * 0.4),
  );
  // Melee swing
  writeWav(
    path.join(ROOT, 'assets/audio/melee.wav'),
    sr,
    makeSamples(0.11, (t, p) => Math.sin(t * (550 - p * 350)) * Math.sin(p * Math.PI) * 0.35),
  );
  // UI click
  writeWav(
    path.join(ROOT, 'assets/audio/ui_click.wav'),
    sr,
    makeSamples(0.05, (t, p) => Math.sin(t * 1400) * (1 - p) * 0.3),
  );
  // Pickup
  writeWav(
    path.join(ROOT, 'assets/audio/pickup.wav'),
    sr,
    makeSamples(0.18, (t, p) => Math.sin(t * (p < 0.5 ? 880 : 1320) * Math.PI * 2) * (1 - p) * 0.35),
  );
  // Mission complete
  writeWav(
    path.join(ROOT, 'assets/audio/mission_complete.wav'),
    sr,
    makeSamples(0.55, (t, p) => {
      const freq = p < 0.33 ? 523.25 : p < 0.66 ? 659.25 : 783.99;
      return Math.sin(t * freq * Math.PI * 2) * (1 - p * 0.6) * 0.4;
    }),
  );
  // Mission failed
  writeWav(
    path.join(ROOT, 'assets/audio/mission_failed.wav'),
    sr,
    makeSamples(0.5, (t, p) => {
      const freq = p < 0.5 ? 311.13 : 233.08;
      return Math.sin(t * freq * Math.PI * 2) * (1 - p * 0.5) * 0.4;
    }),
  );
  // Siren blip
  writeWav(
    path.join(ROOT, 'assets/audio/siren.wav'),
    sr,
    makeSamples(0.6, (t) => {
      const f = 680 + Math.sin(t * Math.PI * 2 * 1.66) * 220;
      return Math.sin(t * f * Math.PI * 2) * 0.25;
    }),
  );
  // Engine hum loop (seamless 0.2s)
  writeWav(
    path.join(ROOT, 'assets/audio/engine.wav'),
    sr,
    makeSamples(0.2, (t) => (Math.sin(t * 95 * Math.PI * 2) * 0.6 + Math.sin(t * 190 * Math.PI * 2) * 0.25) * 0.25),
  );
}

function generateCityMap() {
  const width = 208; // 13 * 16 chunks
  const height = 208;
  const ground = new Array(width * height).fill(2); // default sidewalk
  const walls = new Array(width * height).fill(0);
  const buildings = [];
  const lamps = [];
  const intersections = [];
  const parkedSpots = [];

  const idx = (x, y) => y * width + x;
  const setG = (x, y, gid) => {
    if (x >= 0 && y >= 0 && x < width && y < height) ground[idx(x, y)] = gid;
  };
  const setW = (x, y, gid) => {
    if (x >= 0 && y >= 0 && x < width && y < height) walls[idx(x, y)] = gid;
  };

  const getDistrict = (tx, ty) => {
    if (tx < 104 && ty < 104) return 'downtown';
    if (tx >= 104 && ty < 104) return 'residential';
    if (tx < 104 && ty >= 104) return 'industrial';
    return 'harbor';
  };

  // Base terrain per district
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dist = getDistrict(x, y);
      if (dist === 'residential') {
        setG(x, y, 1); // grass base for residential neighborhoods
      } else if (dist === 'industrial') {
        setG(x, y, 12); // concrete cargo pad base
      } else if (dist === 'harbor') {
        setG(x, y, 12);
      } else {
        setG(x, y, 2); // downtown sidewalk base
      }
    }
  }

  // Harbor bay water in South-East (boat-free shoreline, piers & bridges)
  for (let y = 136; y < height - 1; y++) {
    for (let x = 136; x < width - 1; x++) {
      setG(x, y, 9);
      setW(x, y, 9);
    }
  }
  // Harbor shoreline concrete apron
  for (let x = 135; x < width - 1; x++) {
    setG(x, 135, 2);
    setW(x, 135, 0);
  }
  for (let y = 135; y < height - 1; y++) {
    setG(135, y, 2);
    setW(135, y, 0);
  }
  // Wooden piers jutting into Harbor bay
  for (const px of [150, 174, 194]) {
    for (let y = 136; y <= 160; y++) {
      for (let dx = 0; dx < 3; dx++) {
        setG(px + dx, y, 10);
        setW(px + dx, y, 0);
      }
    }
  }

  // 2-lane arterial grid every 16 tiles at local 7, 8 (aligned with 16x16 chunks)
  const isRoadRow = (y) => y >= 6 && y <= 200 && y % 16 >= 7 && y % 16 <= 8;
  const isRoadCol = (x) => x >= 6 && x <= 200 && x % 16 >= 7 && x % 16 <= 8;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const roadH = isRoadRow(y);
      const roadV = isRoadCol(x);
      const inBay = x >= 136 && y >= 136;

      // In harbor bay, only keep main bridges at chunk col/row 9 (151..152) and 11 (183..184)
      if (inBay) {
        const bridgeCol = x === 151 || x === 152 || x === 183 || x === 184;
        const bridgeRow = y === 151 || y === 152 || y === 183 || y === 184;
        if (bridgeCol && y < 192) {
          setG(x, y, 11);
          setW(x, y, 0);
        }
        if (bridgeRow && x < 192) {
          setG(x, y, 11);
          setW(x, y, 0);
        }
        continue;
      }

      if (roadH && roadV) {
        setG(x, y, 6); // intersection
      } else if (roadH) {
        setG(x, y, 4); // horizontal road
      } else if (roadV) {
        setG(x, y, 5); // vertical road
      }
    }
  }

  // Sidewalks, crosswalks, traffic lights, and street lamps around every road
  for (let cy = 0; cy < 13; cy++) {
    for (let cx = 0; cx < 13; cx++) {
      const ix = cx * 16 + 7;
      const iy = cy * 16 + 7;
      const inBay = ix >= 136 && iy >= 136;

      // Sidewalk strips lining each road
      for (let d = 0; d < 16; d++) {
        const gx = cx * 16 + d;
        const gy = cy * 16 + d;
        if (!(gx >= 136 && iy >= 136)) {
          if (ground[idx(gx, iy - 1)] !== 5 && ground[idx(gx, iy - 1)] !== 6) setG(gx, iy - 1, 2);
          if (ground[idx(gx, iy + 2)] !== 5 && ground[idx(gx, iy + 2)] !== 6) setG(gx, iy + 2, 2);
        }
        if (!(ix >= 136 && gy >= 136)) {
          if (ground[idx(ix - 1, gy)] !== 4 && ground[idx(ix - 1, gy)] !== 6) setG(ix - 1, gy, 2);
          if (ground[idx(ix + 2, gy)] !== 4 && ground[idx(ix + 2, gy)] !== 6) setG(ix + 2, gy, 2);
        }
      }

      if (!inBay) {
        // Crosswalks
        setG(ix - 1, iy, 7);
        setG(ix - 1, iy + 1, 7);
        setG(ix + 2, iy, 7);
        setG(ix + 2, iy + 1, 7);
        setG(ix, iy - 1, 8);
        setG(ix + 1, iy - 1, 8);
        setG(ix, iy + 2, 8);
        setG(ix + 1, iy + 2, 8);

        // Traffic light tile on corner & intersection registry
        setG(ix - 1, iy - 1, 26);
        intersections.push({
          id: `int_${cx}_${cy}`,
          tx: ix,
          ty: iy,
        });

        // Street lamps on opposite corners
        setG(ix + 2, iy + 2, 25);
        lamps.push({ tx: ix + 2, ty: iy + 2 });
        lamps.push({ tx: ix - 1, ty: iy + 2 });
      }
    }
  }

  // Fill chunk quadrants with district-appropriate buildings, parks, cargo yards
  let bId = 1;
  const placeBuilding = (tx, ty, w, h, wallGid, doorGid, role, label, interiorFlag = false) => {
    const dist = getDistrict(tx, ty);
    for (let y = ty; y < ty + h; y++) {
      for (let x = tx; x < tx + w; x++) {
        setG(x, y, 2);
        setW(x, y, wallGid);
      }
    }
    const doorX = tx + Math.floor(w / 2);
    const doorY = ty + h - 1;
    setW(doorX, doorY, 0);
    setG(doorX, doorY, doorGid);
    buildings.push({
      id: `b_${bId++}`,
      district: dist,
      footprint: { tx, ty, w, h },
      doorTile: { tx: doorX, ty: doorY },
      interiorFlag,
      role,
      label,
    });
  };

  // Special landmark buildings across districts
  const specialSlots = new Map([
    ['3,3,0', { role: 'shop_weapons', door: 20, label: 'Ammu-Nation Downtown', interior: true }],
    ['4,2,1', { role: 'police_precinct', door: 24, label: 'Central Police Precinct', interior: true }],
    ['5,4,0', { role: 'hospital', door: 23, label: 'Mercy General Hospital', interior: true }],
    ['2,4,2', { role: 'garage', door: 21, label: 'Downtown Lockup Garage', interior: false }],
    ['8,3,0', { role: 'shop_clothing', door: 20, label: 'SubUrban Threads', interior: true }],
    ['9,4,1', { role: 'garage', door: 21, label: 'Residential Garage', interior: false }],
    ['3,8,0', { role: 'chop_shop', door: 22, label: 'Docks Chop Shop', interior: false }],
    ['4,9,1', { role: 'shop_repair', door: 21, label: 'Pay & Spray Industrial', interior: false }],
    ['8,7,0', { role: 'shop_repair', door: 21, label: 'Harbor Auto Repair', interior: false }],
  ]);

  for (let cy = 0; cy < 13; cy++) {
    for (let cx = 0; cx < 13; cx++) {
      // Skip outer border chunk margins and harbor water
      if (cx === 0 || cy === 0 || cx === 12 || cy === 12) continue;
      const baseX = cx * 16;
      const baseY = cy * 16;
      const dist = getDistrict(baseX + 8, baseY + 8);
      if (dist === 'harbor' && baseX >= 136 && baseY >= 136) continue;

      // 4 quadrant pads per chunk: [1..5, 1..5], [10..14, 1..5], [1..5, 10..14], [10..14, 10..14]
      const quads = [
        { ox: baseX + 1, oy: baseY + 1 },
        { ox: baseX + 10, oy: baseY + 1 },
        { ox: baseX + 1, oy: baseY + 10 },
        { ox: baseX + 10, oy: baseY + 10 },
      ];

      quads.forEach((q, qIdx) => {
        if (q.ox + 5 >= 135 && q.oy + 5 >= 135 && dist === 'harbor') return;
        const specKey = `${cx},${cy},${qIdx}`;
        const spec = specialSlots.get(specKey);

        // Leave central Downtown spawn plaza open around chunk (3,3) quadrant 1
        if (cx === 3 && cy === 3 && qIdx === 1) {
          for (let y = q.oy; y < q.oy + 5; y++) {
            for (let x = q.ox; x < q.ox + 5; x++) {
              setG(x, y, 13);
            }
          }
          parkedSpots.push({ tx: q.ox + 1, ty: q.oy + 5, angle: 0 });
          return;
        }

        if (spec) {
          const wallGid =
            dist === 'downtown' ? 14 : dist === 'residential' ? 15 : dist === 'industrial' ? 16 : 17;
          placeBuilding(q.ox, q.oy, 5, 4, wallGid, spec.door, spec.role, spec.label, spec.interior);
          return;
        }

        const hash = Math.floor(hash2d(cx * 7 + qIdx, cy * 13 + qIdx) * 100);
        if (dist === 'downtown') {
          if (hash < 80) {
            placeBuilding(q.ox, q.oy, 5, 4, 14, 20, 'generic', 'Downtown Tower');
          } else {
            for (let y = q.oy; y < q.oy + 5; y++) {
              for (let x = q.ox; x < q.ox + 5; x++) setG(x, y, 13);
            }
            setW(q.ox + 2, q.oy + 2, 19);
            parkedSpots.push({ tx: q.ox + 2, ty: q.oy + 4, angle: 0 });
          }
        } else if (dist === 'residential') {
          if (hash < 55) {
            placeBuilding(q.ox + 1, q.oy + 1, 3, 3, 15, 20, 'generic', 'House');
          } else {
            // Park block
            for (let y = q.oy; y < q.oy + 5; y++) {
              for (let x = q.ox; x < q.ox + 5; x++) setG(x, y, 1);
            }
            setW(q.ox + 1, q.oy + 1, 19);
            setW(q.ox + 3, q.oy + 3, 19);
            setW(q.ox + 2, q.oy + 1, 30);
          }
        } else if (dist === 'industrial') {
          if (hash < 55) {
            placeBuilding(q.ox, q.oy, 5, 4, 16, 21, 'generic', 'Warehouse');
          } else {
            // Cargo yard with crates & partial fence
            setW(q.ox + 1, q.oy + 1, 27);
            setW(q.ox + 3, q.oy + 1, 27);
            setW(q.ox + 2, q.oy + 3, 27);
            setW(q.ox, q.oy, 18);
            setW(q.ox + 4, q.oy, 18);
          }
        } else {
          // Harbor land zone
          if (hash < 45) {
            placeBuilding(q.ox, q.oy, 5, 4, 17, 21, 'generic', 'Harbor Depot');
          } else if (hash < 75) {
            setW(q.ox + 2, q.oy + 2, 28); // crane base
            setW(q.ox + 1, q.oy + 3, 27); // crate
          }
        }

        if (hash % 4 === 0) {
          parkedSpots.push({ tx: q.ox + 2, ty: q.oy + 5, angle: 0 });
        }
      });
    }
  }

  // City perimeter fence
  for (let i = 0; i < width; i++) {
    setW(i, 0, 18);
    setW(i, height - 1, 18);
    setW(0, i, 18);
    setW(width - 1, i, 18);
  }

  const spawnTx = 3 * 16 + 11; // 59 (Downtown open plaza)
  const spawnTy = 3 * 16 + 3; // 51

  const cityMapJson = {
    compressionlevel: -1,
    height,
    infinite: false,
    layers: [
      {
        data: ground,
        height,
        id: 1,
        name: 'ground',
        opacity: 1,
        type: 'tilelayer',
        visible: true,
        width,
        x: 0,
        y: 0,
      },
      {
        data: walls,
        height,
        id: 2,
        name: 'walls',
        opacity: 1,
        type: 'tilelayer',
        visible: true,
        width,
        x: 0,
        y: 0,
      },
      {
        draworder: 'topdown',
        id: 3,
        name: 'spawns',
        objects: [
          {
            id: 1,
            name: 'player_spawn',
            type: 'spawn',
            x: spawnTx * 32 + 16,
            y: spawnTy * 32 + 16,
            width: 32,
            height: 32,
          },
        ],
        opacity: 1,
        type: 'objectgroup',
        visible: true,
        x: 0,
        y: 0,
      },
    ],
    nextlayerid: 4,
    nextobjectid: 2,
    orientation: 'orthogonal',
    renderorder: 'right-down',
    tiledversion: '1.11.0',
    tileheight: 32,
    tilesets: [
      {
        columns: 16,
        firstgid: 1,
        image: '../assets/tiles/city_tileset.png',
        imageheight: 128,
        imagewidth: 512,
        margin: 0,
        name: 'city_tileset',
        spacing: 0,
        tilecount: 64,
        tileheight: 32,
        tilewidth: 32,
      },
    ],
    tilewidth: 32,
    type: 'map',
    version: '1.10',
    width,
  };

  fs.writeFileSync(path.join(ROOT, 'maps/city.json'), JSON.stringify(cityMapJson));
  ensureDir(path.join(ROOT, 'data'));
  fs.writeFileSync(
    path.join(ROOT, 'data/city_meta.json'),
    JSON.stringify({
      widthTiles: width,
      heightTiles: height,
      chunkTiles: 16,
      spawnTile: { tx: spawnTx, ty: spawnTy },
      buildings,
      intersections,
      lamps,
      parkedSpots: parkedSpots.slice(0, 40),
    }, null, 2),
  );
}

generateTileset();
generateAtlas();
generateTestMap();
generateCityMap();
synthAudio();
console.log('Generated tileset, sprite atlas, test_map.json, city.json, city_meta.json, and WAV audio files.');
