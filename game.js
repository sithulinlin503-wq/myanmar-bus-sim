import * as THREE from "three";
import { buildTerrain, CITIES, ROADS, ROAD_POINTS, getTerrainHeight } from "./myanmar-map.js";
import { Bus, nearestCity } from "./bus.js";
import { ROUTES, PassengerSystem, drawMinimap, nearestFuelStation, FUEL } from "./routes.js";

let renderer, scene, camera, world, bus, pax;
let state = "loading";
let currentRoute = null;
let money = 0;
let onboard = 0;
let fuel = FUEL.capacity;
let nextStopIndex = -1;
let routeStartTime = 0;
let heading = 0;
let camMode = "chase";
let lastPos = new THREE.Vector3();
let lastMinimap = 0;
let lastRefuelToast = 0;
let toastTimeout = null;
let reverseSince = null;
let engineOscillator = null;
let engineGain = null;
let audioContext = null;
let clock;
let steerLeftTouch = false;
let steerRightTouch = false;
let keyboard = { throttle: false, brake: false, left: false, right: false };
let heldTouch = new Set();

const input = { steer: 0, throttle: 0, brake: 0, reverse: false };

function show(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove("hidden");
}

function hide(id) {
  const el = document.getElementById(id);
  if (el) el.classList.add("hidden");
}

function cityById(id) {
  return CITIES.find((c) => c.id === id);
}

// Spawn the bus ON the road, a few units out of the departure city toward the next stop.
function spawnOnRoad(fromId, toId, dist) {
  for (let i = 0; i < ROADS.length; i++) {
    const ids = ROADS[i];
    const j = ids.indexOf(fromId);
    if (j >= 0 && ids[j + 1] === toId) {
      const pts = ROAD_POINTS[i];
      const from = cityById(fromId);
      let startIdx = 0, best = Infinity;
      for (let k = 0; k < pts.length; k++) {
        const d = Math.hypot(pts[k].x - from.x, pts[k].z - from.z);
        if (d < best) { best = d; startIdx = k; }
      }
      let remaining = dist, idx = startIdx;
      while (idx < pts.length - 1 && remaining > 0) {
        const a = pts[idx], b = pts[idx + 1];
        const seg = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        if (seg >= remaining) {
          const t = remaining / seg;
          return {
            x: a.x + (b.x - a.x) * t,
            z: a.z + (b.z - a.z) * t,
            heading: Math.atan2(b.x - a.x, -(b.z - a.z))
          };
        }
        remaining -= seg; idx++;
      }
      const last = pts[pts.length - 1], prev = pts[pts.length - 2];
      return { x: last.x, z: last.z, heading: Math.atan2(last.x - prev.x, -(last.z - prev.z)) };
    }
  }
  const from = cityById(fromId), to = cityById(toId);
  const dx = to.x - from.x, dz = to.z - from.z, len = Math.hypot(dx, dz) || 1;
  return { x: from.x + (dx / len) * dist, z: from.z + (dz / len) * dist, heading: Math.atan2(dx, -dz) };
}

function updateHUD() {
  const next = currentRoute && nextStopIndex >= 0
    ? cityById(currentRoute.stops[nextStopIndex])
    : null;
  document.getElementById("money").textContent = "ကျပ် " + money.toLocaleString();
  document.getElementById("passengers").textContent = "ခရီးသည် " + onboard + "/40";
  document.getElementById("route-info").textContent = currentRoute
    ? currentRoute.nameMm
    : "အလွတ်မောင်းခြင်း";
  document.getElementById("next-stop").textContent = next ? next.mm : "—";
  document.getElementById("speed").textContent = Math.round(bus.getSpeedKmh()) + " km/h";
  document.getElementById("fuel-text").textContent = Math.round(fuel) + "%";
  const bar = document.getElementById("fuel-bar");
  bar.style.width = fuel + "%";
  bar.style.backgroundColor = fuel > 50 ? "#39c56a" : fuel > 20 ? "#f0a52b" : "#e34d4d";
}

