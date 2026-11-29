import * as THREE from "three";
import { CITIES, ROAD_POINTS, FUEL_STATIONS, getTerrainHeight } from "./myanmar-map.js";

function getCity(id) {
  if (Array.isArray(CITIES)) {
    return CITIES.find((city) => city.id === id);
  }
  return CITIES?.[id];
}

function cityPosition(city) {
  const position = city?.position;
  return {
    x: city?.x ?? position?.x ?? 0,
    z: city?.z ?? position?.z ?? 0,
  };
}

export const ROUTES = [
  {
    id: "yangon-mandalay",
    nameMm: "ရန်ကုန် — မန္တလေး",
    nameEn: "Yangon — Mandalay",
    stops: ["yangon", "bago", "naypyidaw", "mandalay"],
    fare: 8000,
  },
  {
    id: "yangon-bagan",
    nameMm: "ရန်ကုန် — ပုဂံ",
    nameEn: "Yangon — Bagan",
    stops: ["yangon", "pyay", "magway", "bagan"],
    fare: 9000,
  },
  {
    id: "mandalay-taunggyi",
    nameMm: "မန္တလေး — တောင်ကြီး",
    nameEn: "Mandalay — Taunggyi",
    stops: ["mandalay", "taunggyi", "inle"],
    fare: 5000,
  },
  {
    id: "yangon-mawlamyine",
    nameMm: "ရန်ကုန် — မော်လမြိုင်",
    nameEn: "Yangon — Mawlamyine",
    stops: ["yangon", "mawlamyine"],
    fare: 6000,
  },
  {
    id: "mandalay-myitkyina",
    nameMm: "မန္တလေး — မြစ်ကြီးနား",
    nameEn: "Mandalay — Myitkyina",
    stops: ["mandalay", "myitkyina"],
    fare: 12000,
  },
];

const PASSENGER_COLORS = [
  0xff3b30, 0xffcc00, 0x34c759, 0x007aff, 0xaf52de,
  0xff9500, 0x00c7be, 0xff2d55, 0x64d2ff,
];
const SKIN_TONES = [0xc68642, 0xe0ac69, 0x8d5524, 0xf1c27d];

export class PassengerSystem {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.scene.add(this.group);
    this.waiting = [];
  }

  spawnForRoute(route) {
    this.clear();

    for (const cityId of (route?.stops ?? []).slice(1)) {
      const city = getCity(cityId);
      if (!city) continue;

      const center = cityPosition(city);
      const count = 2 + Math.floor(Math.random() * 3);

      for (let i = 0; i < count; i += 1) {
        const angle = Math.random() * Math.PI * 2;
        const radius = Math.sqrt(Math.random()) * 6;
        const x = center.x + Math.cos(angle) * radius;
        const z = center.z + Math.sin(angle) * radius;
        const groundY = getTerrainHeight(x, z);
        const mesh = new THREE.Group();

        const bodyMaterial = new THREE.MeshLambertMaterial({
          color: PASSENGER_COLORS[Math.floor(Math.random() * PASSENGER_COLORS.length)],
        });
        const skinMaterial = new THREE.MeshLambertMaterial({
          color: SKIN_TONES[Math.floor(Math.random() * SKIN_TONES.length)],
        });
        const body = new THREE.Mesh(
          new THREE.CylinderGeometry(0.22, 0.28, 1.05, 6),
          bodyMaterial,
        );
        body.position.y = 0.72;
        body.castShadow = true;
        mesh.add(body);

        const head = new THREE.Mesh(
          new THREE.SphereGeometry(0.22, 8, 6),
          skinMaterial,
        );
        head.position.y = 1.42;
        head.castShadow = true;
        mesh.add(head);

        mesh.position.set(x, groundY, z);
        this.group.add(mesh);
        this.waiting.push({ mesh, city, cityId, x, z, boarded: false });
      }
    }
  }

  update(busX, busZ, busSpeed, onBoard) {
    if (Math.abs(busSpeed) >= 2) return 0;

    let boardedCount = 0;
    for (const passenger of this.waiting) {
      if (passenger.boarded) continue;

      const dx = busX - passenger.x;
      const dz = busZ - passenger.z;
      if (dx * dx + dz * dz > 8 * 8) continue;

      passenger.boarded = true;
      this.group.remove(passenger.mesh);
      onBoard?.(passenger);
      boardedCount += 1;
    }

    this.waiting = this.waiting.filter((passenger) => !passenger.boarded);
    return boardedCount;
  }

  clear() {
    for (const passenger of this.waiting) {
      this.group.remove(passenger.mesh);
      passenger.mesh.traverse((object) => {
        if (!object.isMesh) return;
        object.geometry?.dispose();
        if (Array.isArray(object.material)) {
          object.material.forEach((material) => material.dispose());
        } else {
          object.material?.dispose();
        }
      });
    }
    this.waiting = [];
  }
}

