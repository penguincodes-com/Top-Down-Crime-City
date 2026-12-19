import type { DistrictId } from "../entities/types.ts";
import type {
  BuildingInfo,
  BuildingRole,
  CityMetadata,
  IntersectionMeta,
  LampMeta,
  ParkedSpotMeta,
} from "./CityMeta.ts";
import { createWorldGrid, type WorldGrid } from "./WorldGrid.ts";

export interface GeneratedCity {
  grid: WorldGrid;
  meta: CityMetadata;
}

function hash2d(x: number, y: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/**
 * Generates an expansive 512x512 tile (32x32 chunks = 1,024 chunks, 16,384x16,384 px)
 * open-world 4-district city with multi-story heights, grand boulevards, parks,
 * industrial container yards, and harbor piers & bridges.
 */
export function generateBroadCity(size = 512): GeneratedCity {
  const chunkTiles = 16;
  const chunks = Math.floor(size / chunkTiles); // 32
  const half = Math.floor(size / 2); // 256
  const bayStart = 320; // Harbor water starts at tx >= 320, ty >= 320

  const total = size * size;
  const ground = new Uint16Array(total);
  const walls = new Uint16Array(total);
  const heights = new Uint8Array(total);

  const buildings: BuildingInfo[] = [];
  const lamps: LampMeta[] = [];
  const intersections: IntersectionMeta[] = [];
  const parkedSpots: ParkedSpotMeta[] = [];

  const idx = (x: number, y: number) => y * size + x;
  const setG = (x: number, y: number, gid: number) => {
    if (x >= 0 && y >= 0 && x < size && y < size) ground[idx(x, y)] = gid;
  };
  const setW = (x: number, y: number, gid: number, stories = 0) => {
    if (x >= 0 && y >= 0 && x < size && y < size) {
      const i = idx(x, y);
      walls[i] = gid;
      heights[i] = stories;
    }
  };

  const getDistrict = (tx: number, ty: number): DistrictId => {
    if (tx < half && ty < half) return "downtown";
    if (tx >= half && ty < half) return "residential";
    if (tx < half && ty >= half) return "industrial";
    return "harbor";
  };

  // 1. Base ground terrain per district
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dist = getDistrict(x, y);
      if (dist === "residential") {
        ground[idx(x, y)] = 1; // grass
      } else if (dist === "industrial" || dist === "harbor") {
        ground[idx(x, y)] = 12; // cargo pad concrete
      } else {
        ground[idx(x, y)] = 2; // downtown sidewalk
      }
    }
  }

  // 2. Expansive Harbor Bay water (SE corner) + shoreline + wooden piers
  for (let y = bayStart; y < size - 1; y++) {
    for (let x = bayStart; x < size - 1; x++) {
      setG(x, y, 9);
      setW(x, y, 9, 0);
    }
  }
  for (let x = bayStart - 1; x < size - 1; x++) {
    setG(x, bayStart - 1, 2);
    setW(x, bayStart - 1, 0, 0);
  }
  for (let y = bayStart - 1; y < size - 1; y++) {
    setG(bayStart - 1, y, 2);
    setW(bayStart - 1, y, 0, 0);
  }

  // Wooden harbor piers jutting deep into bay
  for (const px of [342, 374, 422, 466]) {
    for (let y = bayStart; y <= bayStart + 36; y++) {
      for (let dx = 0; dx < 3; dx++) {
        setG(px + dx, y, 10);
        setW(px + dx, y, 0, 0);
      }
    }
  }

  // 3. Arterial 2-lane roads every 16 tiles (local 7..8) + Grand Bridges over Harbor Bay
  const isRoadRow = (y: number) =>
    y >= 6 && y <= size - 8 && y % 16 >= 7 && y % 16 <= 8;
  const isRoadCol = (x: number) =>
    x >= 6 && x <= size - 8 && x % 16 >= 7 && x % 16 <= 8;
  const bridgeCols = new Set([359, 360, 407, 408, 455, 456]);
  const bridgeRows = new Set([359, 360, 407, 408, 455, 456]);

  for (let y = 0; y < size; y++) {
    const roadH = isRoadRow(y);
    for (let x = 0; x < size; x++) {
      const roadV = isRoadCol(x);
      const inBay = x >= bayStart && y >= bayStart;
      if (inBay) {
        if (
          (bridgeCols.has(x) && y < size - 24) ||
          (bridgeRows.has(y) && x < size - 24)
        ) {
          setG(x, y, 11);
          setW(x, y, 0, 0);
        }
        continue;
      }
      if (roadH && roadV) {
        setG(x, y, 6);
      } else if (roadH) {
        setG(x, y, 4);
      } else if (roadV) {
        setG(x, y, 5);
      }
    }
  }

  // 4. Sidewalks, crosswalks, traffic lights & street lamps
  for (let cy = 0; cy < chunks; cy++) {
    for (let cx = 0; cx < chunks; cx++) {
      const ix = cx * 16 + 7;
      const iy = cy * 16 + 7;
      const inBay = ix >= bayStart && iy >= bayStart;

      for (let d = 0; d < 16; d++) {
        const gx = cx * 16 + d;
        const gy = cy * 16 + d;
        if (!(gx >= bayStart && iy >= bayStart)) {
          if (ground[idx(gx, iy - 1)] !== 5 && ground[idx(gx, iy - 1)] !== 6)
            setG(gx, iy - 1, 2);
          if (ground[idx(gx, iy + 2)] !== 5 && ground[idx(gx, iy + 2)] !== 6)
            setG(gx, iy + 2, 2);
        }
        if (!(ix >= bayStart && gy >= bayStart)) {
          if (ground[idx(ix - 1, gy)] !== 4 && ground[idx(ix - 1, gy)] !== 6)
            setG(ix - 1, gy, 2);
          if (ground[idx(ix + 2, gy)] !== 4 && ground[idx(ix + 2, gy)] !== 6)
            setG(ix + 2, gy, 2);
        }
      }

      if (!inBay) {
        setG(ix - 1, iy, 7);
        setG(ix - 1, iy + 1, 7);
        setG(ix + 2, iy, 7);
        setG(ix + 2, iy + 1, 7);
        setG(ix, iy - 1, 8);
        setG(ix + 1, iy - 1, 8);
        setG(ix, iy + 2, 8);
        setG(ix + 1, iy + 2, 8);

        setG(ix - 1, iy - 1, 26);
        intersections.push({ id: `int_${cx}_${cy}`, tx: ix, ty: iy });

        setG(ix + 2, iy + 2, 25);
        lamps.push({ tx: ix + 2, ty: iy + 2 });
        if ((cx + cy) % 2 === 0) {
          lamps.push({ tx: ix - 1, ty: iy + 2 });
        }
      }
    }
  }

  // 5. Buildings, parks, cargo yards & landmark facilities
  let bId = 1;
  const placeBuilding = (
    tx: number,
    ty: number,
    w: number,
    h: number,
    wallGid: number,
    doorGid: number,
    role: BuildingRole,
    label: string,
    stories: number,
    interiorFlag = false,
  ) => {
    const dist = getDistrict(tx, ty);
    for (let y = ty; y < ty + h; y++) {
      for (let x = tx; x < tx + w; x++) {
        setG(x, y, 2);
        setW(x, y, wallGid, stories);
      }
    }
    const doorX = tx + Math.floor(w / 2);
    const doorY = ty + h - 1;
    setW(doorX, doorY, 0, 0);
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

  const specialSlots = new Map<
    string,
    {
      role: BuildingRole;
      door: number;
      label: string;
      interior: boolean;
      stories: number;
    }
  >([
    [
      "3,3,0",
      {
        role: "shop_weapons",
        door: 20,
        label: "Ammu-Nation Downtown",
        interior: true,
        stories: 3,
      },
    ],
    [
      "4,2,1",
      {
        role: "police_precinct",
        door: 24,
        label: "Central Police Precinct",
        interior: true,
        stories: 5,
      },
    ],
    [
      "5,4,0",
      {
        role: "hospital",
        door: 23,
        label: "Mercy General Hospital",
        interior: true,
        stories: 6,
      },
    ],
    [
      "2,4,2",
      {
        role: "garage",
        door: 21,
        label: "Downtown Lockup Garage",
        interior: false,
        stories: 2,
      },
    ],
    [
      "10,10,0",
      {
        role: "hospital",
        door: 23,
        label: "Midtown Medical Center",
        interior: true,
        stories: 5,
      },
    ],
    [
      "12,11,1",
      {
        role: "shop_weapons",
        door: 20,
        label: "Ammu-Nation Midtown",
        interior: true,
        stories: 3,
      },
    ],
    [
      "18,4,0",
      {
        role: "shop_clothing",
        door: 20,
        label: "SubUrban Threads",
        interior: true,
        stories: 2,
      },
    ],
    [
      "20,5,1",
      {
        role: "garage",
        door: 21,
        label: "Residential Garage",
        interior: false,
        stories: 2,
      },
    ],
    [
      "24,8,0",
      {
        role: "hospital",
        door: 23,
        label: "Northside Clinic",
        interior: true,
        stories: 3,
      },
    ],
    [
      "3,17,0",
      {
        role: "chop_shop",
        door: 22,
        label: "Docks Chop Shop",
        interior: false,
        stories: 3,
      },
    ],
    [
      "5,18,1",
      {
        role: "shop_repair",
        door: 21,
        label: "Pay & Spray Industrial",
        interior: false,
        stories: 3,
      },
    ],
    [
      "10,22,0",
      {
        role: "police_precinct",
        door: 24,
        label: "Southside Precinct",
        interior: true,
        stories: 4,
      },
    ],
    [
      "18,17,0",
      {
        role: "shop_repair",
        door: 21,
        label: "Harbor Auto Repair",
        interior: false,
        stories: 3,
      },
    ],
    [
      "19,19,2",
      {
        role: "garage",
        door: 21,
        label: "Harbor Lockup Garage",
        interior: false,
        stories: 2,
      },
    ],
  ]);

  for (let cy = 0; cy < chunks; cy++) {
    for (let cx = 0; cx < chunks; cx++) {
      if (cx === 0 || cy === 0 || cx === chunks - 1 || cy === chunks - 1)
        continue;
      const baseX = cx * 16;
      const baseY = cy * 16;
      const dist = getDistrict(baseX + 8, baseY + 8);
      if (dist === "harbor" && baseX >= bayStart && baseY >= bayStart) continue;

      // Grand Central Park in Downtown (chunks 7..8, 7..8)
      if (cx >= 7 && cx <= 8 && cy >= 7 && cy <= 8) {
        for (let y = baseY; y < baseY + 16; y++) {
          for (let x = baseX; x < baseX + 16; x++) {
            if (!isRoadRow(y) && !isRoadCol(x)) {
              setG(x, y, 1);
            }
          }
        }
        setW(baseX + 3, baseY + 3, 19, 2);
        setW(baseX + 12, baseY + 3, 19, 2);
        setW(baseX + 3, baseY + 12, 19, 2);
        setW(baseX + 12, baseY + 12, 30, 1);
        continue;
      }

      const quads = [
        { ox: baseX + 1, oy: baseY + 1 },
        { ox: baseX + 10, oy: baseY + 1 },
        { ox: baseX + 1, oy: baseY + 10 },
        { ox: baseX + 10, oy: baseY + 10 },
      ];

      quads.forEach((q, qIdx) => {
        if (
          q.ox + 5 >= bayStart - 1 &&
          q.oy + 5 >= bayStart - 1 &&
          dist === "harbor"
        )
          return;
        const spec = specialSlots.get(`${cx},${cy},${qIdx}`);

        // Spawn plaza in Downtown (3,3,1)
        if (cx === 3 && cy === 3 && qIdx === 1) {
          for (let y = q.oy; y < q.oy + 5; y++) {
            for (let x = q.ox; x < q.ox + 5; x++) setG(x, y, 13);
          }
          parkedSpots.push({ tx: q.ox + 1, ty: q.oy + 5, angle: 0 });
          return;
        }

        if (spec) {
          const wallGid =
            dist === "downtown"
              ? 14
              : dist === "residential"
                ? 15
                : dist === "industrial"
                  ? 16
                  : 17;
          placeBuilding(
            q.ox,
            q.oy,
            5,
            4,
            wallGid,
            spec.door,
            spec.role,
            spec.label,
            spec.stories,
            spec.interior,
          );
          return;
        }

        const h = hash2d(cx * 17 + qIdx * 3, cy * 31 + qIdx * 7);
        const hInt = Math.floor(h * 100);
        if (dist === "downtown") {
          if (hInt < 82) {
            const stories = 5 + (hInt % 10); // 5..14 stories tall skyscrapers!
            placeBuilding(
              q.ox,
              q.oy,
              5,
              4,
              14,
              20,
              "generic",
              "Downtown Tower",
              stories,
            );
          } else {
            for (let y = q.oy; y < q.oy + 5; y++) {
              for (let x = q.ox; x < q.ox + 5; x++) setG(x, y, 13);
            }
            setW(q.ox + 2, q.oy + 2, 19, 2);
            parkedSpots.push({ tx: q.ox + 2, ty: q.oy + 4, angle: 0 });
          }
        } else if (dist === "residential") {
          if (hInt < 58) {
            const stories = 1 + (hInt % 2);
            placeBuilding(
              q.ox + 1,
              q.oy + 1,
              3,
              3,
              15,
              20,
              "generic",
              "House",
              stories,
            );
          } else {
            for (let y = q.oy; y < q.oy + 5; y++) {
              for (let x = q.ox; x < q.ox + 5; x++) setG(x, y, 1);
            }
            setW(q.ox + 1, q.oy + 1, 19, 2);
            setW(q.ox + 3, q.oy + 3, 19, 2);
            setW(q.ox + 2, q.oy + 1, 30, 1);
          }
        } else if (dist === "industrial") {
          if (hInt < 56) {
            const stories = 3 + (hInt % 3);
            placeBuilding(
              q.ox,
              q.oy,
              5,
              4,
              16,
              21,
              "generic",
              "Warehouse",
              stories,
            );
          } else {
            setW(q.ox + 1, q.oy + 1, 27, 2);
            setW(q.ox + 3, q.oy + 1, 27, 1);
            setW(q.ox + 2, q.oy + 3, 27, 2);
            setW(q.ox, q.oy, 18, 1);
            setW(q.ox + 4, q.oy, 18, 1);
          }
        } else {
          if (hInt < 46) {
            placeBuilding(
              q.ox,
              q.oy,
              5,
              4,
              17,
              21,
              "generic",
              "Harbor Depot",
              3,
            );
          } else if (hInt < 78) {
            setW(q.ox + 2, q.oy + 2, 28, 6);
            setW(q.ox + 1, q.oy + 3, 27, 2);
          }
        }

        if (hInt % 5 === 0 && parkedSpots.length < 160) {
          parkedSpots.push({ tx: q.ox + 2, ty: q.oy + 5, angle: 0 });
        }
      });
    }
  }

  // City perimeter fence
  for (let i = 0; i < size; i++) {
    setW(i, 0, 18, 1);
    setW(i, size - 1, 18, 1);
    setW(0, i, 18, 1);
    setW(size - 1, i, 18, 1);
  }

  const spawnTx = 3 * 16 + 11; // 59
  const spawnTy = 3 * 16 + 3; // 51

  const spawns = [
    {
      id: 1,
      name: "player_spawn",
      type: "spawn",
      x: spawnTx * 32 + 16,
      y: spawnTy * 32 + 16,
      width: 32,
      height: 32,
    },
  ];

  const grid = createWorldGrid(
    size,
    size,
    ground,
    walls,
    spawns,
    getDistrict,
    heights,
  );

  const meta: CityMetadata = {
    widthTiles: size,
    heightTiles: size,
    chunkTiles,
    spawnTile: { tx: spawnTx, ty: spawnTy },
    buildings,
    intersections,
    lamps,
    parkedSpots,
  };

  return { grid, meta };
}
