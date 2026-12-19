import assert from 'node:assert/strict';
import {
  type CollisionOutcome,
  createTrafficAgent,
  type PlayerTrafficState,
  resolvePlayerTrafficCollisions,
  stepTrafficAgents,
} from '../src/world/TrafficAI.ts';

const ROUTE_LEN = 24000;
const DT = 1 / 60;

function makeOutcome(): CollisionOutcome {
  return {
    hitCount: 0,
    hardCrash: false,
    maxImpact: 0,
    playerDeltaS: 0,
    playerDeltaLat: 0,
    playerPushS: 0,
    playerPushLat: 0,
    playerYawImpulse: 0,
    hitAgentId: -1,
  };
}

// (a) Slow traffic car in front of fast traffic car: follower decelerates and keeps gap > 3 m, no overlap, 60 s
{
  const slow = createTrafficAgent(0, 'truck', 1, 200, 11.0);
  const fast = createTrafficAgent(1, 'coupe', 1, 160, 24.0);
  const agents = [slow, fast];
  let minGap = Infinity;
  let overlaps = 0;

  for (let i = 0; i < 60 * 60; i++) {
    // Keep checking pure IDM following behavior when fast is behind slow in same lane
    stepTrafficAgents(agents, DT, null, ROUTE_LEN, 28, undefined, false);
    const latOverlap = fast.halfWidth + slow.halfWidth - Math.abs(fast.laneOffset - slow.laneOffset);
    const lonDist = slow.distance - fast.distance;
    const bumperGap = Math.abs(lonDist) - (slow.halfLength + fast.halfLength);
    if (latOverlap > 0 && bumperGap <= 0) overlaps++;
    if (lonDist > 0 && latOverlap > 0 && bumperGap < minGap) {
      minGap = bumperGap;
    }
  }
  console.log(
    `[TRAFFIC a] slow/fast 60s: minGap=${minGap.toFixed(2)} m, overlaps=${overlaps}, fastState=${fast.state}, fastSpeed=${fast.currentSpeed.toFixed(1)} m/s`
  );
  assert.equal(overlaps, 0, `Expected 0 overlaps, got ${overlaps}`);
  assert.ok(minGap > 3.0, `Expected min gap > 3.0 m while following, got ${minGap}`);
}

// (b) Player stopped in lane: approaching traffic brakes to a stop behind it with no contact
{
  const approach = createTrafficAgent(0, 'sedan', 1, 100, 22.0);
  const agents = [approach];
  const player: PlayerTrafficState = {
    distance: 175,
    laneOffset: 2.75,
    speedAlongRoad: 0,
    speedLateral: 0,
    massKg: 1500,
    halfLength: 2.3,
    halfWidth: 0.96,
  };
  let minGap = Infinity;
  let hits = 0;
  const out = makeOutcome();

  for (let i = 0; i < 20 * 60; i++) {
    stepTrafficAgents(agents, DT, player, ROUTE_LEN, 26.5, undefined, false);
    resolvePlayerTrafficCollisions(agents, player, out);
    hits += out.hitCount;
    const gap = player.distance - approach.distance - (player.halfLength + approach.halfLength);
    if (gap < minGap) minGap = gap;
  }
  console.log(
    `[TRAFFIC b] stopped player: minGap=${minGap.toFixed(2)} m, finalSpeed=${approach.currentSpeed.toFixed(2)} m/s, state=${approach.state}, hits=${hits}`
  );
  assert.equal(hits, 0, `Expected zero contact with stopped player, got ${hits}`);
  assert.ok(minGap > 1.5, `Expected safe stopped gap > 1.5 m, got ${minGap}`);
  assert.ok(approach.currentSpeed < 0.5, `Expected approaching car to stop, got ${approach.currentSpeed}`);
}

