// The QA walk checklist (M1, owner 7 Dec): QA opens Walk Unit 1204 from the unit view, goes room by room, one
// room per screen; Pass, Fail (a photo, then an item raised at that unit, room and point) or Not checked; the room plan
// fills as rooms are checked; Finish saves who and when on the unit. Then the edges: only QA walks, a fail needs a
// photo, a raised point cannot be raised twice, a double tap, a reload mid walk, the tower colours unchanged, 390 px.
// Run: k6 run e2e/k6/qa-walk.js (HL_ONLY=journey runs one group).
import { browser } from 'k6/browser';
import { BASE, browserScenario, thresholds, openPage, timed, text, count, ok, until, call, pickPhoto, seedPhoto, shiftSoFar, sideways } from './lib.js';

const ACTIONS = ['walk-pass', 'walk-fail-raise', 'walk-finish'];
const t = thresholds(ACTIONS);
delete t.browser_web_vital_lcp;
export const options = { scenarios: { walk: browserScenario({ maxDuration: '10m' }) }, thresholds: t };

const SHOT = seedPhoto(open, 'damp');
const UNIT = '?mock&reset&role=qa&floor=12&flat=A-12-1204&plan=1';
const walk = async (page) => {
  const r = await call(page, 'getQaWalk', { unitId: 'A-12-1204' });
  return r.ok ? r.data : undefined;
};
const pct = (page, room) => page.evaluate((r) => Number(document.querySelector(`[data-testid="walk-plan"] [data-room="${r}"]`)?.getAttribute('data-pct') ?? -1), room);

