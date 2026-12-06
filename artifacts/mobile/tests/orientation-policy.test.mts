import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  overlayRotationDeg,
  panelRotationDeg,
  resolveTopEditStrategy,
} from '../src/lib/orientation-policy.ts';

describe('orientation policy', () => {
  it('uses screen inversion when PORTRAIT_DOWN is supported and upright sheet fallback otherwise', () => {
    assert.deepEqual(resolveTopEditStrategy(true), { kind: 'invert_screen' });
    assert.deepEqual(resolveTopEditStrategy(false), { kind: 'upright_sheet' });
  });

  it('rotates panels and overlays to face the caller in both portrait_up and portrait_down', () => {
    assert.equal(panelRotationDeg('top', 'portrait_up'), 180);
    assert.equal(panelRotationDeg('bottom', 'portrait_up'), 0);
    assert.equal(overlayRotationDeg('top', 'portrait_up'), 180);
    assert.equal(overlayRotationDeg('bottom', 'portrait_up'), 0);

    // When inverted to portrait_down, top half is upright and bottom half is rotated 180deg.
    assert.equal(panelRotationDeg('top', 'portrait_down'), 0);
    assert.equal(panelRotationDeg('bottom', 'portrait_down'), 180);
    assert.equal(overlayRotationDeg('top', 'portrait_down'), 0);
    assert.equal(overlayRotationDeg('bottom', 'portrait_down'), 180);
  });
});
