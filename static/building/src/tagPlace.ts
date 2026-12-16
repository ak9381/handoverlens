// The money lens's unit tags, laid out on screen beside the 3D tower: a column left of the drawing and one right of it,
// each tag at its unit's height where it can be, never on top of another tag. Pure, no imports: tests/uiTagPlace.test.ts
// runs it without a browser. Tower3D's MoneyRig draws a leader from each tag to its unit.

/** A tag's leader end on screen (x, y, px), the side of the drawing it stands on, and its own size. */
export type TagAt = { x: number; y: number; side: -1 | 1; w: number; h: number };

/**
 * Top-left corner of each tag, in the order given. edges: the drawing's left and right on screen (the gap already
 * taken off), so a left tag ends at edges.left and a right tag starts at edges.right. A tag with no room on its own side
 * takes the other when that has room. gap: the least space between two tags in a column.
 */
export function placeTags(tags: TagAt[], frame: { width: number; height: number }, edges: { left: number; right: number }, pad = 8, gap = 6): { x: number; y: number }[] {
  const fitsLeft = (t: TagAt) => edges.left - t.w >= pad;
  const fitsRight = (t: TagAt) => edges.right + t.w <= frame.width - pad;
  const side = tags.map((t) => (t.side < 0 ? (fitsLeft(t) || !fitsRight(t) ? -1 : 1) : fitsRight(t) || !fitsLeft(t) ? 1 : -1));
  const out = tags.map((t, i) => ({
    x: side[i] < 0 ? Math.max(pad, edges.left - t.w) : Math.min(frame.width - pad - t.w, edges.right),
    y: t.y - t.h / 2,
  }));
  for (const s of [-1, 1]) {
    const col = tags.map((_, i) => i).filter((i) => side[i] === s).sort((a, b) => tags[a].y - tags[b].y);
    // Down the column: each tag at least a gap below the one above it.
    for (let k = 1; k < col.length; k++) out[col[k]].y = Math.max(out[col[k]].y, out[col[k - 1]].y + tags[col[k - 1]].h + gap);
    // Then up from the frame's foot, so the last tag stays inside; then the head of the frame wins.
    let floor = frame.height - pad;
    for (let k = col.length - 1; k >= 0; k--) {
      out[col[k]].y = Math.min(out[col[k]].y, floor - tags[col[k]].h);
      floor = out[col[k]].y - gap;
    }
    for (const i of col) out[i].y = Math.max(out[i].y, pad);
  }
  return out;
}

/** How many rows the tags take across a frame w px wide (rowTags's own wrap). */
export function rowCount(widths: number[], width: number, pad = 8, gap = 6): number {
  let rows = widths.length ? 1 : 0;
  let x = pad;
  for (const w of widths) {
    if (x > pad && x + w > width - pad) {
      rows++;
      x = pad;
    }
    x += w + gap;
  }
  return rows;
}

/**
 * The narrow frame's layout (the money lens beside its bars has no room for two columns): the tags in rows above the
 * drawing, left to right in the order of their units on screen, each as near above its unit as the row allows. top:
 * the drawing's top on screen (the gap already taken off); the last row ends there.
 */
export function rowTags(tags: TagAt[], frame: { width: number; height: number }, top: number, pad = 8, gap = 6): { x: number; y: number }[] {
  const order = tags.map((_, i) => i).sort((a, b) => tags[a].x - tags[b].x);
  // Greedy rows in screen order, then the rows stacked upward from the drawing's top.
  const rows: number[][] = [];
  let x = pad;
  for (const i of order) {
    if (!rows.length || (x > pad && x + tags[i].w > frame.width - pad)) {
      rows.push([]);
      x = pad;
    }
    rows[rows.length - 1].push(i);
    x += tags[i].w + gap;
  }
  const out = tags.map(() => ({ x: 0, y: 0 }));
  const h = Math.max(0, ...tags.map((t) => t.h));
  rows.forEach((row, r) => {
    const y = Math.max(pad, top - (rows.length - r) * (h + gap) + gap);
    // Each tag centred over its unit, then pushed right off the one before it, then back left off the frame's edge.
    let at = pad;
    for (const i of row) {
      out[i] = { x: Math.max(at, tags[i].x - tags[i].w / 2), y };
      at = out[i].x + tags[i].w + gap;
    }
    let edge = frame.width - pad;
    for (let k = row.length - 1; k >= 0; k--) {
      const i = row[k];
      out[i].x = Math.max(pad, Math.min(out[i].x, edge - tags[i].w));
      edge = out[i].x - gap;
    }
  });
  return out;
}

/**
 * True when the straight line from the camera to a point crosses the tower's box first (both in the tower's own frame,
 * centred on its axis, ground at 0): the point is hidden behind the tower. top: the tower's height as drawn (a picked
 * floor lifts the ones above it away).
 */
export function behindTower(cam: { x: number; y: number; z: number }, end: { x: number; y: number; z: number }, box: { w: number; d: number; top: number }): boolean {
  let t0 = 0;
  let t1 = 0.98;
  const lo = [-box.w / 2, 0, -box.d / 2];
  const hi = [box.w / 2, box.top, box.d / 2];
  const a = [cam.x, cam.y, cam.z];
  const d = [end.x - cam.x, end.y - cam.y, end.z - cam.z];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (a[i] < lo[i] || a[i] > hi[i]) return false;
      continue;
    }
    let ta = (lo[i] - a[i]) / d[i];
    let tb = (hi[i] - a[i]) / d[i];
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 > t1) return false;
  }
  return true;
}
