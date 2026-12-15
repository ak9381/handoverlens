// A test photo for the e2e runs, unique per call so every step photo has its own fingerprint (a few dark blocks
// along its label).
// With a kind that has an AI sample photo in static/building/public/seed (the fictional DemoDev demo's own samples),
// the photo is that sample from set e with "AI sample" written into the picture, because an uploaded photo gets no
// label from the UI. Set e is the e2e owner report's own room (a hall bath with a glass screen over a tub), so it
// never repeats a seeded item's photos (sets a to d). With no kind, or a kind that has no sample, it is a labelled
// drawing of a tiled wet area ("Test photo (drawn)"). Never a real site or a real person.
// muster and muster2: the daily crew count photos (crews seen from behind, no faces), one per contractor.
export const SAMPLE_KINDS = ['damp', 'opened', 'pipe', 'repair', 'gauge', 'membrane', 'ponding', 'tiles', 'muster', 'muster2'];
/** The sample that suits each step of the demo's wet-area procedure (MS-WP-03): 7 the ponding test, 8 the finished tile. */
export const WET_AREA_STEP_KIND = { 1: 'damp', 2: 'opened', 3: 'pipe', 4: 'repair', 5: 'gauge', 6: 'membrane', 7: 'ponding', 8: 'tiles' };

let count = 0;
export async function testPhoto(page, kind) {
  const n = ++count;
  const sample = SAMPLE_KINDS.includes(kind) ? `seed/${kind}-e.jpg` : null;
  const b64 = await page.evaluate(async ({ n, sample }) => {
    const c = document.createElement('canvas');
    c.width = 480;
    c.height = 360;
    const g = c.getContext('2d');
    // The label sits top centre: a square crop of the photo (the step tiles) keeps it whole, and the app's own
    // time and name stamp along the bottom edge never prints over it.
    const label = (words) => {
      g.font = '600 15px sans-serif';
      const w = Math.ceil(g.measureText(words).width) + 16;
      const x = Math.round((c.width - w) / 2);
      g.fillStyle = 'rgba(0,0,0,0.66)';
      g.fillRect(x, 0, w, 26);
      g.fillStyle = '#fff';
      g.fillText(words, x + 8, 17);
      // Dark blocks along the label's lower edge that differ per photo keep each fingerprint unique, even after
      // the app re-encodes the photo, without drawing anything a reader would notice.
      const stamp = Date.now();
      for (let i = 0; i < 12; i++) {
        g.fillStyle = `rgb(${(n * 37 + i * 53) % 64},${(n * 23 + i * 17 + (stamp >> (i % 8))) % 64},${(stamp + i * 29 + n * 7) % 64})`;
        g.fillRect(x + i * 6, 22, 6, 4);
      }
    };
    let drawn = !sample;
    if (sample) {
      try {
        const bmp = await createImageBitmap(await (await fetch(sample)).blob());
        // Fill the frame, cropping the longer side around the middle.
        const scale = Math.max(c.width / bmp.width, c.height / bmp.height);
        g.drawImage(bmp, (c.width - bmp.width * scale) / 2, (c.height - bmp.height * scale) / 2, bmp.width * scale, bmp.height * scale);
        label('AI sample');
      } catch {
        drawn = true;
      }
    }
    if (drawn) {
      g.fillStyle = `hsl(${190 + ((n * 13) % 40)} 18% 90%)`;
      g.fillRect(0, 0, 480, 360);
      g.fillStyle = '#c9d3d7';
      for (let x = 48; x < 480; x += 48) g.fillRect(x, 0, 3, 285);
      for (let y = 48; y < 285; y += 48) g.fillRect(0, y, 480, 3);
      g.fillStyle = '#cfc6b8';
      g.fillRect(0, 285, 480, 75);
      g.fillStyle = '#4f8fae';
      g.fillRect(60 + (n % 5) * 12, 225, 270, 60);
      g.fillStyle = '#e5a23a';
      g.fillRect(345, 180 + (n % 7), 75, 33);
      label('Test photo (drawn)');
    }
    return c.toDataURL('image/png').split(',')[1];
  }, { n, sample });
  return { name: `photo-${n}.png`, mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}
