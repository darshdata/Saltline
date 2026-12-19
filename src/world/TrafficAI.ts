/**
 * Pure TypeScript Traffic AI & Collision Core (zero Three.js dependency).
 * Shared directly by `src/world/Traffic.ts` and `tests/traffic.test.ts`.
 *
 * Implements:
 * - Intelligent Driver Model (IDM) car-following (traffic + player awareness)
 * - Simple lane-change overtaking when opposite lane is clear for 150 m
 * - Curvature- & stage-aware speed limits
 * - Two-mass momentum-exchange collisions with restitution ~0.2 and yaw kick
 * - Hard crash (> 25 km/h rel speed) -> Crashed/Stopped with blinking hazards for 20 s
 * - Light bump (<= 25 km/h rel speed) -> both cars slow & brake
 */

export type TrafficVehicleType = 'sedan' | 'coupe' | 'suv' | 'van' | 'truck';
export type TrafficState = 'cruise' | 'follow' | 'brake' | 'stopped' | 'overtake' | 'crashed';

export interface TrafficTypeSpec {
  type: TrafficVehicleType;
  massKg: number;
  lengthM: number;
  widthM: number;
  heightM: number;
}

export const TRAFFIC_TYPE_SPECS: Readonly<Record<TrafficVehicleType, TrafficTypeSpec>> = {
  sedan: { type: 'sedan', massKg: 1380, lengthM: 4.35, widthM: 1.84, heightM: 1.42 },
  coupe: { type: 'coupe', massKg: 1460, lengthM: 4.45, widthM: 1.90, heightM: 1.32 },
  suv: { type: 'suv', massKg: 1750, lengthM: 4.68, widthM: 1.96, heightM: 1.72 },
  van: { type: 'van', massKg: 1860, lengthM: 4.96, widthM: 2.02, heightM: 2.08 },
  truck: { type: 'truck', massKg: 2350, lengthM: 5.75, widthM: 2.18, heightM: 2.45 },
};

export interface TrafficAgent {
  id: number;
  type: TrafficVehicleType;
  massKg: number;
  halfLength: number;
  halfWidth: number;
  distance: number; // spline arc-length s (m)
  laneOffset: number; // current lateral offset (+2.75 right lane, -2.75 left lane)
  homeLaneOffset: number;
  targetLaneOffset: number;
  direction: 1 | -1; // +1 forward right lane, -1 oncoming left lane
  desiredSpeed: number; // m/s
  currentSpeed: number; // m/s (>= 0 along car's direction)
  accel: number; // m/s^2
  state: TrafficState;
  brakeLight: boolean;
  signalLeft: boolean;
  signalRight: boolean;
  hazardLights: boolean;
  honkTriggered: boolean;
  crashedTimer: number; // counts down from 20 s before despawning
  bumpBrakeTimer: number; // light bump recovery timer
  overtakeTimer: number;
  yawOffset: number; // visual/physical yaw offset from road tangent on crash
  yawVel: number;
  bounceCooldown: number;
}

export interface PlayerTrafficState {
  distance: number;
  laneOffset: number; // signed lateral offset from centerline
  speedAlongRoad: number; // signed velocity along +tangent (m/s)
  speedLateral: number; // signed velocity along +right (m/s)
  massKg: number;
  halfLength: number;
  halfWidth: number;
}

export interface CollisionOutcome {
  hitCount: number;
  hardCrash: boolean;
  maxImpact: number; // 0..1
  playerDeltaS: number; // signed change along +tangent (m/s)
  playerDeltaLat: number; // signed change along +right (m/s)
  playerPushS: number; // positional push along +tangent (m)
  playerPushLat: number; // positional push along +right (m)
  playerYawImpulse: number; // rad/s
  hitAgentId: number;
}

