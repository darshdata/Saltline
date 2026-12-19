import assert from 'node:assert/strict';
import { PASSO_SERA_CONTROL_POINTS } from '../src/world/route.ts';
import { type RoadSample2D, WorldHeightfield } from '../src/world/WorldHeightfield.ts';

const samples: RoadSample2D[] = [];
const biomeToIdx: Record<string, number> = {
  alpine_lake: 0,
  alpine_forest: 1,
  high_pass: 2,
  vineyards: 3,
  coastal_cliff: 4,
  coastal_town: 5,
};
for (let i = 0; i < PASSO_SERA_CONTROL_POINTS.length - 1; i++) {
  const a = PASSO_SERA_CONTROL_POINTS[i];
  const b = PASSO_SERA_CONTROL_POINTS[i + 1];
  const steps = 20;
  for (let k = 0; k < steps; k++) {
    const t = k / steps;
    samples.push({
      x: a.x + (b.x - a.x) * t,
      z: a.z + (b.z - a.z) * t,
      y: a.elevation + (b.elevation - a.elevation) * t,
      halfWidth: a.roadHalfWidth + (b.roadHalfWidth - a.roadHalfWidth) * t,
      biomeIndex: biomeToIdx[a.biome] ?? 1,
    });
  }
}

const hf = new WorldHeightfield(samples);

// (a) Whole-route scan: terrain in road corridor NEVER rises above road surface
{
  let violations = 0;
  let worstDiff = -Infinity;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const ty = hf.heightAt(s.x, s.z);
    const diff = ty - s.y;
    if (diff > worstDiff) worstDiff = diff;
    if (diff > 0.0) violations++;
  }
  console.log(
    `[WORLD a] Full 24 km centerline scan (${samples.length} pts): violationsAboveRoad=${violations}, worstDiff=${worstDiff.toFixed(3)} m`
  );
  assert.equal(violations, 0, `Terrain rose above road at ${violations} points (worst=${worstDiff.toFixed(2)} m)`);
}

// (b) Camera line-of-sight scan along whole route (6 m behind, 2.2 m above car)
{
  let blocked = 0;
  for (let i = 1; i < samples.length; i++) {
    const prev = samples[i - 1];
    const cur = samples[i];
    const dx = cur.x - prev.x;
    const dz = cur.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    const camX = cur.x - (dx / len) * 6.0;
    const camZ = cur.z - (dz / len) * 6.0;
    const camY = cur.y + 2.2;
    const groundY = hf.heightAt(camX, camZ);
    if (camY < groundY + 0.5) blocked++;
  }
  console.log(`[WORLD b] Camera LOS scan (${samples.length - 1} pts): blocked=${blocked}`);
  assert.equal(blocked, 0, `Camera occluded by terrain at ${blocked} points`);
}

// (c) Stage 2 Bosco Alpino (4.3 km area) edge check: terrain within 8 m of centerline stays below road + 0.5 m
{
  let edgeViolations = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (s.biomeIndex !== 1) continue;
    for (const ox of [-6, 0, 6]) {
      const ty = hf.heightAt(s.x + ox, s.z);
      if (ty > s.y + 0.5) edgeViolations++;
    }
  }
  console.log(`[WORLD c] Bosco Alpino corridor edge check: violations=${edgeViolations}`);
  assert.equal(edgeViolations, 0);
}

console.log('ALL WORLD TESTS PASSED');
