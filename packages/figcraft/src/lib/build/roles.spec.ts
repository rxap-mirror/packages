import { hasHost, ownLook } from './roles';

const fill = { r: 1, g: 1, b: 1, a: 1 };

describe('ownLook', () => {
  it('is true for a layer that paints something of its own', () => {
    expect(ownLook([{ type: 'frame', fill }])).toBe(true);
    expect(ownLook([{ type: 'frame', border: [null, null, null, null].map(() => ({ w: 1 })) }])).toBe(true);
    expect(ownLook([{ type: 'frame', effects: [{}] }])).toBe(true);
    expect(ownLook([{ type: 'frame', bgImage: { file: 'x' } }])).toBe(true);
    expect(ownLook([{ type: 'svg' }])).toBe(true);
    expect(ownLook([{ type: 'image' }])).toBe(true);
    expect(ownLook([{ type: 'polygon' }])).toBe(true);
  });

  it('looks into children', () => {
    expect(ownLook([{ type: 'frame', children: [{ type: 'frame', children: [{ type: 'svg' }] }] }])).toBe(true);
  });

  it('does not count text, hosts of other components or kit instances', () => {
    expect(ownLook([{ type: 'text', fill }])).toBe(false);
    expect(ownLook([{ type: 'frame', host: 'x-a', fill, children: [{ type: 'svg' }] }])).toBe(false);
    expect(ownLook([{ type: 'instance', fill }])).toBe(false);
    expect(ownLook(undefined)).toBe(false);
  });
});

describe('hasHost', () => {
  it('finds a host of one of our components at any depth', () => {
    expect(hasHost([{ type: 'frame', children: [{ type: 'frame', host: 'x-a' }] }])).toBe(true);
    expect(hasHost([{ type: 'frame' }])).toBe(false);
    expect(hasHost(undefined)).toBe(false);
  });
});
