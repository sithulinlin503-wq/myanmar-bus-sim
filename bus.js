import * as THREE from "three";
import { getTerrainHeight, ROAD_POINTS, CITIES } from "./myanmar-map.js";

const BODY_COLOR = 0x0e7a5f;
const STRIPE_COLOR = 0xffd21f;
const GLASS_COLOR = 0x1a2a33;

function makeBox(parent, size, color, position, materialOptions = {}) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(size[0], size[1], size[2]),
    new THREE.MeshLambertMaterial({ color, ...materialOptions })
  );
  mesh.position.set(position[0], position[1], position[2]);
  parent.add(mesh);
  return mesh;
}

function pointXZ(point) {
  if (Array.isArray(point)) return { x: point[0], z: point[1] };
  return {
    x: point?.x ?? point?.[0] ?? 0,
    z: point?.z ?? point?.y ?? point?.[1] ?? 0
  };
}

export function distanceToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const lengthSq = dx * dx + dz * dz;
  if (lengthSq === 0) return Math.hypot(px - ax, pz - az);

  const t = THREE.MathUtils.clamp(
    ((px - ax) * dx + (pz - az) * dz) / lengthSq,
    0,
    1
  );
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

export function nearestCity(x, z) {
  let nearest = null;
  let nearestDistance = Infinity;

  for (const city of CITIES) {
    const cx = city.x ?? city.position?.x ?? city.coordinates?.[0] ?? 0;
    const cz = city.z ?? city.position?.z ?? city.coordinates?.[1] ?? 0;
    const distance = Math.hypot(x - cx, z - cz);

    if (distance < nearestDistance) {
      nearest = city;
      nearestDistance = distance;
    }
  }

  return nearest ? { city: nearest, distance: nearestDistance } : null;
}

export class Bus {
  constructor(scene) {
    this.group = new THREE.Group();
    this.bodyGroup = new THREE.Group();
    this.group.add(this.bodyGroup);
    scene.add(this.group);

    this.position = this.group.position;
    this.heading = 0;
    this.speed = 0;
    this.steer = 0;
    this.maxSpeed = 25;
    this.offRoadMaxSpeed = 10;
    this.input = { steer: 0, throttle: 0, brake: 0, reverse: false };
    this.time = 0;

    makeBox(this.bodyGroup, [2.6, 3.0, 9.0], BODY_COLOR, [0, 1.5, 0]);
    makeBox(this.bodyGroup, [2.64, 0.12, 9.02], 0x159273, [0, 3.02, 0]);

    for (const side of [-1, 1]) {
      makeBox(
        this.bodyGroup,
        [0.035, 0.13, 8.8],
        STRIPE_COLOR,
        [side * 1.315, 1.15, 0]
      );

      for (let i = 0; i < 4; i++) {
        const z = -3.05 + i * 2.03;
        makeBox(
          this.bodyGroup,
          [0.045, 0.82, 1.55],
          GLASS_COLOR,
          [side * 1.315, 2.3, z]
        );
      }
    }

    makeBox(this.bodyGroup, [2.08, 0.91, 0.055], GLASS_COLOR, [0, 2.32, -4.53]);
    makeBox(this.bodyGroup, [2.08, 0.82, 0.055], GLASS_COLOR, [0, 2.3, 4.53]);

    const signCanvas = new OffscreenCanvas(512, 96);
    const context = signCanvas.getContext("2d");
    context.fillStyle = "#050505";
    context.fillRect(0, 0, signCanvas.width, signCanvas.height);
    context.fillStyle = "#ffffff";
    context.font = 'bold 44px "Noto Sans Myanmar", sans-serif';
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText("ရန်ကုန် — မန္တလေး", 256, 49);

    const signTexture = new THREE.CanvasTexture(signCanvas);
    signTexture.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(1.55, 0.29),
      new THREE.MeshLambertMaterial({
        map: signTexture,
        color: 0xffffff,
        side: THREE.DoubleSide
      })
    );
    sign.position.set(0, 2.91, -4.565);
    this.bodyGroup.add(sign);

    for (const side of [-1, 1]) {
      makeBox(this.bodyGroup, [0.25, 0.22, 0.15], 0xfff2b2, [side * 0.88, 1.08, -4.57]);
      makeBox(this.bodyGroup, [0.23, 0.42, 0.12], 0xd92929, [side * 0.94, 1.05, 4.56]);

      const mirrorStalk = makeBox(
        this.bodyGroup,
        [0.045, 0.38, 0.045],
        0x333333,
        [side * 1.42, 2.55, -3.85]
      );
      mirrorStalk.rotation.z = side * -0.22;
      makeBox(this.bodyGroup, [0.16, 0.2, 0.12], 0x222222, [side * 1.48, 2.75, -3.85]);
    }

