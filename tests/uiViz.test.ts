// The Bills tab's reason chips: each hold reason from the server gets 1 to 3 words and an icon.
import { describe, expect, it } from 'vitest';
import { reasonShort } from '../static/building/src/reasons';

describe('reason chips', () => {
  it('a first visit held while its comeback is open reads "came back"', () => {
    expect(reasonShort('1 came back as HL-19, held until it is proven')).toEqual({ label: 'came back', icon: 'repeat' });
  });

  it('a step with no crew count reads "no crew count", in either word', () => {
    expect(reasonShort('1 no crew count that day').label).toBe('no crew count');
    expect(reasonShort('1 no muster that day').label).toBe('no crew count');
  });

  it('an unknown reason keeps its first three words', () => {
    expect(reasonShort('Something else entirely here')).toEqual({ label: 'something else entirely', icon: 'info' });
  });
});