// IDM tuning constants
const IDM_MIN_GAP = 4.5; // s0: minimum bumper-to-bumper gap (m)
const IDM_HEADWAY = 1.5; // T: safe time headway (s)
const IDM_MAX_ACCEL = 2.4; // a: comfortable acceleration (m/s^2)
const IDM_COMFORT_DECEL = 4.2; // b: comfortable deceleration (m/s^2)
const IDM_EMERGENCY_DECEL = 11.5; // max braking deceleration (m/s^2)
const LOOKAHEAD_M = 82;
const HARD_CRASH_REL_MS = 25 / 3.6; // ~6.94 m/s (25 km/h)
const CRASH_RESTITUTION = 0.2;
const CRASHED_DESPAWN_SEC = 20.0;
const LANE_HALF_WIDTH = 2.75;
const GUARDRAIL_HALF_WIDTH = 5.4;

export function createTrafficAgent(
  id: number,
  type: TrafficVehicleType,
  direction: 1 | -1,
  distance: number,
  desiredSpeed: number
): TrafficAgent {
  const spec = TRAFFIC_TYPE_SPECS[type];
  const home = direction === 1 ? LANE_HALF_WIDTH : -LANE_HALF_WIDTH;
  return {
    id,
    type,
    massKg: spec.massKg,
    halfLength: spec.lengthM * 0.5,
    halfWidth: spec.widthM * 0.5,
    distance,
    laneOffset: home,
    homeLaneOffset: home,
    targetLaneOffset: home,
    direction,
    desiredSpeed,
    currentSpeed: desiredSpeed,
    accel: 0,
    state: 'cruise',
    brakeLight: false,
    signalLeft: false,
    signalRight: false,
    hazardLights: false,
    honkTriggered: false,
    crashedTimer: 0,
    bumpBrakeTimer: 0,
    overtakeTimer: 0,
    yawOffset: 0,
    yawVel: 0,
    bounceCooldown: 0,
  };
}

/**
 * Computes IDM acceleration given current speed, desired speed, bumper gap, and closing speed.
 */
export function computeIdmAccel(
  v: number,
  v0: number,
  gap: number,
  closingRate: number
): number {
  const freeTerm = v0 > 0.1 ? 1 - Math.pow(v / v0, 4) : -1;
  if (!Number.isFinite(gap) || gap > LOOKAHEAD_M) {
    return clamp(IDM_MAX_ACCEL * freeTerm, -IDM_EMERGENCY_DECEL, IDM_MAX_ACCEL);
  }
  const safeGap = Math.max(0.25, gap);
  const sStar =
    IDM_MIN_GAP +
    Math.max(0, v * IDM_HEADWAY + (v * closingRate) / (2 * Math.sqrt(IDM_MAX_ACCEL * IDM_COMFORT_DECEL)));
  const interact = Math.pow(sStar / safeGap, 2);
  let a = IDM_MAX_ACCEL * (freeTerm - interact);
  if (gap < IDM_MIN_GAP * 0.85 && v > 0.05) {
    a = Math.min(a, -IDM_EMERGENCY_DECEL * 0.85);
  }
  return clamp(a, -IDM_EMERGENCY_DECEL, IDM_MAX_ACCEL);
}

/**
 * Advances all traffic agents by `dt` seconds with IDM car-following, player awareness,
 * simple overtaking, curvature speed cap, crashed/stopped hazard states, and non-overlap.
 */
