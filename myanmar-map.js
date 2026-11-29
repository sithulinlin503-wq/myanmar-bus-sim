import * as THREE from "three";

export const WORLD_SIZE = 400;

export function latLonToMap(lat, lon) {
  return {
    x: ((lon - 92.0) / (98.5 - 92.0)) * WORLD_SIZE - WORLD_SIZE / 2,
    z: WORLD_SIZE / 2 - ((lat - 15.5) / (28.5 - 15.5)) * WORLD_SIZE
  };
}

const CITY_DATA = [
  ["yangon", 16.80, 96.15, "ရန်ကုန်", "Yangon"],
  ["bago", 17.34, 96.48, "ပဲခူး", "Bago"],
  ["naypyidaw", 19.75, 96.13, "နေပြည်တော်", "Naypyidaw"],
  ["mandalay", 21.97, 96.08, "မန္တလေး", "Mandalay"],
  ["bagan", 21.17, 94.86, "ပုဂံ", "Bagan"],
  ["magway", 20.15, 94.92, "မကွေး", "Magway"],
  ["taunggyi", 20.79, 97.04, "တောင်ကြီး", "Taunggyi"],
  ["inle", 20.55, 96.92, "အင်းလေး", "Inle Lake"],
  ["mawlamyine", 16.49, 97.63, "မော်လမြိုင်", "Mawlamyine"],
  ["pyay", 18.82, 95.22, "ပြည်", "Pyay"],
  ["sittwe", 20.14, 92.90, "စစ်တွေ", "Sittwe"],
  ["myitkyina", 25.38, 97.40, "မြစ်ကြီးနား", "Myitkyina"]
];

export const CITIES = CITY_DATA.map(([id, lat, lon, mm, en]) => ({
  id,
  lat,
  lon,
  ...latLonToMap(lat, lon),
  mm,
  en
}));

export const ROADS = [
  ["yangon", "bago", "naypyidaw", "mandalay"],
  ["mandalay", "bagan"],
  ["bagan", "magway"],
  ["magway", "pyay"],
  ["pyay", "yangon"],
  ["mandalay", "taunggyi"],
  ["taunggyi", "inle"],
  ["yangon", "mawlamyine"],
  ["mandalay", "myitkyina"],
  ["pyay", "sittwe"],
  ["naypyidaw", "taunggyi"]
];

const cityById = new Map(CITIES.map(city => [city.id, city]));

function curveRoad(ids, roadIndex) {
  const points = ids.map(id => {
    const city = cityById.get(id);
    return { x: city.x, z: city.z };
  });
  const curved = [points[0]];

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const length = Math.hypot(dx, dz) || 1;
    const perpendicular = { x: -dz / length, z: dx / length };
    const segments = 1 + ((roadIndex + i) % 2);
    for (let j = 1; j <= segments; j++) {
      const t = j / (segments + 1);
      const offset = (3 + ((roadIndex * 7 + i * 3 + j * 5) % 6)) *
        ((roadIndex + i) % 2 === 0 ? 1 : -1);
      curved.push({
        x: a.x + dx * t + perpendicular.x * offset,
        z: a.z + dz * t + perpendicular.z * offset
      });
    }
    curved.push(b);
  }
  return curved;
}

export const ROAD_POINTS = ROADS.map(curveRoad);

export const FUEL_STATIONS = CITIES.map(city => ({ x: city.x + 12, z: city.z + 8 }));

function smoothstep(a, b, t) {
  const v = THREE.MathUtils.clamp((t - a) / (b - a), 0, 1);
  return v * v * (3 - 2 * v);
}

export function getTerrainHeight(x, z) {
  let height = 0;

  const shanBlend = smoothstep(45, 85, x);
  const shan = 14 * Math.sin(x * 0.05) * Math.cos(z * 0.04) + 10;
  height += shanBlend * Math.max(0, shan);

  const yomaBlend = 1 - smoothstep(-175, -125, x);
  const ridge = 22 * Math.max(0, 0.65 + 0.35 * Math.sin(z * 0.055) + 0.15 * Math.cos(z * 0.12));
  height += yomaBlend * ridge;

  const dryBlend = smoothstep(-80, -35, x) * (1 - smoothstep(35, 75, x)) *
    smoothstep(-80, -35, z) * (1 - smoothstep(95, 135, z));
  height = height * (1 - dryBlend) + (0.6 + 0.5 * Math.sin(x * 0.07) * Math.cos(z * 0.06)) * dryBlend;

  const deltaBlend = smoothstep(125, 165, z);
  height *= 1 - deltaBlend;

  const seaBlend = Math.max(
    1 - smoothstep(-180, -160, x),
    (1 - smoothstep(175, 195, z)) * (1 - smoothstep(-55, -25, x))
  );
  height = height * (1 - seaBlend) - 6 * seaBlend;
  return height;
}

