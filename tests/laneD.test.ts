import { describe, expect, it } from 'vitest';
import { makeService } from './helpers';

const me = { accountId: 'akash' };

describe('the unit plan item tile', () => {
  it('carries the raise photo, so the tile leads with a picture and not the words', async () => {
    const { svc } = makeService();
    expect((await svc.seedDemo(me, {})).ok).toBe(true);
    const view = await svc.getPlanView(me, {});
    const snags = view.ok ? view.data.units.flatMap((u) => u.snags) : [];
    const withPhoto = snags.filter((s) => s.photo);
    expect(withPhoto.length).toBeGreaterThan(0);
    expect(withPhoto.every((s) => typeof s.photo!.key === 'string' && s.photo!.hint === s.rawText)).toBe(true);
  });
});