export function stepTrafficAgents(
  agents: TrafficAgent[],
  dt: number,
  player: PlayerTrafficState | null,
  routeLength: number,
  stageSpeedLimitMs = 26.5,
  getCurvatureAt?: (s: number) => number,
  recycleEnabled = true
): void {
  const safeDt = clamp(dt, 0, 0.05);
  const playerDist = player?.distance ?? 0;

  for (let i = 0; i < agents.length; i++) {
    const car = agents[i];
    car.honkTriggered = false;
    if (car.bounceCooldown > 0) car.bounceCooldown = Math.max(0, car.bounceCooldown - safeDt);

    // 1. Crashed / hazard state: brake to a halt, keep blinking hazards for 20 s, then recycle
    if (car.state === 'crashed') {
      car.hazardLights = true;
      car.brakeLight = true;
      car.signalLeft = false;
      car.signalRight = false;
      car.currentSpeed = Math.max(0, car.currentSpeed - 8.5 * safeDt);
      car.distance = clamp(car.distance + car.direction * car.currentSpeed * safeDt, 20, routeLength - 20);
      car.yawOffset += car.yawVel * safeDt;
      car.yawVel *= Math.exp(-4.5 * safeDt);
      car.yawOffset = clamp(car.yawOffset, -0.75, 0.75);
      car.crashedTimer -= safeDt;

      if (recycleEnabled && car.crashedTimer <= 0 && Math.abs(car.distance - playerDist) > 120) {
        respawnAgent(car, playerDist, routeLength, i, agents);
      }
      continue;
    }

    // Smooth yaw damping after light bumps
    car.yawOffset += car.yawVel * safeDt;
    car.yawVel *= Math.exp(-6.0 * safeDt);
    car.yawOffset *= Math.exp(-3.0 * safeDt);

    // Stage + curvature speed limit
    let targetLimit = Math.min(car.desiredSpeed, stageSpeedLimitMs);
    if (getCurvatureAt) {
      const k = Math.abs(getCurvatureAt(car.distance));
      if (k > 0.004) {
        // v = sqrt(ay / k), safe lateral accel ~5.5 m/s^2
        const curveV = Math.sqrt(5.5 / k);
        targetLimit = Math.min(targetLimit, Math.max(9.0, curveV));
      }
    }

    // 2. Find nearest leader in current lane corridor (traffic + player)
    let minGap = Infinity;
    let leaderSpeed = targetLimit;
    let leaderIsSlowTraffic = false;

    for (let j = 0; j < agents.length; j++) {
      if (i === j) continue;
      const other = agents[j];
      if (Math.abs(other.laneOffset - car.laneOffset) > car.halfWidth + other.halfWidth + 0.5) continue;

      const deltaS = (other.distance - car.distance) * car.direction;
      if (deltaS <= 0 || deltaS > LOOKAHEAD_M) continue;

      const bumperGap = deltaS - (car.halfLength + other.halfLength);
      if (bumperGap < minGap) {
        minGap = bumperGap;
        // If other is oncoming or crashed/stopped, relative speed along car's direction is lower/negative
        leaderSpeed = other.direction === car.direction ? other.currentSpeed : -other.currentSpeed;
        leaderIsSlowTraffic =
          other.direction === car.direction &&
          other.state !== 'crashed' &&
          other.currentSpeed < targetLimit * 0.72;
      }
    }

    // Check player as a potential obstacle/leader ahead
    if (player) {
      const latDiff = Math.abs(player.laneOffset - car.laneOffset);
      const inSameCorridor = latDiff < car.halfWidth + player.halfWidth + 0.45;
      const deltaS = (player.distance - car.distance) * car.direction;
      if (inSameCorridor && deltaS > 0 && deltaS < LOOKAHEAD_M) {
        const bumperGap = deltaS - (car.halfLength + player.halfLength);
        const playerSpeedAlongCar = player.speedAlongRoad * car.direction;
        if (bumperGap < minGap) {
          minGap = bumperGap;
          leaderSpeed = playerSpeedAlongCar;
          leaderIsSlowTraffic = false;
        }
        // Oncoming horn/brake warning if player drifts into this car's lane
        if (car.direction === -1 && deltaS < 55 && playerSpeedAlongCar < 5) {
          car.honkTriggered = true;
        }
      }
    }

    // 3. Light-bump brief brake override
    if (car.bumpBrakeTimer > 0) {
      car.bumpBrakeTimer = Math.max(0, car.bumpBrakeTimer - safeDt);
      targetLimit = Math.min(targetLimit, Math.max(0, car.currentSpeed - 4.0 * safeDt));
    }

    // 4. Simple overtaking (only for same-direction slow traffic, when opposite lane clear 150 m)
    const oppLane = -car.homeLaneOffset;
    if (car.state !== 'overtake' && leaderIsSlowTraffic && minGap < 28 && minGap > 6 && car.bumpBrakeTimer <= 0) {
      if (isLaneClear(agents, player, car, oppLane, 150, 50)) {
        car.state = 'overtake';
        car.targetLaneOffset = oppLane;
        car.overtakeTimer = 5.5;
        car.signalLeft = oppLane < car.homeLaneOffset;
        car.signalRight = oppLane > car.homeLaneOffset;
      }
    }

    if (car.state === 'overtake') {
      car.overtakeTimer -= safeDt;
      // Abort back to home lane if oncoming traffic appears within 110 m
      const returningHome =
        car.overtakeTimer <= 0 || !isLaneClear(agents, player, car, oppLane, 110, 20);
      if (returningHome) {
        car.targetLaneOffset = car.homeLaneOffset;
        car.signalLeft = car.homeLaneOffset < car.laneOffset - 0.3;
        car.signalRight = car.homeLaneOffset > car.laneOffset + 0.3;
      }
      if (Math.abs(car.laneOffset - car.homeLaneOffset) < 0.15 && returningHome) {
        car.laneOffset = car.homeLaneOffset;
        car.state = 'cruise';
        car.signalLeft = false;
        car.signalRight = false;
      }
    }

    // Smooth lateral lane change & clamp to guardrails
    const latDiffToTarget = car.targetLaneOffset - car.laneOffset;
    const latMove = clamp(latDiffToTarget, -2.2 * safeDt, 2.2 * safeDt);
    car.laneOffset = clamp(
      car.laneOffset + latMove,
      -(GUARDRAIL_HALF_WIDTH - car.halfWidth),
      GUARDRAIL_HALF_WIDTH - car.halfWidth
    );

    // 5. Compute IDM acceleration
    const closingRate = car.currentSpeed - leaderSpeed;
    const accel = computeIdmAccel(car.currentSpeed, targetLimit, minGap, closingRate);
    car.accel = accel;
    car.currentSpeed = Math.max(0, car.currentSpeed + accel * safeDt);
    if (!Number.isFinite(car.currentSpeed)) car.currentSpeed = 0;

    car.distance += car.direction * car.currentSpeed * safeDt;
    if (!Number.isFinite(car.distance)) car.distance = playerDist + 200;

    // 6. Derive visual state & lights
    if (car.state !== 'overtake') {
      if (car.currentSpeed < 0.35 && minGap < 20) {
        car.state = 'stopped';
      } else if (accel < -2.2 || car.bumpBrakeTimer > 0) {
        car.state = 'brake';
      } else if (minGap < 48) {
        car.state = 'follow';
      } else {
        car.state = 'cruise';
      }
      car.signalLeft = false;
      car.signalRight = false;
    }
    car.hazardLights = false;
    car.brakeLight = car.state === 'brake' || car.state === 'stopped' || accel < -1.0;

    // 7. Recycle far-away cars beyond view distance (never right in front of the player)
    if (recycleEnabled) {
      const recycleMin = Math.max(25, playerDist - 520);
      const recycleMax = Math.min(routeLength - 25, playerDist + 1150);
      if (car.distance < recycleMin || car.distance > recycleMax) {
        respawnAgent(car, playerDist, routeLength, i, agents);
      }
    }
    car.distance = clamp(car.distance, 25, routeLength - 25);
  }

  // 8. Prevent traffic-to-traffic overlaps cleanly
  resolveTrafficOverlaps(agents, routeLength);
}

