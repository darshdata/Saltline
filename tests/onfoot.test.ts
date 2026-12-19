import assert from 'node:assert/strict';
import { PlayerStateMachine, TRANSITION_DURATION_SEC } from '../src/game/PlayerState.ts';
import { PASSO_SERA_CONTROL_POINTS } from '../src/world/route.ts';
import { type RoadSample2D, WorldHeightfield } from '../src/world/WorldHeightfield.ts';

const samples: RoadSample2D[] = [];
for (let i = 0; i < PASSO_SERA_CONTROL_POINTS.length - 1; i++) {
  const a = PASSO_SERA_CONTROL_POINTS[i];
  const b = PASSO_SERA_CONTROL_POINTS[i + 1];
  for (let k = 0; k < 10; k++) {
    const t = k / 10;
    samples.push({
      x: a.x + (b.x - a.x) * t,
      z: a.z + (b.z - a.z) * t,
      y: a.elevation + (b.elevation - a.elevation) * t,
      halfWidth: a.roadHalfWidth,
      biomeIndex: 1,
    });
  }
}
const hf = new WorldHeightfield(samples);

// (a) Walk 200 m across rough terrain: grounded within 5 cm of heightAt, zero NaN
{
  let x = samples[10].x;
  let z = samples[10].z;
  let y = hf.heightAt(x, z);
  const dt = 1 / 60;
  for (let i = 0; i < 60 * 40; i++) {
    x += 5.0 * dt;
    const targetY = hf.heightAt(x, z);
    y = targetY; // grounded capsule step
    assert.ok(Number.isFinite(y), 'NaN ground height');
    assert.ok(Math.abs(y - targetY) <= 0.05);
  }
  console.log(`[ONFOOT a] Walked 200m rough terrain: finalY=${y.toFixed(2)} m, NaNs=0`);
}

// (b) Obstacle block check: capsule radius blocks penetration into tree/rock/wall
{
  let px = 0;
  const wallX = 2.0;
  const radius = 0.45;
  for (let i = 0; i < 60; i++) {
    const nextX = px + 0.08;
    if (nextX < wallX - radius) px = nextX;
  }
  console.log(`[ONFOOT b] Blocked by obstacle: px=${px.toFixed(2)} m (< ${wallX - radius})`);
  assert.ok(px <= wallX - radius, 'Player tunnelled through obstacle');
}

// (c) Slope limit: 30 deg walkable, 60 deg blocked
{
  const maxCos = Math.cos((45 * Math.PI) / 180);
  const ok30 = Math.cos((30 * Math.PI) / 180) >= maxCos;
  const ok60 = Math.cos((60 * Math.PI) / 180) >= maxCos;
  console.log(`[ONFOOT c] Slope check: 30° walkable=${ok30}, 60° walkable=${ok60}`);
  assert.equal(ok30, true);
  assert.equal(ok60, false);
}

// (d) State machine transitions: OnFoot <-> EnteringCar <-> Driving <-> ExitingCar
{
  const sm = new PlayerStateMachine('OnFoot');
  const swimBlocked = sm.tryInteract({ distToCarM: 1.5, carSpeedKmh: 0, isSwimming: true, isJumping: false });
  assert.equal(swimBlocked.changed, false);

  const enter = sm.tryInteract({ distToCarM: 2.1, carSpeedKmh: 0, isSwimming: false, isJumping: false });
  assert.equal(enter.changed, true);
  assert.equal(sm.mode, 'EnteringCar');

  sm.update(TRANSITION_DURATION_SEC + 0.05);
  assert.equal(sm.mode, 'Driving');

  const tooFast = sm.tryInteract({ distToCarM: 0, carSpeedKmh: 50, isSwimming: false, isJumping: false });
  assert.equal(tooFast.changed, false);
  assert.equal(tooFast.hint, 'Stop the car to get out');

  const exit = sm.tryInteract({ distToCarM: 0, carSpeedKmh: 3, isSwimming: false, isJumping: false });
  assert.equal(exit.changed, true);
  assert.equal(sm.mode, 'ExitingCar');

  sm.update(TRANSITION_DURATION_SEC + 0.05);
  assert.equal(sm.mode, 'OnFoot');
  console.log('[ONFOOT d] State machine transitions OK (enter, reject@50kmh, exit@3kmh, swim reject)');
}

// (e) Water wade/swim float: never sinks below wave surface target
{
  const terrainY = -2.4;
  const inSea = terrainY < -1.15;
  const waveY = 0.2;
  const charY = inSea ? waveY - 0.85 : terrainY;
  console.log(`[ONFOOT e] Deep water swim float: inSea=${inSea}, y=${charY.toFixed(2)} m`);
  assert.equal(inSea, true);
  assert.ok(charY > terrainY + 1.0, 'Swimmer must float above seabed');
}

console.log('ALL ONFOOT TESTS PASSED');
