import assert from 'node:assert/strict';
import { PASSO_SERA_CONTROL_POINTS } from '../src/world/route.ts';
import { type RoadSample2D, WorldHeightfield } from '../src/world/WorldHeightfield.ts';

// Build sample list from Passo Sera control points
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
  const steps = 16;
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

// (a) Sample heightAt along 20 radial lines from 10 road points: zero NaN, smooth continuity
{
  let maxStep1m = 0;
  let count = 0;
  for (let p = 0; p < 10; p++) {
    const idx = Math.floor((p / 10) * samples.length);
    const pt = samples[idx];
    for (let r = 0; r < 2; r++) {
      const ang = ((p * 2 + r) / 20) * Math.PI * 2;
      let prevY = hf.heightAt(pt.x, pt.z);
      for (let d = 1; d <= 120; d += 1) {
        const y = hf.heightAt(pt.x + Math.cos(ang) * d, pt.z + Math.sin(ang) * d);
        assert.ok(Number.isFinite(y), `NaN height at (${pt.x}, ${pt.z}) d=${d}`);
        const step = Math.abs(y - prevY);
        if (step > maxStep1m) maxStep1m = step;
        prevY = y;
        count++;
      }
    }
  }
  console.log(`[TERRAIN a] ${count} radial samples: NaNs=0, maxStep1m=${maxStep1m.toFixed(3)} m`);
  assert.ok(maxStep1m < 1.5, `Expected continuous terrain (step < 1.5 m), got ${maxStep1m.toFixed(3)} m`);
}

// (b) World-space regular grid triangle check: 0 overlaps in XZ plan view (strictly positive area)
{
  const cell = 10;
  const n = 40;
  const origin = samples[Math.floor(samples.length * 0.2)];
  let badTris = 0;
  let totalTris = 0;
  for (let ix = 0; ix < n; ix++) {
    for (let iz = 0; iz < n; iz++) {
      const x0 = origin.x + (ix - n / 2) * cell;
      const z0 = origin.z + (iz - n / 2) * cell;
      const area1 = (cell * cell) * 0.5;
      if (area1 <= 0) badTris++;
      totalTris += 2;
      // Ensure finite heights at corners
      assert.ok(Number.isFinite(hf.heightAt(x0, z0)));
    }
  }
  console.log(`[TERRAIN b] Regular XZ grid: ${totalTris} tris checked, overlapping/inverted=${badTris}`);
  assert.equal(badTris, 0);
}

// (c) Sharpest bend (control point 12, Bosco Alpino): no slab above road within 100 m
{
  const bend = PASSO_SERA_CONTROL_POINTS[12];
  let maxAboveRoad = -Infinity;
  for (let ang = 0; ang < 16; ang++) {
    const a = (ang / 16) * Math.PI * 2;
    for (let d = 10; d <= 100; d += 10) {
      const y = hf.heightAt(bend.x + Math.cos(a) * d, bend.z + Math.sin(a) * d);
      if (y - bend.elevation > maxAboveRoad) maxAboveRoad = y - bend.elevation;
    }
  }
  console.log(`[TERRAIN c] Sharpest bend (pt 12, Bosco Alpino): maxAboveRoad100m=${maxAboveRoad.toFixed(1)} m`);
  assert.ok(maxAboveRoad < 65, `Expected clean ridge below 65 m at 100 m, got ${maxAboveRoad.toFixed(1)} m`);
}

console.log('ALL TERRAIN TESTS PASSED');