function isLaneClear(
  agents: TrafficAgent[],
  player: PlayerTrafficState | null,
  self: TrafficAgent,
  laneOffset: number,
  aheadM: number,
  behindM: number
): boolean {
  for (let j = 0; j < agents.length; j++) {
    const other = agents[j];
    if (other.id === self.id) continue;
    if (Math.abs(other.laneOffset - laneOffset) > self.halfWidth + other.halfWidth + 0.6) continue;
    const ds = (other.distance - self.distance) * self.direction;
    if (ds > -behindM && ds < aheadM) return false;
  }
  if (player && Math.abs(player.laneOffset - laneOffset) < self.halfWidth + player.halfWidth + 0.6) {
    const ds = (player.distance - self.distance) * self.direction;
    if (ds > -behindM && ds < aheadM) return false;
  }
  return true;
}

function respawnAgent(
  car: TrafficAgent,
  playerDist: number,
  routeLength: number,
  slotIdx: number,
  agents: TrafficAgent[]
): void {
  const offset = 680 + ((slotIdx * 113) % 420);
  const candidate = clamp(
    car.direction === 1 ? playerDist + offset : playerDist + offset * 0.9,
    45,
    routeLength - 45
  );
  // Check spacing against other agents so we never spawn inside another car
  let s = candidate;
  for (let attempt = 0; attempt < 6; attempt++) {
    let clear = true;
    for (let j = 0; j < agents.length; j++) {
      const o = agents[j];
      if (o.id === car.id) continue;
      if (Math.abs(o.distance - s) < 24 && Math.abs(o.laneOffset - car.homeLaneOffset) < 2.2) {
        clear = false;
        break;
      }
    }
    if (clear) break;
    s = clamp(s + 38, 45, routeLength - 45);
  }
  car.distance = s;
  car.laneOffset = car.homeLaneOffset;
  car.targetLaneOffset = car.homeLaneOffset;
  car.currentSpeed = car.desiredSpeed;
  car.accel = 0;
  car.state = 'cruise';
  car.brakeLight = false;
  car.signalLeft = false;
  car.signalRight = false;
  car.hazardLights = false;
  car.crashedTimer = 0;
  car.bumpBrakeTimer = 0;
  car.yawOffset = 0;
  car.yawVel = 0;
}