/** 1. The whole walk from the unit view: the plan, one room per screen, pass, fail with a photo, finish. */
async function journey() {
  const { context, page, errors } = await openPage(browser, UNIT, '[data-testid="flat-plan"]', { width: 390, name: 'unit' });
  try {
    const towerBefore = await call(page, 'getPlanView', {});
    await page.getByTestId('walk-open').click();
    await page.locator('[data-testid="qa-walk"][data-screen="plan"]').waitFor();
    ok(/Walk Unit 1204/.test(await text(page, '.hl-walk-title')), 'journey: the walk opens as Walk Unit 1204');
    const rooms = await page.locator('[data-testid="walk-plan"] .hl-walkroom').count();
    ok(rooms === 8, `journey: the plan shows the 8 rooms of Type B from the property book (${rooms})`);
    await page.getByTestId('walk-start').click();
    await page.locator('[data-testid="qa-walk"][data-screen="room"]').waitFor();
    const room = await page.locator('[data-testid="qa-walk"]').getAttribute('data-room');
    ok(room === 'Balcony', `journey: one room per screen, starting with the first (${room})`);
    ok((await count(page, '.hl-walkpoint')) === 4 && (await count(page, '[data-testid="point-railing"]')) === 1, 'journey: the balcony shows its own check points (railing, drain, door, light)');
    await timed('walk-pass', () => page.getByTestId('point-railing-pass').click(), () => until(page, () => document.querySelector('[data-testid="point-railing"]')?.getAttribute('data-mark') === 'pass'));
    await page.getByTestId('point-drain-none').click();
    await until(page, () => document.querySelector('[data-testid="point-drain"]')?.getAttribute('data-mark') === 'none');
    await page.getByTestId('point-light-fail').click();
    ok((await page.getByTestId('walk-fail-raise').getAttribute('disabled')) !== null, 'journey: Raise waits for a photo');
    await pickPhoto(page, '[data-testid="walk-fail-file"]', SHOT);
    await page.locator('.hl-walkfail-shot').waitFor();
    await page.getByTestId('walk-fail-words').fill('Cover is cracked');
    await timed('walk-fail-raise', () => page.getByTestId('walk-fail-raise').click(), () => until(page, () => !!document.querySelector('[data-testid="point-light-key"]')));
    const key = await text(page, '[data-testid="point-light-key"]');
    const c = await call(page, 'getSnagChain', { issueKey: key });
    ok(c.ok && c.data.snag.unitId === 'A-12-1204' && c.data.snag.room === 'Balcony' && c.data.snag.discipline === 'electrical' && /^Light fixture in Balcony failed the site walk: Cover is cracked$/.test(c.data.snag.rawText) && !!c.data.snag.photoKey, `journey: the fail raised ${key} prefilled with unit, room, point and the photo`);
    ok(/sent to VoltLine Electric/.test(await text(page, '[data-testid="walk-msg"]')), 'journey: the line says where the item went');
    ok((await count(page, '[data-testid="walk-plan-mini"] .hl-walkroom.at.failed')) === 1, 'journey: the small plan marks this room as failed');
    await page.getByTestId('walk-next').click();
    await until(page, () => document.querySelector('[data-testid="qa-walk"]')?.getAttribute('data-room') === 'Kitchen');
    ok(true, 'journey: Next room goes to the Kitchen');
    await page.getByTestId('walk-back').click();
    await page.locator('[data-testid="qa-walk"][data-screen="plan"]').waitFor();
    const bal = await pct(page, 'Balcony');
    ok(bal === 50, `journey: the Balcony tile fills to 2 of 4 checked (${bal}%)`);
    await timed('walk-finish', () => page.getByTestId('walk-finish').click(), () => page.getByTestId('walk-last').waitFor());
    ok(/Walked .* by .*: 1 passed, 1 failed\./.test(await text(page, '[data-testid="walk-last"]')), `journey: the finish says who, when and the counts ("${await text(page, '[data-testid="walk-last"]')}")`);
    const w = await walk(page);
    ok(w && w.last && w.last.failed.includes(key) && w.rooms.every((r) => r.checked === 0), 'journey: the walk is saved on the unit and the next one starts clean');
    await page.getByTestId('walk-close').click();
    await page.getByTestId('unit-walked').waitFor();
    ok(/The site engineer walked it/.test(await text(page, '[data-testid="unit-walked"]')), 'journey: the unit details say it was walked');
    // The owner's rule: the tower colour is the items' colour. The walk itself adds none (the raised item counts as open).
    const towerAfter = await call(page, 'getPlanView', {});
    const u0 = towerBefore.data.units.find((u) => u.unitId === 'A-12-1203');
    const u1 = towerAfter.data.units.find((u) => u.unitId === 'A-12-1203');
    ok(u0.worst === u1.worst, `journey: a unit with no items keeps its colour (${u0.worst} then ${u1.worst})`);
    const e = await errors();
    ok(e.length === 0, `journey: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** 2. A tap on a room in the walk's plan opens that room; the item panel stays calm (the walk starts from the unit). */
async function fromPlan() {
  const { context, page, errors } = await openPage(browser, UNIT, '[data-testid="flat-plan"]', { name: 'unit' });
  try {
    await page.getByTestId('walk-open').click();
    await page.locator('[data-testid="qa-walk"][data-screen="plan"]').waitFor();
    await page.locator('[data-testid="walk-plan"] [data-room="Kitchen"]').click();
    await until(page, () => document.querySelector('[data-testid="qa-walk"]')?.getAttribute('data-room') === 'Kitchen');
    ok((await count(page, '[data-testid="point-cabinets"]')) === 1, 'plan: tapping a room on the plan opens that room');
    await page.goto(BASE + '?mock&role=qa&view=panel&issue=HL-3', { waitUntil: 'load' });
    await page.getByTestId('chain').waitFor();
    ok((await count(page, '[data-testid="walk-open"]')) === 0, 'plan: the item panel adds no walk button');
    const e = await errors();
    ok(e.length === 0, `plan: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

/** Edges: only QA walks; server refusals; a double tap on Raise; a reload keeps the marks; 390 px, no shift. */
async function edges() {
  const { context, page, errors } = await openPage(browser, '?mock&reset&role=approver&view=panel&issue=HL-3', '[data-testid="chain"]', { width: 390, name: 'panel' });
  try {
    const wit = await call(page, 'markWalkPoint', { unitId: 'A-12-1204', room: 'Kitchen', point: 'cabinets', mark: 'pass' });
    ok(!wit.ok && wit.error.code === 'FORBIDDEN_ROLE', `edge: the approver cannot mark a point (${wit.ok ? 'marked' : wit.error.code})`);
    await call(page, 'setPersonaView', { persona: 'contractor', company: 'AquaSeal Contractors' });
    const crew = await call(page, 'getQaWalk', { unitId: 'A-12-1204' });
    ok(!crew.ok, `edge: a contractor cannot read the walk (${crew.ok ? 'read' : crew.error.code})`);
    await call(page, 'setPersonaView', { persona: 'developer' });
    await call(page, 'setActingRole', { role: 'qa' });
    const nophoto = await call(page, 'walkFail', { unitId: 'A-12-1204', room: 'Kitchen', point: 'faucet', words: 'drips' });
    ok(!nophoto.ok && /photo/.test(nophoto.error.message), `edge: a fail without a photo is refused (${nophoto.ok ? 'raised' : nophoto.error.message})`);
    const badRoom = await call(page, 'markWalkPoint', { unitId: 'A-12-1204', room: 'Garage', point: 'walls', mark: 'pass' });
    ok(!badRoom.ok, 'edge: a room not in the unit is refused');
    const empty = await call(page, 'finishQaWalk', { unitId: 'A-12-1204' });
    ok(!empty.ok, 'edge: finishing with nothing checked is refused');

    await page.goto(BASE + UNIT, { waitUntil: 'load' });
    await page.getByTestId('flat-plan').waitFor();
    // The unit view's own load settles first; the check is about the walk's screens.
    await page.waitForTimeout(1500);
    const base = (await shiftSoFar(page)).total;
    await page.getByTestId('walk-open').click();
    await page.getByTestId('walk-start').click();
    await page.getByTestId('point-railing-pass').click();
    await until(page, () => document.querySelector('[data-testid="point-railing"]')?.getAttribute('data-mark') === 'pass');
    await page.getByTestId('point-slider-fail').click();
    await pickPhoto(page, '[data-testid="walk-fail-file"]', SHOT);
    await page.locator('.hl-walkfail-shot').waitFor();
    await page.getByTestId('walk-fail-raise').dblclick();
    await until(page, () => !!document.querySelector('[data-testid="point-slider-key"]'));
    await page.waitForTimeout(600);
    const pv = await call(page, 'getPlanView', {});
    const fails = pv.data.units.find((u) => u.unitId === 'A-12-1204').snags.filter((s) => /^Door and seal in Balcony/.test(s.rawText));
    ok(fails.length === 1, `edge: a double tap on Raise makes one item (${fails.length})`);
    const again = await call(page, 'walkFail', { unitId: 'A-12-1204', room: 'Balcony', point: 'slider', dataUrl: `data:image/jpeg;base64,${SHOT.buffer}` });
    ok(!again.ok && /Already raised/.test(again.error.message), 'edge: a raised point is not raised twice');
    const side = await sideways(page);
    ok(side.scroll <= 0, `edge: 390 px, the room screen has no sideways scroll (${side.scroll} px ${side.wide.join(', ')})`);
    const shift = await shiftSoFar(page);
    ok(shift.total - base === 0, `edge: no layout shift through the walk (${(shift.total - base).toFixed(3)} ${shift.big})`);
    // A reload mid walk keeps the marks (they are saved on each tap).
    await page.goto(BASE + '?mock&role=qa&floor=12&flat=A-12-1204&plan=1', { waitUntil: 'load' });
    await page.getByTestId('flat-plan').waitFor();
    await page.getByTestId('walk-open').click();
    await page.locator('[data-testid="qa-walk"][data-screen="plan"]').waitFor();
    ok((await pct(page, 'Balcony')) === 50, 'edge: after a reload the Balcony still shows 2 of 4 checked');
    const e = await errors();
    ok(e.length === 0, `edge: no console errors (${e.join(' | ')})`);
  } finally {
    await context.close();
  }
}

const GROUPS = { journey, fromPlan, edges };
export default async function () {
  for (const [name, fn] of Object.entries(GROUPS)) {
    if (__ENV.HL_ONLY && __ENV.HL_ONLY !== name) continue;
    try {
      await fn();
    } catch (e) {
      ok(false, `${name} finished without an error (${String(e).slice(0, 300)})`);
    }
  }
}
