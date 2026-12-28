import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  computeBlendedShapeLeans,
  evaluateLightingAndFramingStats,
  formatBlendedShapeLeansLabel,
  HEADWEAR_CUE_META,
  STENCIL_OPTIONS,
  STENCIL_SHAPE_PATHS,
} from './hybridFaceGeometry.ts';

test('evaluateLightingAndFramingStats approves balanced front-lit portraits', () => {
  const report = evaluateLightingAndFramingStats({
    meanLuma: 142,
    centerLuma: 150,
    edgeLuma: 130,
    stdDevLuma: 48,
    width: 900,
    height: 1200,
  });
  assert.equal(report.status, 'good');
  assert.equal(report.needsRetakeHint, false);
  assert.ok(report.framingScore >= 0.85);
});

test('evaluateLightingAndFramingStats flags dim and backlit framing clearly', () => {
  const dim = evaluateLightingAndFramingStats({
    meanLuma: 42,
    centerLuma: 38,
    edgeLuma: 45,
    stdDevLuma: 22,
    width: 900,
    height: 1200,
  });
  assert.equal(dim.status, 'dim');
  assert.equal(dim.needsRetakeHint, true);

  const backlit = evaluateLightingAndFramingStats({
    meanLuma: 145,
    centerLuma: 92,
    edgeLuma: 190,
    stdDevLuma: 52,
    width: 900,
    height: 1200,
  });
  assert.equal(backlit.status, 'backlit');
  assert.equal(backlit.needsRetakeHint, true);
});

test('computeBlendedShapeLeans always sums to 100% and uses facial ratio hints', () => {
  const oval = computeBlendedShapeLeans('Oval', 88);
  assert.equal(oval.length, 2);
  assert.equal(oval[0].pct + oval[1].pct, 100);
  assert.equal(oval[0].shape, 'Oval');
  assert.equal(oval[1].shape, 'Oblong');
  assert.equal(formatBlendedShapeLeansLabel(oval), `${oval[0].pct}% Oval / ${oval[1].pct}% Oblong`);

  const ovalWideJaw = computeBlendedShapeLeans('Oval', 82, {
    foreheadWidth: 100,
    cheekboneWidth: 110,
    jawWidth: 102,
    faceLength: 138,
  });
  assert.equal(ovalWideJaw[0].pct + ovalWideJaw[1].pct, 100);
  assert.equal(ovalWideJaw[1].shape, 'Square');
});

test('stencil paths and headwear cues cover all supported overlays', () => {
  assert.deepEqual(
    STENCIL_OPTIONS,
    ['Off', 'Oval', 'Round', 'Square', 'Diamond', 'Heart', 'Oblong']
  );
  for (const shape of ['Oval', 'Round', 'Square', 'Diamond', 'Heart', 'Oblong'] as const) {
    assert.ok(STENCIL_SHAPE_PATHS[shape].d.startsWith('M'));
  }
  for (const cue of ['hijab', 'durag', 'cap', 'braids', 'beard'] as const) {
    assert.ok(HEADWEAR_CUE_META[cue].guidance.length > 10);
  }
});