function toast(text) {
  const el = document.getElementById("msg");
  el.textContent = text;
  show("msg");
  if (toastTimeout) clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => hide("msg"), 2500);
}

function initAudio() {
  if (audioContext) {
    try { audioContext.resume(); } catch (_) {}
    return;
  }
  try {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    engineOscillator = audioContext.createOscillator();
    engineGain = audioContext.createGain();
    engineOscillator.type = "sawtooth";
    engineOscillator.frequency.value = 55;
    engineGain.gain.value = 0;
    engineOscillator.connect(engineGain);
    engineGain.connect(audioContext.destination);
    engineOscillator.start();
  } catch (_) {
    audioContext = null;
    engineOscillator = null;
    engineGain = null;
  }
}

function updateEngineSound() {
  if (!audioContext || !engineOscillator || !engineGain) return;
  try {
    const speed = Math.abs(bus.getSpeedKmh());
    engineOscillator.frequency.setTargetAtTime(55 + speed * 3.2, audioContext.currentTime, 0.08);
    engineGain.gain.setTargetAtTime(
      state === "driving" ? 0.03 + Math.min(0.05, speed * 0.002) : 0,
      audioContext.currentTime,
      0.1
    );
  } catch (_) {}
}

function horn() {
  if (!audioContext) initAudio();
  if (!audioContext) return;
  try {
    const start = audioContext.currentTime;
    for (let i = 0; i < 2; i++) {
      const osc = audioContext.createOscillator();
      const gain = audioContext.createGain();
      const t = start + i * 0.25;
      osc.type = "square";
      osc.frequency.value = 440;
      gain.gain.setValueAtTime(0.08, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
      osc.connect(gain);
      gain.connect(audioContext.destination);
      osc.start(t);
      osc.stop(t + 0.15);
    }
  } catch (_) {}
}

function startRoute(route) {
  initAudio();
  currentRoute = route;
  money = 0;
  onboard = 0;
  fuel = FUEL.capacity;
  nextStopIndex = 1;
  routeStartTime = performance.now();
  const spawn = spawnOnRoad(route.stops[0], route.stops[1], 8);
  heading = spawn.heading;
  bus.reset(spawn.x, spawn.z, heading);
  pax.spawnForRoute(route);
  lastPos.copy(bus.group.position);
  state = "driving";
  hide("menu");
  hide("route-complete");
  hide("gameover");
  show("hud");
  show("touch-controls");
  updateHUD();
  toast("လမ်းကြောင်း စတင်ပြီ: " + route.nameMm);
}

function startFreeDrive() {
  initAudio();
  currentRoute = null;
  money = 0;
  onboard = 0;
  fuel = FUEL.capacity;
  nextStopIndex = -1;
  const spawn = spawnOnRoad("yangon", "bago", 8);
  bus.reset(spawn.x, spawn.z, spawn.heading);
  pax.clear();
  lastPos.copy(bus.group.position);
  state = "driving";
  hide("menu");
  hide("route-complete");
  hide("gameover");
  show("hud");
  show("touch-controls");
  updateHUD();
  toast("အလွတ်မောင်းခြင်း — မြန်မာနိုင်ငံအနှံ့ မောင်းနိုင်ပါတယ်");
}

function routeComplete() {
  state = "complete";
  const secs = Math.round((performance.now() - routeStartTime) / 1000);
  document.getElementById("rc-title").textContent = "လမ်းကြောင်းပြီးပါပြီ!";
  document.getElementById("rc-stats").textContent =
    "ဝင်ငွေ: ကျပ် " + money.toLocaleString() +
    "\nခရီးသည်: " + onboard + " ယောက်" +
    "\nအချိန်: " + Math.floor(secs / 60) + " မိနစ် " + (secs % 60) + " စက္ကန့်" +
    "\nဆီကျန်: " + Math.round(fuel) + "%";
  show("route-complete");
}

function gameOver(reason) {
  state = "gameover";
  document.getElementById("go-title").textContent = "ဂိမ်းပြီးသွားပြီ";
  document.getElementById("go-text").textContent = reason + " ဝင်ငွေ: ကျပ် " + money.toLocaleString();
  show("gameover");
}

function togglePause() {
  if (state === "driving") {
    state = "paused";
    toast("ခေတ္တရပ်ထားသည် — ဆက်မောင်းရန် ထပ်နှိပ်ပါ");
  } else if (state === "paused") {
    state = "driving";
  }
}

function getInput() {
  const throttle = keyboard.throttle || heldTouch.has("gas");
  const brake = keyboard.brake || heldTouch.has("brake");
  const left = keyboard.left || heldTouch.has("left");
  const right = keyboard.right || heldTouch.has("right");

  if (brake && Math.abs(bus.getSpeedKmh()) < 0.5) {
    if (reverseSince === null) reverseSince = performance.now();
  } else {
    reverseSince = null;
  }
  input.throttle = throttle ? 1 : 0;
  input.brake = brake ? 1 : 0;
  input.steer = (right ? 1 : 0) - (left ? 1 : 0);
  input.reverse = !!(brake && reverseSince !== null && performance.now() - reverseSince >= 500);
  return input;
}

function bindHold(el, key) {
  const node = document.getElementById(el);
  if (!node) return;
  node.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    heldTouch.add(key);
  });
  const release = () => heldTouch.delete(key);
  node.addEventListener("pointerup", release);
  node.addEventListener("pointerleave", release);
  node.addEventListener("pointercancel", release);
}