function resolveTrafficOverlaps(agents: TrafficAgent[], routeLength: number): void {
  for (let i = 0; i < agents.length; i++) {
    for (let j = i + 1; j < agents.length; j++) {
      const a = agents[i];
      const b = agents[j];
      const latOverlap = a.halfWidth + b.halfWidth - Math.abs(a.laneOffset - b.laneOffset);
      if (latOverlap <= 0) continue;
      const lonDist = b.distance - a.distance;
      const minLon = a.halfLength + b.halfLength + 0.35;
      const lonOverlap = minLon - Math.abs(lonDist);
      if (lonOverlap <= 0) continue;

      const sign = lonDist >= 0 ? 1 : -1;
      const totalMass = a.massKg + b.massKg;
      const shareA = b.massKg / totalMass;
      const shareB = a.massKg / totalMass;
      a.distance = clamp(a.distance - sign * lonOverlap * shareA, 20, routeLength - 20);
      b.distance = clamp(b.distance + sign * lonOverlap * shareB, 20, routeLength - 20);

      // Simple equalizing stop if one hits the other
      const avgSpeed =
        (a.currentSpeed * a.direction * a.massKg + b.currentSpeed * b.direction * b.massKg) /
        totalMass;
      a.currentSpeed = Math.max(0, avgSpeed * a.direction);
      b.currentSpeed = Math.max(0, avgSpeed * b.direction);
      a.brakeLight = true;
      b.brakeLight = true;
    }
  }
}

/**
 * Resolves real two-mass momentum-exchange collisions between the player and traffic agents
 * using broadphase (30 m) + oriented/box extents in road (s, lat) frame.
 * Writes directly into `out` to avoid any per-frame heap allocation.
 */