// (c) Player rams rear of traffic car at 100 km/h: both speeds change per momentum, traffic ends Crashed/Stopped, no tunnelling
{
  const target = createTrafficAgent(0, 'sedan', 1, 120, 10.0);
  const agents = [target];
  const player: PlayerTrafficState = {
    distance: 115.6, // overlapping slightly at contact
    laneOffset: 2.75,
    speedAlongRoad: 100 / 3.6, // 27.78 m/s
    speedLateral: 0,
    massKg: 1500,
    halfLength: 2.3,
    halfWidth: 0.96,
  };
  const out = makeOutcome();
  const vP0 = player.speedAlongRoad;
  const vC0 = target.currentSpeed;

  resolvePlayerTrafficCollisions(agents, player, out);
  player.speedAlongRoad += out.playerDeltaS;
  player.distance += out.playerPushS;

  assert.ok(out.hitCount > 0, 'Expected collision to register');
  assert.ok(out.hardCrash, 'Expected >25 km/h impact to be classified as hardCrash');
  assert.ok(player.speedAlongRoad < vP0, `Expected player to slow down: ${vP0} -> ${player.speedAlongRoad}`);
  assert.ok(target.currentSpeed > vC0, `Expected traffic car to gain forward impulse: ${vC0} -> ${target.currentSpeed}`);
  assert.equal(target.state, 'crashed', 'Expected traffic car state to become crashed');
  assert.ok(target.hazardLights, 'Expected hazard lights on crashed car');
  assert.ok(player.distance < target.distance, 'Expected no tunnelling past crashed car');

  // Step 5 seconds: crashed car must brake down to a full stop
  for (let i = 0; i < 5 * 60; i++) {
    stepTrafficAgents(agents, DT, null, ROUTE_LEN, 26.5, undefined, false);
  }
  console.log(
    `[TRAFFIC c] 100 km/h ram: playerV=${vP0.toFixed(1)}->${(vP0 + out.playerDeltaS).toFixed(1)} m/s, carAfter5s=${target.currentSpeed.toFixed(2)} m/s, state=${target.state}, hazards=${target.hazardLights}`
  );
  assert.ok(target.currentSpeed < 0.1, `Expected crashed car to stop, got ${target.currentSpeed}`);
}

// (d) 10-minute free-drive simulation: zero overlaps between traffic cars and zero NaN values
{
  const agents = [
    createTrafficAgent(0, 'sedan', 1, 220, 20.0),
    createTrafficAgent(1, 'coupe', -1, 340, 21.5),
    createTrafficAgent(2, 'suv', 1, 460, 19.0),
    createTrafficAgent(3, 'van', -1, 580, 17.5),
    createTrafficAgent(4, 'sedan', 1, 700, 22.0),
    createTrafficAgent(5, 'truck', -1, 820, 16.5),
    createTrafficAgent(6, 'coupe', 1, 940, 23.0),
    createTrafficAgent(7, 'suv', -1, 1060, 18.5),
  ];
  const player: PlayerTrafficState = {
    distance: 100,
    laneOffset: 2.75,
    speedAlongRoad: 24.0,
    speedLateral: 0,
    massKg: 1500,
    halfLength: 2.3,
    halfWidth: 0.96,
  };
  let overlapCount = 0;

  for (let i = 0; i < 10 * 60 * 60; i++) {
    player.distance = Math.min(ROUTE_LEN - 200, player.distance + player.speedAlongRoad * DT);
    if (player.distance >= ROUTE_LEN - 200) player.distance = 100;

    stepTrafficAgents(agents, DT, player, ROUTE_LEN, 26.5, undefined, true);
    for (let a = 0; a < agents.length; a++) {
      const ca = agents[a];
      assert.ok(Number.isFinite(ca.distance), 'NaN distance detected');
      assert.ok(Number.isFinite(ca.currentSpeed), 'NaN speed detected');
      assert.ok(Number.isFinite(ca.laneOffset), 'NaN laneOffset detected');
      for (let b = a + 1; b < agents.length; b++) {
        const cb = agents[b];
        const latO = ca.halfWidth + cb.halfWidth - Math.abs(ca.laneOffset - cb.laneOffset);
        const lonO = ca.halfLength + cb.halfLength - Math.abs(ca.distance - cb.distance);
        if (latO > 0.05 && lonO > 0.05) overlapCount++;
      }
    }
  }
  console.log(`[TRAFFIC d] 10-min free drive (36,000 ticks): overlaps=${overlapCount}, NaNs=0`);
  assert.equal(overlapCount, 0, `Expected 0 overlaps over 10 minutes, got ${overlapCount}`);
}

console.log('ALL TRAFFIC TESTS PASSED');