function updateCamera(dt) {
  const pos = bus.group.position;
  const forward = new THREE.Vector3(Math.sin(heading), 0, -Math.cos(heading));
  if (camMode === "top") {
    camera.position.set(pos.x, pos.y + 90, pos.z + 0.01);
    camera.lookAt(pos);
  } else {
    const desired = pos.clone().addScaledVector(forward, -18).add(new THREE.Vector3(0, 9, 0));
    camera.position.lerp(desired, 1 - Math.exp(-5 * dt));
    camera.lookAt(pos.clone().addScaledVector(forward, 8).add(new THREE.Vector3(0, 2, 0)));
  }
  const terrainY = getTerrainHeight(camera.position.x, camera.position.z);
  if (camera.position.y < terrainY + 2) camera.position.y = terrainY + 2;
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);

  if (state === "driving") {
    bus.setInput(getInput());
    bus.update(dt);
    const pos = bus.group.position;
    const distTravelled = pos.distanceTo(lastPos);
    fuel -= distTravelled * FUEL.drainPerUnit;
    lastPos.copy(pos);

    if (fuel <= 0) {
      fuel = 0;
      gameOver("ဆီထဲမှာ ဆီကုန်သွားပြီ!");
    } else {
      const fs = nearestFuelStation(pos.x, pos.z);
      if (fs && fs.dist < 10 && Math.abs(bus.getSpeedKmh()) < 2) {
        fuel = Math.min(100, fuel + FUEL.refillRate * dt);
        const now = performance.now();
        if (now - lastRefuelToast > 2000) {
          toast("ဆီဖြည့်နေသည်...");
          lastRefuelToast = now;
        }
      }

      const boarded = pax.update(pos.x, pos.z, bus.getSpeedKmh(), () => {
        onboard++;
        money += currentRoute ? currentRoute.fare : 3000;
      });
      if (boarded > 0) toast("ခရီးသည် " + boarded + " ယောက် တက်လာပြီ");

      if (currentRoute && nextStopIndex < currentRoute.stops.length) {
        const nc = cityById(currentRoute.stops[nextStopIndex]);
        if (nc && Math.hypot(pos.x - nc.x, pos.z - nc.z) < 9) {
          if (nextStopIndex === currentRoute.stops.length - 1) {
            routeComplete();
          } else {
            nextStopIndex++;
            toast("နောက်မှတ်တိုင်: " + cityById(currentRoute.stops[nextStopIndex]).mm);
          }
        }
      }
    }

    updateHUD();
    const now = performance.now();
    if (now - lastMinimap >= 100) {
      drawMinimap(document.getElementById("minimap"), bus, currentRoute, nextStopIndex, onboard);
      lastMinimap = now;
    }
    updateCamera(dt);
    updateEngineSound();
  }

  renderer.render(scene, camera);
}

