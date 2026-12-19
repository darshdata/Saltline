import assert from 'node:assert/strict';
import { LaunchController, type LaunchConfig } from '../src/vehicle/launchControl.ts';

const DT = 1 / 120;
const CFG: LaunchConfig = {
  launchRpm: 5000,
  clutchEngageSec: 0.18,
  gripBoost: 1.18,
  maxLaunchSec: 5.0,
};

// (a) Hold Space + W at rest for 1.5 s -> Staged, RPM = launchRpm, car held still
{
  const lc = new LaunchController();
  let last = lc.step({ speedMs: 0, wPedal: 0, sPedal: 0, spaceHeld: 1, inReverse: false, gearNumber: 1, dt: DT }, CFG);
  assert.equal(last.state, 'Armed');
  assert.equal(last.hudMessage, 'LAUNCH READY');

  for (let i = 0; i < 120 * 1.5; i++) {
    last = lc.step({ speedMs: 0, wPedal: 1, sPedal: 0, spaceHeld: 1, inReverse: false, gearNumber: 1, dt: DT }, CFG);
  }
  console.log(`[LAUNCH a] state=${last.state}, hold=${last.holdCarStill}, targetRpm=${last.targetStagedRpm}, hud="${last.hudMessage}"`);
  assert.equal(last.state, 'Staged');
  assert.equal(last.holdCarStill, true);
  assert.equal(last.targetStagedRpm, 5000);
  assert.equal(last.hudMessage, 'LAUNCH - RELEASE SPACE');
}

// (b) Release Space while W held -> Launching -> reaches 100 km/h cleanly & records best time
{
  const lc = new LaunchController();
  lc.step({ speedMs: 0, wPedal: 1, sPedal: 0, spaceHeld: 1, inReverse: false, gearNumber: 1, dt: DT }, CFG);
  lc.step({ speedMs: 0, wPedal: 1, sPedal: 0, spaceHeld: 1, inReverse: false, gearNumber: 1, dt: DT }, CFG);
  const go = lc.step({ speedMs: 0, wPedal: 1, sPedal: 0, spaceHeld: 0, inReverse: false, gearNumber: 1, dt: DT }, CFG);
  assert.equal(go.state, 'Launching');
  assert.equal(go.justLaunched, true);
  assert.equal(go.hudMessage, 'GO!');

  let v = 0;
  let finishedAt = -1;
  for (let i = 0; i < 120 * 5; i++) {
    const out = lc.step({ speedMs: v, wPedal: 1, sPedal: 0, spaceHeld: 0, inReverse: false, gearNumber: v > 15 ? 2 : 1, dt: DT }, CFG);
    v += 9.5 * out.clutchFactor * DT;
    if (out.zeroToHundredFinished) {
      finishedAt = out.lastZeroToHundredSec;
      break;
    }
  }
  console.log(`[LAUNCH b] 0-100 time=${finishedAt.toFixed(2)}s, best=${lc.bestZeroToHundredSec?.toFixed(2)}s`);
  assert.ok(finishedAt > 2.5 && finishedAt < 3.6, `Expected realistic supercar launch ~3.0s, got ${finishedAt}`);
  assert.equal(lc.bestZeroToHundredSec, finishedAt);
}

// (c) Release W before Space -> aborts to Off (no launch)
{
  const lc = new LaunchController();
  lc.step({ speedMs: 0, wPedal: 1, sPedal: 0, spaceHeld: 1, inReverse: false, gearNumber: 1, dt: DT }, CFG);
  lc.step({ speedMs: 0, wPedal: 1, sPedal: 0, spaceHeld: 1, inReverse: false, gearNumber: 1, dt: DT }, CFG);
  const aborted = lc.step({ speedMs: 0, wPedal: 0, sPedal: 0, spaceHeld: 1, inReverse: false, gearNumber: 1, dt: DT }, CFG);
  assert.equal(aborted.state, 'Off');
  console.log(`[LAUNCH c] Release W before Space -> state=${aborted.state}`);
}

// (d) Press Space at 80 km/h -> normal handbrake, never arms launch control
{
  const lc = new LaunchController();
  const out = lc.step({ speedMs: 80 / 3.6, wPedal: 1, sPedal: 0, spaceHeld: 1, inReverse: false, gearNumber: 3, dt: DT }, CFG);
  assert.equal(out.state, 'Off');
  console.log(`[LAUNCH d] Space @ 80 km/h -> state=${out.state} (handbrake only)`);
}

// (e/f) Press S during Staged OR W+S together -> aborts / never launches
{
  const lc = new LaunchController();
  lc.step({ speedMs: 0, wPedal: 1, sPedal: 0, spaceHeld: 1, inReverse: false, gearNumber: 1, dt: DT }, CFG);
  lc.step({ speedMs: 0, wPedal: 1, sPedal: 0, spaceHeld: 1, inReverse: false, gearNumber: 1, dt: DT }, CFG);
  const brakeAbort = lc.step({ speedMs: 0, wPedal: 1, sPedal: 1, spaceHeld: 1, inReverse: false, gearNumber: 1, dt: DT }, CFG);
  assert.equal(brakeAbort.state, 'Off');
  console.log(`[LAUNCH e/f] Brake during Staged / W+S -> state=${brakeAbort.state}`);
}

console.log('ALL LAUNCH TESTS PASSED');