    this.wheels = [];
    for (const x of [-1.25, 1.25]) {
      for (const z of [-3.0, 3.0]) {
        const pivot = new THREE.Group();
        pivot.position.set(x, 0.55, z);
        this.group.add(pivot);

        const wheel = new THREE.Mesh(
          new THREE.CylinderGeometry(0.55, 0.55, 0.4, 20),
          new THREE.MeshLambertMaterial({ color: 0x222222 })
        );
        wheel.rotation.z = Math.PI / 2;
        pivot.add(wheel);
        this.wheels.push({ pivot, wheel, front: z < 0 });
      }
    }
  }

  reset(x, z, heading) {
    this.group.position.set(x, getTerrainHeight(x, z), z);
    this.heading = heading;
    this.group.rotation.y = heading;
    this.speed = 0;
    this.steer = 0;
    this.time = 0;
    this.bodyGroup.rotation.set(0, 0, 0);
  }

  setInput(input) {
    this.input = {
      steer: THREE.MathUtils.clamp(input?.steer ?? 0, -1, 1),
      throttle: THREE.MathUtils.clamp(input?.throttle ?? 0, 0, 1),
      brake: THREE.MathUtils.clamp(input?.brake ?? 0, 0, 1),
      reverse: Boolean(input?.reverse)
    };
  }

  isOnRoad() {
    const px = this.position.x;
    const pz = this.position.z;
    const roads = ROAD_POINTS ?? [];

    for (const road of roads) {
      if (!Array.isArray(road)) continue;
      for (let i = 0; i < road.length - 1; i++) {
        const a = pointXZ(road[i]);
        const b = pointXZ(road[i + 1]);
        if (distanceToSegment(px, pz, a.x, a.z, b.x, b.z) <= 6) return true;
      }
    }
    return false;
  }

  update(dt) {
    if (!(dt > 0)) return;

    const input = this.input;
    const onRoad = this.isOnRoad();
    const speedLimit = onRoad ? this.maxSpeed : this.offRoadMaxSpeed;
    const previousX = this.position.x;
    const previousZ = this.position.z;

    const direction = input.reverse ? -1 : 1;
    let acceleration = input.throttle * 14 * direction;

    if (input.brake > 0) {
      const brakeDirection = this.speed === 0 ? 0 : -Math.sign(this.speed);
      acceleration += input.brake * 30 * brakeDirection;
    }

    if (this.speed !== 0) {
      acceleration -= Math.sign(this.speed) * 1.5;
      acceleration -= this.speed * 0.6;
    }

    this.speed += acceleration * dt;

    if (input.brake > 0 && Math.sign(this.speed) !== Math.sign(this.speed - acceleration * dt)) {
      this.speed = 0;
    }

    this.speed = THREE.MathUtils.clamp(this.speed, -6, speedLimit);
    this.steer += (input.steer * 0.5 - this.steer) * Math.min(1, dt * 6);

    const turnRate = this.steer * this.speed * 0.045;
    this.heading += turnRate * dt * (this.speed >= 0 ? 1 : -1);
    this.group.rotation.y = this.heading;

    this.position.x += Math.sin(this.heading) * this.speed * dt;
    this.position.z -= Math.cos(this.heading) * this.speed * dt;
    this.position.x = THREE.MathUtils.clamp(this.position.x, -195, 195);
    this.position.z = THREE.MathUtils.clamp(this.position.z, -195, 195);

    if (getTerrainHeight(this.position.x, this.position.z) < -1) {
      this.position.x = previousX;
      this.position.z = previousZ;
      this.speed = 0;
    }

    this.time += dt;
    const speedFactor = Math.min(1, Math.abs(this.speed) / 5);
    const terrainY = getTerrainHeight(this.position.x, this.position.z);
    this.position.y = terrainY + Math.sin(this.time * 30) * 0.02 * speedFactor;

    this.bodyGroup.rotation.z = -this.steer * this.speed * 0.002;
    this.bodyGroup.rotation.x =
      -THREE.MathUtils.clamp(acceleration * 0.002, -0.06, 0.06);

    const wheelRotation = (this.speed * dt) / 0.55;
    for (const { pivot, wheel, front } of this.wheels) {
      if (front) pivot.rotation.y = this.steer;
      wheel.rotation.x += wheelRotation;
    }
  }

  getSpeedKmh() {
    return Math.abs(this.speed) * 3.6;
  }
}