function init() {
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true });
  } catch (_) {
    document.getElementById("load-text").textContent = "WebGL မရပါ — ဘရောက်ဆာကို အပ်ဒိတ်လုပ်ပါ";
    return;
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  document.getElementById("game-canvas").appendChild(renderer.domElement);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0xBFD9E8);
  scene.fog = new THREE.Fog(0xBFD9E8, 80, 380);
  scene.add(new THREE.HemisphereLight(0xCDE8FF, 0x3A5F2A, 0.9));
  const sun = new THREE.DirectionalLight(0xFFF2D0, 1.1);
  sun.position.set(100, 180, 60);
  scene.add(sun);

  camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 800);
  world = buildTerrain(scene);
  bus = new Bus(scene);
  pax = new PassengerSystem(scene);

  hide("loading");
  show("menu");
  const list = document.getElementById("route-list");
  for (const route of ROUTES) {
    const button = document.createElement("button");
    button.textContent = route.nameMm + " (" + route.nameEn + ") — " +
      route.stops.length + " မှတ်တိုင်, ခရီးသည် တစ်ယောက် " + route.fare + " ကျပ်";
    button.addEventListener("click", () => startRoute(route));
    list.appendChild(button);
  }

  document.getElementById("btn-free-drive").addEventListener("click", startFreeDrive);
  document.getElementById("btn-again").addEventListener("click", () => currentRoute ? startRoute(currentRoute) : startFreeDrive());
  document.getElementById("btn-retry").addEventListener("click", () => currentRoute ? startRoute(currentRoute) : startFreeDrive());
  document.getElementById("btn-menu").addEventListener("click", () => {
    state = "menu";
    hide("hud");
    hide("touch-controls");
    hide("route-complete");
    hide("gameover");
    show("menu");
  });
  document.getElementById("btn-cam").addEventListener("click", () => {
    camMode = camMode === "chase" ? "top" : "chase";
  });
  document.getElementById("btn-horn").addEventListener("click", horn);
  document.getElementById("btn-pause").addEventListener("click", togglePause);

  bindHold("btn-gas", "gas");
  bindHold("btn-brake", "brake");
  bindHold("btn-left", "left");
  bindHold("btn-right", "right");

  const keyMap = {
    ArrowUp: "throttle", KeyW: "throttle",
    ArrowDown: "brake", KeyS: "brake", Space: "brake",
    ArrowLeft: "left", KeyA: "left",
    ArrowRight: "right", KeyD: "right"
  };
  window.addEventListener("keydown", (event) => {
    if (keyMap[event.code]) {
      keyboard[keyMap[event.code]] = true;
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(event.code)) event.preventDefault();
    }
    if (!event.repeat && event.code === "KeyC") camMode = camMode === "chase" ? "top" : "chase";
    if (!event.repeat && event.code === "KeyH") horn();
    if (!event.repeat && (event.code === "KeyP" || event.code === "Escape")) togglePause();
  });
  window.addEventListener("keyup", (event) => {
    if (keyMap[event.code]) keyboard[keyMap[event.code]] = false;
  });

  window.addEventListener("resize", () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });

  clock = new THREE.Clock();
  updateHUD();
  animate();
}

window.addEventListener("load", () => {
  try {
    init();
  } catch (error) {
    document.getElementById("load-text").textContent = "Error: " + error.message;
  }
});