function hashString(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function makeRibbon(points, width, color) {
  const positions = [];
  const indices = [];
  for (let i = 0; i < points.length; i++) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const length = Math.hypot(dx, dz) || 1;
    const ox = (-dz / length) * width / 2;
    const oz = (dx / length) * width / 2;
    positions.push(points[i].x + ox, 0, points[i].z + oz);
    positions.push(points[i].x - ox, 0, points[i].z - oz);
    if (i < points.length - 1) {
      const k = i * 2;
      indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = new THREE.MeshLambertMaterial({
    color,
    side: THREE.DoubleSide
  });
  return new THREE.Mesh(geometry, material);
}

function distanceToSegmentSquared(p, a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lengthSq = dx * dx + dz * dz;
  const t = lengthSq ? THREE.MathUtils.clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / lengthSq, 0, 1) : 0;
  const px = a.x + t * dx;
  const pz = a.z + t * dz;
  return (p.x - px) ** 2 + (p.z - pz) ** 2;
}

function isNearRoadOrCity(point, radius) {
  const radiusSq = radius * radius;
  for (const city of CITIES) {
    if ((point.x - city.x) ** 2 + (point.z - city.z) ** 2 < radiusSq) return true;
  }
  for (const line of ROAD_POINTS) {
    for (let i = 0; i < line.length - 1; i++) {
      if (distanceToSegmentSquared(point, line[i], line[i + 1]) < radiusSq) return true;
    }
  }
  return false;
}

function makeTextSprite(text) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const context = canvas.getContext("2d");
  context.fillStyle = "rgba(35, 40, 35, 0.88)";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = "#e8d8a4";
  context.lineWidth = 8;
  context.strokeRect(4, 4, canvas.width - 8, canvas.height - 8);
  context.fillStyle = "#fff4d0";
  context.font = "bold 64px sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(text, canvas.width / 2, canvas.height / 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthWrite: false
  }));
  sprite.scale.set(9, 3, 1);
  return sprite;
}

function addBox(group, x, y, z, sx, sy, sz, color) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(sx, sy, sz),
    new THREE.MeshLambertMaterial({ color })
  );
  mesh.position.set(x, y + sy / 2, z);
  group.add(mesh);
  return mesh;
}

function addLandmarks(group) {
  const yangon = cityById.get("yangon");
  const base = new THREE.Mesh(new THREE.CylinderGeometry(5, 7, 2, 8), new THREE.MeshLambertMaterial({ color: 0xb99a55 }));
  base.position.set(yangon.x + 30, 1.3, yangon.z + 22);
  group.add(base);
  const pagoda = new THREE.Mesh(new THREE.ConeGeometry(4.5, 15, 9), new THREE.MeshLambertMaterial({ color: 0xe8b800 }));
  pagoda.position.set(yangon.x + 30, 9.5, yangon.z + 22);
  group.add(pagoda);

  const mandalay = cityById.get("mandalay");
  const hill = new THREE.Mesh(new THREE.ConeGeometry(8, 14, 8), new THREE.MeshLambertMaterial({ color: 0x806044 }));
  hill.position.set(mandalay.x - 28, 7, mandalay.z - 18);
  group.add(hill);
  const hillStupa = new THREE.Mesh(new THREE.ConeGeometry(1.4, 3, 8), new THREE.MeshLambertMaterial({ color: 0xf1eee1 }));
  hillStupa.position.set(mandalay.x - 28, 15.5, mandalay.z - 18);
  group.add(hillStupa);
  addBox(group, mandalay.x + 18, 0.2, mandalay.z + 6, 30, 0.7, 2, 0x795537);
  addBox(group, mandalay.x + 18, 0.15, mandalay.z + 9, 32, 0.12, 8, 0x3a8fd0);

  const bagan = cityById.get("bagan");
  const rng = seeded(0xb46a);
  for (let i = 0; i < 5; i++) {
    const x = bagan.x + (rng() - 0.5) * 20;
    const z = bagan.z + (rng() - 0.5) * 20;
    const templeBase = new THREE.Mesh(new THREE.BoxGeometry(2.5, 2, 2.5), new THREE.MeshLambertMaterial({ color: 0xc98a5a }));
    templeBase.position.set(x, 1.2, z);
    group.add(templeBase);
    const temple = new THREE.Mesh(new THREE.ConeGeometry(1.6, 4, 7), new THREE.MeshLambertMaterial({ color: 0xc98a5a }));
    temple.position.set(x, 4.2, z);
    group.add(temple);
  }

  const inle = cityById.get("inle");
  const lake = new THREE.Mesh(new THREE.CircleGeometry(14, 24), new THREE.MeshLambertMaterial({ color: 0x3a8fd0 }));
  lake.rotation.x = -Math.PI / 2;
  lake.position.set(inle.x, 0.32, inle.z);
  group.add(lake);
  for (let i = 0; i < 3; i++) {
    const x = inle.x - 5 + i * 5;
    addBox(group, x, 0.4, inle.z + 2, 0.25, 2, 0.25, 0x795537);
    addBox(group, x, 2.4, inle.z + 2, 3, 2, 2.5, 0xa98154);
  }

  const sittwe = cityById.get("sittwe");
  addBox(group, sittwe.x - 7, 0.08, sittwe.z + 15, 22, 0.12, 5, 0xd8c58d);
}