function mapPoint(x, z, width, height) {
  return {
    x: ((x + 200) / 400) * width,
    y: ((z + 200) / 400) * height,
  };
}

function roadPaths(points) {
  if (!Array.isArray(points) || points.length === 0) return [];

  const isPoint = (value) =>
    Array.isArray(value) && value.length >= 2 &&
    typeof value[0] === "number" && typeof value[1] === "number";

  if (points.every(isPoint)) return [points];
  return points.filter(Array.isArray);
}

export function drawMinimap(canvas, bus, route, nextStopIndex, passengers) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#1E3A24";
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = "#245A78";
  ctx.fillRect(0, 0, width * 0.16, height);

  ctx.strokeStyle = "#777";
  ctx.lineWidth = Math.max(1.5, width / 100);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const path of roadPaths(ROAD_POINTS)) {
    ctx.beginPath();
    let started = false;
    for (const point of path) {
      let x;
      let z;
      if (Array.isArray(point)) {
        [x, z] = point;
      } else if (point && typeof point === "object") {
        x = point.x;
        z = point.z;
      }
      if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
      const mapped = mapPoint(x, z, width, height);
      if (!started) {
        ctx.moveTo(mapped.x, mapped.y);
        started = true;
      } else {
        ctx.lineTo(mapped.x, mapped.y);
      }
    }
    if (started) ctx.stroke();
  }

  const cities = Array.isArray(CITIES) ? CITIES : Object.values(CITIES ?? {});
  ctx.font = `${Math.max(8, width / 20)}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const city of cities) {
    const pos = cityPosition(city);
    const point = mapPoint(pos.x, pos.z, width, height);
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(point.x, point.y, Math.max(2, width / 65), 0, Math.PI * 2);
    ctx.fill();
    const initial = (city.nameEn ?? city.name ?? city.id ?? "?").charAt(0);
    ctx.fillText(initial.toUpperCase(), point.x, point.y - width / 18);
  }

  const routeCities = (route?.stops ?? []).map(getCity).filter(Boolean);
  if (routeCities.length) {
    ctx.strokeStyle = "#ffd60a";
    ctx.lineWidth = Math.max(2, width / 55);
    ctx.beginPath();
    routeCities.forEach((city, index) => {
      const pos = cityPosition(city);
      const point = mapPoint(pos.x, pos.z, width, height);
      if (index === 0) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
    });
    ctx.stroke();

    routeCities.forEach((city, index) => {
      const pos = cityPosition(city);
      const point = mapPoint(pos.x, pos.z, width, height);
      ctx.fillStyle = "#ffd60a";
      ctx.beginPath();
      ctx.arc(point.x, point.y, Math.max(3, width / 45), 0, Math.PI * 2);
      ctx.fill();

      if (index === nextStopIndex) {
        const pulse = 0.65 + 0.35 * Math.sin(Date.now() / 180);
        ctx.fillStyle = `rgba(255, 59, 48, ${pulse})`;
        ctx.beginPath();
        ctx.arc(point.x, point.y, Math.max(5, width / 24), 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  for (const station of FUEL_STATIONS ?? []) {
    const point = mapPoint(station.x, station.z, width, height);
    const size = Math.max(3, width / 40);
    ctx.fillStyle = "#4cd964";
    ctx.fillRect(point.x - size / 2, point.y - size / 2, size, size);
  }

  const busX = bus?.position?.x ?? bus?.x ?? 0;
  const busZ = bus?.position?.z ?? bus?.z ?? 0;
  const busPoint = mapPoint(busX, busZ, width, height);
  const heading = bus?.heading ?? 0;
  const size = Math.max(6, width / 18);
  ctx.save();
  ctx.translate(busPoint.x, busPoint.y);
  ctx.rotate(heading);
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.moveTo(0, -size / 2);
  ctx.lineTo(size * 0.38, size / 2);
  ctx.lineTo(-size * 0.38, size / 2);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function nearestFuelStation(x, z) {
  let nearest = null;
  let distance = Infinity;

  for (const station of FUEL_STATIONS ?? []) {
    const currentDistance = Math.hypot(x - station.x, z - station.z);
    if (currentDistance < distance) {
      nearest = station;
      distance = currentDistance;
    }
  }

  return nearest ? { ...nearest, distance } : null;
}

export const FUEL = {
  capacity: 100,
  drainPerUnit: 0.06,
  refillRate: 25,
};
