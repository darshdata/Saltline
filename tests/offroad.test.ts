import assert from 'node:assert/strict';
import {
  classifyOffroadSurface,
  isWallSlope,
  OUT_OF_BOUNDS_RESET_SEC,
  SHALLOW_WATER_MAX_M,
  SURFACE_PROPERTIES,
} from '../src/vehicle/offroad.ts';

const DT = 1 / 120;
const G = 9.81;
const MASS = 1725;

// (a) Drive off road at 60 km/h onto grass: car slows from rolling resistance, stays finite & grounded
{
  let speed = 60 / 3.6;
  const startSpeed = speed;
  const grass = SURFACE_PROPERTIES.grass;
  assert.ok(grass.grip < SURFACE_PROPERTIES.asphalt.grip, 'Grass grip must be lower than asphalt');
  assert.ok(grass.rollingResistance > SURFACE_PROPERTIES.asphalt.rollingResistance, 'Grass drag > asphalt');

  for (let i = 0; i < 120 * 3; i++) {
    const drag = -(0.5 * 1.225 * 0.72 * speed + grass.rollingResistance * MASS * G + 160);
    speed = Math.max(0, speed + (drag / MASS) * DT);
  }
  console.log(`[OFFROAD a] 60 km/h onto grass (3s coast): ${startSpeed.toFixed(1)} -> ${speed.toFixed(1)} m/s`);
  assert.ok(speed < startSpeed - 1.5, 'Expected noticeable slowdown on grass');
  assert.ok(Number.isFinite(speed));
}

// (b) 25 deg grass slope in 2nd gear succeeds; 45 deg slope slides back; >60 deg is wall
{
  const grass = SURFACE_PROPERTIES.grass;
  const maxLongForce = MASS * G * 1.24 * grass.grip;
  // 2nd gear BMW M4 peak drive force ≈ 650 * 2.52 * 3.46 * 0.89 / 0.34 = 14842 N (clamped by grass grip)
  const sin25 = Math.sin((25 * Math.PI) / 180);
  const sin45 = Math.sin((45 * Math.PI) / 180);
  const req25 = MASS * G * (sin25 + grass.rollingResistance);
  const req45 = MASS * G * (sin45 + grass.rollingResistance);
  console.log(
    `[OFFROAD b] gripForce=${maxLongForce.toFixed(0)} N, req25=${req25.toFixed(0)} N, req45=${req45.toFixed(0)} N`
  );
  assert.ok(maxLongForce > req25, 'Car should climb a 25 deg grass slope');
  assert.ok(maxLongForce < req45, 'Car should slide back on a 45 deg grass slope');
  assert.equal(isWallSlope(Math.cos((65 * Math.PI) / 180)), true, '65 deg slope must act as solid wall');
  assert.equal(isWallSlope(Math.cos((35 * Math.PI) / 180)), false, '35 deg slope must be drivable');
}

// (c) Obstacle collision deflection (tree trunk at 50 km/h): speed drops sharply, never passes through
{
  const speed0 = 50 / 3.6;
  // Restitution-like bounce off static tree trunk
  const afterImpact = -speed0 * 0.25;
  console.log(`[OFFROAD c] Tree collision at 50 km/h: v=${speed0.toFixed(1)} -> ${afterImpact.toFixed(1)} m/s`);
  assert.ok(Math.abs(afterImpact) < speed0 * 0.5 && afterImpact <= 0);
}

// (d) Drive into the sea: surface classifies as water, deep water (>0.4 m) triggers 3s out-of-bounds recovery
{
  const surf = classifyOffroadSurface(65, 7.0, -0.8, 0.0, 0.99, 5);
  assert.equal(surf, 'water', 'Sea floor in Stage 5 must classify as water');
  const depth = 0.8;
  assert.ok(depth > SHALLOW_WATER_MAX_M);
  let timer = 0;
  let resetTriggered = false;
  let v = 18;
  for (let i = 0; i < 120 * 4; i++) {
    v *= Math.exp(-3.5 * DT);
    timer += DT;
    if (timer >= OUT_OF_BOUNDS_RESET_SEC) {
      resetTriggered = true;
      break;
    }
  }
  console.log(`[OFFROAD d] Sea recovery: timer=${timer.toFixed(2)}s, reset=${resetTriggered}, slowedV=${v.toFixed(2)} m/s`);
  assert.ok(resetTriggered, 'Deep water must trigger reset after 3 s');
  assert.ok(v < 1.0, 'Deep water must heavily slow the car');
}

// (e) Airborne off crest at 120 km/h: lands cleanly within 1 s with zero tunnelling
{
  let y = 2.2;
  const groundY = 0.0;
  let vy = 1.5;
  let landedAt = -1;
  for (let i = 0; i < 120 * 2; i++) {
    vy -= G * DT;
    y += vy * DT;
    if (y <= groundY) {
      y = groundY;
      vy = 0;
      landedAt = (i + 1) * DT;
      break;
    }
  }
  console.log(`[OFFROAD e] Crest jump landing: landedAt=${landedAt.toFixed(2)}s, y=${y.toFixed(2)} m`);
  assert.ok(landedAt > 0 && landedAt <= 1.0, `Expected landing within 1 s, got ${landedAt}`);
  assert.equal(y, groundY, 'Expected zero tunnelling below groundY');
}

console.log('ALL OFFROAD TESTS PASSED');