export function resolvePlayerTrafficCollisions(
  agents: TrafficAgent[],
  player: PlayerTrafficState,
  out: CollisionOutcome
): CollisionOutcome {
  out.hitCount = 0;
  out.hardCrash = false;
  out.maxImpact = 0;
  out.playerDeltaS = 0;
  out.playerDeltaLat = 0;
  out.playerPushS = 0;
  out.playerPushLat = 0;
  out.playerYawImpulse = 0;
  out.hitAgentId = -1;

  for (let i = 0; i < agents.length; i++) {
    const car = agents[i];
    const ds = player.distance - car.distance;
    // Broadphase: 30 m radius
    if (Math.abs(ds) > 30) continue;

    const dLat = player.laneOffset - car.laneOffset;
    const minLon = player.halfLength + car.halfLength;
    const minLat = player.halfWidth + car.halfWidth;
    const penLon = minLon - Math.abs(ds);
    const penLat = minLat - Math.abs(dLat);

    if (penLon <= 0 || penLat <= 0) continue;

    out.hitCount++;
    out.hitAgentId = car.id;

    // Choose minimum penetration axis as contact normal (pointing from car -> player)
    let nx = 0;
    let nz = 0;
    let penetration = 0;
    if (penLon < penLat) {
      nz = ds >= 0 ? 1 : -1;
      penetration = penLon;
    } else {
      nx = dLat >= 0 ? 1 : -1;
      penetration = penLat;
    }

    const invMp = 1 / Math.max(100, player.massKg);
    const invMc = 1 / Math.max(100, car.massKg);
    const invSum = invMp + invMc;

    // Positional separation proportional to inverse mass (zero tunneling / pass-through)
    const sepP = penetration * (invMp / invSum);
    const sepC = penetration * (invMc / invSum);
    out.playerPushS += nz * sepP;
    out.playerPushLat += nx * sepP;
    car.distance -= nz * sepC;
    car.laneOffset = clamp(
      car.laneOffset - nx * sepC,
      -(GUARDRAIL_HALF_WIDTH - car.halfWidth),
      GUARDRAIL_HALF_WIDTH - car.halfWidth
    );

    // Relative velocity along contact normal (player - car)
    const carVs = car.direction * car.currentSpeed;
    const carVlat = 0;
    const relVn = (player.speedAlongRoad - carVs) * nz + (player.speedLateral - carVlat) * nx;

    if (relVn < 0) {
      const closingSpeed = -relVn;
      const j = (-(1 + CRASH_RESTITUTION) * relVn) / invSum;

      // Apply impulse to player delta
      out.playerDeltaS += j * nz * invMp;
      out.playerDeltaLat += j * nx * invMp;

      // Apply impulse to traffic car along its road direction
      const carDeltaVs = -j * nz * invMc;
      const nextCarVs = carVs + carDeltaVs;
      car.currentSpeed = Math.max(0, nextCarVs * car.direction);

      // Off-center yaw impulse on both cars
      const offsetArm = nz !== 0 ? dLat : ds;
      const yawKick = clamp(offsetArm * (closingSpeed / 18) * 1.4, -2.2, 2.2);
      out.playerYawImpulse -= yawKick * 0.45;
      car.yawVel += yawKick * 0.9;

      const impactNorm = clamp(closingSpeed / 22, 0.15, 1);
      out.maxImpact = Math.max(out.maxImpact, impactNorm);

      if (closingSpeed > HARD_CRASH_REL_MS) {
        // Hard crash (> 25 km/h): traffic car becomes Crashed/Stopped with blinking hazards for 20 s
        out.hardCrash = true;
        car.state = 'crashed';
        car.hazardLights = true;
        car.brakeLight = true;
        car.crashedTimer = CRASHED_DESPAWN_SEC;
        car.bounceCooldown = 0.35;
      } else {
        // Light bump (<= 25 km/h): both cars brake briefly
        car.bumpBrakeTimer = 1.6;
        car.brakeLight = true;
        car.state = 'brake';
        car.bounceCooldown = 0.35;
      }
    }
  }

  return out;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}
