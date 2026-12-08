// A test photo for the e2e runs: a labelled drawing of a tiled wet area, unique per call so every step photo has its
// own fingerprint. Never a grey tile with ids, so screenshots of a step read as a picture ("Test photo (drawn)").
let count = 0;
export async function testPhoto(page) {
  const n = ++count;
  const b64 = await page.evaluate((n) => {
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = 240;
    const g = c.getContext('2d');
    g.fillStyle = `hsl(${190 + ((n * 13) % 40)} 18% 90%)`;
    g.fillRect(0, 0, 320, 240);
    g.fillStyle = '#c9d3d7';
    for (let x = 32; x < 320; x += 32) g.fillRect(x, 0, 2, 190);
    for (let y = 32; y < 190; y += 32) g.fillRect(0, y, 320, 2);
    g.fillStyle = '#cfc6b8';
    g.fillRect(0, 190, 320, 50);
    g.fillStyle = '#4f8fae';
    g.fillRect(40 + (n % 5) * 8, 150, 180, 40);
    g.fillStyle = '#e5a23a';
    g.fillRect(230, 120 + (n % 7), 50, 22);
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.fillRect(0, 0, 150, 26);
    g.fillStyle = '#fff';
    g.font = '15px sans-serif';
    g.fillText('Test photo (drawn)', 8, 18);
    // A few pixels that differ per photo keep each fingerprint unique.
    for (let i = 0; i < 12; i++) {
      g.fillStyle = `rgb(${(n * 37 + i * 11) % 255},${(n * 17 + i) % 255},${(Date.now() + i) % 255})`;
      g.fillRect(300 + (i % 4), 228 + Math.floor(i / 4), 1, 1);
    }
    return c.toDataURL('image/png').split(',')[1];
  }, n);
  return { name: `photo-${n}.png`, mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}