export function buildTerrain(scene) {
  const terrainGeometry = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, 120, 120);
  terrainGeometry.rotateX(-Math.PI / 2);
  const positions = terrainGeometry.attributes.position;
  const colors = [];
  const plains = new THREE.Color("#6FA85C");
  const seaFloor = new THREE.Color("#C2A878");
  const dry = new THREE.Color("#B8A05A");
  const mountain = new THREE.Color("#5A7A4A");
  const highMountain = new THREE.Color("#8A8A8A");
  const color = new THREE.Color();

  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const z = positions.getZ(i);
    const h = getTerrainHeight(x, z);
    positions.setY(i, h);
    if (h < 0) color.copy(seaFloor);
    else if (x > -60 && x < 60 && z > -60 && z < 120) color.copy(dry);
    else if (h > 24) color.copy(highMountain);
    else if (h > 12) color.copy(mountain);
    else color.copy(plains);
    const variation = 0.965 + ((Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1) * 0.035;
    color.multiplyScalar(variation);
    colors.push(color.r, color.g, color.b);
  }
  terrainGeometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  terrainGeometry.computeVertexNormals();
  const terrain = new THREE.Mesh(terrainGeometry, new THREE.MeshLambertMaterial({ vertexColors: true }));
  terrain.name = "Myanmar Terrain";
  scene.add(terrain);

  const sea = new THREE.Mesh(
    new THREE.PlaneGeometry(600, 600),
    new THREE.MeshLambertMaterial({ color: 0x2e7fc2, transparent: true, opacity: 0.9, depthWrite: false })
  );
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(-200, -1.5, 0);
  scene.add(sea);

  const roadsGroup = new THREE.Group();
  roadsGroup.name = "Roads";
  scene.add(roadsGroup);

  const riverLines = [
    [{ x: -10, z: -190 }, { x: 0, z: -135 }, { x: cityById.get("myitkyina").x - 5, z: cityById.get("myitkyina").z + 16 },
      { x: cityById.get("mandalay").x - 4, z: cityById.get("mandalay").z + 10 },
      { x: cityById.get("bagan").x - 5, z: cityById.get("bagan").z + 7 },
      { x: cityById.get("pyay").x - 10, z: cityById.get("pyay").z + 10 }, { x: -60, z: 190 }],
    [{ x: 120, z: -190 }, { x: 130, z: -120 }, { x: 140, z: -40 }, { x: 150, z: 50 }, { x: 150, z: 150 }],
    [{ x: 40, z: -120 }, { x: 37, z: -50 }, { x: 34, z: 30 }, { x: 30, z: 100 }, { x: 30, z: 150 }]
  ];

  const riversGroup = new THREE.Group();
  riversGroup.name = "Rivers";
  for (const river of riverLines) {
    const mesh = makeRibbon(river, 5, 0x3a8fd0);
    mesh.position.y = 0.4;
    riversGroup.add(mesh);
  }
  scene.add(riversGroup);

  ROAD_POINTS.forEach(line => {
    const road = makeRibbon(line, 3.2, 0x3a3a3a);
    road.position.y = 0.35;
    roadsGroup.add(road);

    let distance = 0;
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i];
      const b = line[i + 1];
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      const steps = Math.floor(length / 6);
      for (let s = 0; s < steps; s++) {
        const t = (s + 0.5) * 6 / length;
        const mark = new THREE.Mesh(
          new THREE.BoxGeometry(1.8, 0.08, 0.22),
          new THREE.MeshLambertMaterial({ color: 0xffffff })
        );
        mark.position.set(a.x + (b.x - a.x) * t, 0.45, a.z + (b.z - a.z) * t);
        mark.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
        roadsGroup.add(mark);
      }
      distance += length;
    }
  });

  const citiesGroup = new THREE.Group();
  citiesGroup.name = "Cities";
  scene.add(citiesGroup);

  const buildingColors = [0xb9a889, 0x9caa9a, 0xc2b5a0, 0x8e9a91, 0xb89b7d];
  for (const city of CITIES) {
    const pad = new THREE.Mesh(
      new THREE.CircleGeometry(10, 20),
      new THREE.MeshLambertMaterial({ color: 0xd8d8d8 })
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(city.x, 0.3, city.z);
    citiesGroup.add(pad);

    const rng = seeded(hashString(city.id));
    const count = 6 + Math.floor(rng() * 7);
    for (let i = 0; i < count; i++) {
      const angle = rng() * Math.PI * 2;
      const radius = 3 + rng() * 6;
      const width = 1.8 + rng() * 2.2;
      const depth = 1.8 + rng() * 2.2;
      const height = 2 + rng() * 6;
      const building = new THREE.Mesh(
        new THREE.BoxGeometry(width, height, depth),
        new THREE.MeshLambertMaterial({ color: buildingColors[Math.floor(rng() * buildingColors.length)] })
      );
      building.position.set(city.x + Math.cos(angle) * radius, 0.3 + height / 2, city.z + Math.sin(angle) * radius);
      citiesGroup.add(building);
    }

    const sign = makeTextSprite(city.mm);
    sign.position.set(city.x, 15, city.z);
    citiesGroup.add(sign);

    addBox(citiesGroup, city.x + 12, 0.3, city.z + 8, 3, 2.2, 3, 0x43874a);
    addBox(citiesGroup, city.x + 12, 2.5, city.z + 8, 0.25, 2.2, 0.25, 0xdddddd);
    addBox(citiesGroup, city.x + 12, 4.7, city.z + 8, 2.4, 1.3, 0.3, 0x3c9a48);
  }

  addLandmarks(citiesGroup);

  const treePositions = [];
  const treeRng = seeded(0x4d595f);
  let attempts = 0;
  while (treePositions.length < 400 && attempts < 12000) {
    attempts++;
    const x = -198 + treeRng() * 396;
    const z = -198 + treeRng() * 396;
    const height = getTerrainHeight(x, z);
    const point = { x, z };
    if (height < 1 || height > 12 || isNearRoadOrCity(point, 8)) continue;
    treePositions.push({ x, z, y: height, scale: 0.7 + treeRng() * 0.8 });
  }

  const trunkGeometry = new THREE.CylinderGeometry(0.16, 0.22, 1.6, 5);
  const canopyGeometry = new THREE.ConeGeometry(1, 3, 6);
  const trunkMesh = new THREE.InstancedMesh(trunkGeometry, new THREE.MeshLambertMaterial({ color: 0x70523a }), treePositions.length);
  const canopyMesh = new THREE.InstancedMesh(canopyGeometry, new THREE.MeshLambertMaterial({ color: 0x397b3b }), treePositions.length);
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < treePositions.length; i++) {
    const tree = treePositions[i];
    const scale = tree.scale;
    matrix.makeScale(scale, scale, scale);
    matrix.setPosition(tree.x, tree.y + 0.8 * scale, tree.z);
    trunkMesh.setMatrixAt(i, matrix);
    matrix.makeScale(scale, scale, scale);
    matrix.setPosition(tree.x, tree.y + 2.7 * scale, tree.z);
    canopyMesh.setMatrixAt(i, matrix);
  }
  trunkMesh.instanceMatrix.needsUpdate = true;
  canopyMesh.instanceMatrix.needsUpdate = true;
  const treesGroup = new THREE.Group();
  treesGroup.name = "Trees";
  treesGroup.add(trunkMesh, canopyMesh);
  scene.add(treesGroup);

  return { terrain, sea, roadsGroup, citiesGroup };
}
