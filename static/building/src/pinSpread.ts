// Pins dropped close together on a plan (three punch items by the same door) would pile into one blob. This nudges
// them apart until no two are closer than `gap`, each kept inside its own room, so every number stays readable and
// tappable. Pure, no imports: tests/uiPinSpread.test.ts runs it without a browser. Stored positions never change.

export type PinAt = { x: number; y: number; box?: { x0: number; y0: number; x1: number; y1: number } };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function spreadPins(pins: PinAt[], gap: number, rounds = 16): { x: number; y: number }[] {
  const out = pins.map((p) => ({ x: p.x, y: p.y }));
  for (let k = 0; k < rounds; k++) {
    let moved = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const dx = out[j].x - out[i].x;
        const dy = out[j].y - out[i].y;
        const d = Math.hypot(dx, dy);
        if (d >= gap - 1e-9) continue;
        // Two pins on the very same spot part along a fixed angle per pin, so the result never depends on chance.
        const [ux, uy] = d > 1e-9 ? [dx / d, dy / d] : [Math.cos(j * 2.4), Math.sin(j * 2.4)];
        const push = (gap - d) / 2;
        out[i].x -= ux * push;
        out[i].y -= uy * push;
        out[j].x += ux * push;
        out[j].y += uy * push;
        moved = true;
      }
    }
    out.forEach((p, i) => {
      const b = pins[i].box;
      if (!b) return;
      p.x = clamp(p.x, b.x0, b.x1);
      p.y = clamp(p.y, b.y0, b.y1);
    });
    if (!moved) break;
  }
  return out;
}
