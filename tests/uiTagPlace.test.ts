// The money lens's tags beside the 3D tower (live 17 Dec: "1302 $1,100" sat on the red unit; 1003 and 0903 floated with
// no unit): every tag stands outside the drawing, inside the frame, never on another tag.
import { describe, expect, it } from 'vitest';
import { behindTower, placeTags, rowCount, rowTags, type TagAt } from '../static/building/src/tagPlace';

const frame = { width: 780, height: 360 };
const overlap = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('tags in columns beside the drawing', () => {
  const edges = { left: 300, right: 520 };
  const tags: TagAt[] = [
    { x: 330, y: 60, side: -1, w: 98, h: 24 },
    { x: 500, y: 140, side: 1, w: 48, h: 24 },
    { x: 500, y: 150, side: 1, w: 48, h: 24 },
    { x: 340, y: 250, side: -1, w: 48, h: 24 },
    { x: 340, y: 262, side: -1, w: 48, h: 24 },
  ];
  const out = placeTags(tags, frame, edges);
  const boxes = out.map((p, i) => ({ ...p, w: tags[i].w, h: tags[i].h }));
  it('a left tag ends at the drawing, a right tag starts after it', () => {
    boxes.forEach((b, i) => (tags[i].side < 0 ? expect(b.x + b.w).toBeLessThanOrEqual(edges.left) : expect(b.x).toBeGreaterThanOrEqual(edges.right)));
  });
  it('no two tags overlap, and each stays inside the frame', () => {
    for (let i = 0; i < boxes.length; i++) {
      expect(boxes[i].y).toBeGreaterThanOrEqual(0);
      expect(boxes[i].y + boxes[i].h).toBeLessThanOrEqual(frame.height);
      for (let j = i + 1; j < boxes.length; j++) expect(overlap(boxes[i], boxes[j])).toBe(false);
    }
  });
  it('a lone tag sits level with its unit', () => expect(out[0].y + 12).toBe(60));
  it('a tag with no room on its side takes the other', () => {
    const [p] = placeTags([{ x: 20, y: 100, side: -1, w: 98, h: 24 }], frame, { left: 40, right: 300 });
    expect(p.x).toBeGreaterThanOrEqual(300);
  });
  it('a column longer than the frame keeps its last tag inside', () => {
    const many = Array.from({ length: 6 }, (_, i): TagAt => ({ x: 500, y: 330 + i, side: 1, w: 48, h: 24 }));
    const o = placeTags(many, frame, edges);
    expect(Math.max(...o.map((p) => p.y + 24))).toBeLessThanOrEqual(frame.height);
  });
});

describe('tags in rows above the drawing (a narrow frame)', () => {
  const narrow = { width: 307, height: 325 };
  const tags: TagAt[] = [
    { x: 250, y: 200, side: 1, w: 98, h: 24 },
    { x: 60, y: 210, side: -1, w: 98, h: 24 },
  ];
  it('one row when they fit, each above the drawing, in screen order, none overlapping', () => {
    expect(rowCount(tags.map((t) => t.w), narrow.width)).toBe(1);
    const out = rowTags(tags, narrow, 150);
    for (const p of out) expect(p.y + 24).toBeLessThanOrEqual(150);
    expect(out[1].x).toBeLessThan(out[0].x);
    expect(overlap({ ...out[0], w: 98, h: 24 }, { ...out[1], w: 98, h: 24 })).toBe(false);
    for (const p of out) expect(p.x + 98).toBeLessThanOrEqual(narrow.width);
  });
  it('wraps to a second row when they do not fit', () => {
    const wide = [...tags, { x: 150, y: 200, side: 1 as const, w: 98, h: 24 }, { x: 200, y: 200, side: 1 as const, w: 98, h: 24 }];
    expect(rowCount(wide.map((t) => t.w), narrow.width)).toBe(2);
    const out = rowTags(wide, narrow, 150);
    for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) expect(overlap({ ...out[i], w: 98, h: 24 }, { ...out[j], w: 98, h: 24 })).toBe(false);
  });
});

// Live 17 Dec: after closing a piece, "1302 $1,100" pointed into the grey tower with its unit's blocks out of sight.
describe('a unit behind the tower shows no tag', () => {
  const box = { w: 40, d: 30, top: 60 };
  it('a block end on the far side of the tower is hidden; on the near side it is not', () => {
    const cam = { x: 100, y: 40, z: 100 };
    expect(behindTower(cam, { x: -25, y: 30, z: 0 }, box)).toBe(true);
    expect(behindTower(cam, { x: 25, y: 30, z: 0 }, box)).toBe(false);
  });
  it('seen from above the roof, a point on a lower floor beside the tower is not hidden', () => {
    expect(behindTower({ x: -40, y: 200, z: 5 }, { x: -25, y: 10, z: 0 }, box)).toBe(false);
    expect(behindTower({ x: 30, y: 200, z: 5 }, { x: -25, y: 10, z: 0 }, box)).toBe(true);
  });
  it('a lower top (floors lifted away) lets the camera see over it', () => {
    const cam = { x: 100, y: 40, z: 0 };
    expect(behindTower(cam, { x: -25, y: 39, z: 0 }, box)).toBe(true);
    expect(behindTower(cam, { x: -25, y: 39, z: 0 }, { ...box, top: 20 })).toBe(false);
  });
});
