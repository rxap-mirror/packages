import { backgroundSvg, sizedSvg } from './svg';

describe('sizedSvg', () => {
  it('replaces width and height, derives a missing viewBox and sets the aspect ratio', () => {
    expect(sizedSvg('<svg width="24" height="24"><path/></svg>', 48, 40, 'xMidYMid meet')).toBe(
      '<svg viewBox="0 0 24 24" width="48" height="40" preserveAspectRatio="xMidYMid meet"><path/></svg>',
    );
  });

  it('keeps an existing viewBox and replaces an existing preserveAspectRatio', () => {
    expect(sizedSvg('<svg viewBox="0 0 8 4" preserveAspectRatio="none" width="1" height="1"></svg>', 16, 8, 'xMidYMid slice')).toBe(
      '<svg viewBox="0 0 8 4" width="16" height="8" preserveAspectRatio="xMidYMid slice"></svg>',
    );
  });
});

describe('backgroundSvg', () => {
  const tile = '<svg width="10" height="10" viewBox="0 0 10 10"><rect/></svg>';
  const tiles = (svg: string) => svg.match(/<svg x=/g)?.length ?? 0;

  it('repeats the tile over the box in both directions', () => {
    const svg = backgroundSvg(tile, 30, 20, { size: '10px 10px', position: '0% 0%', repeat: 'repeat' });
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="30" height="20" viewBox="0 0 30 20">')).toBe(true);
    expect(tiles(svg)).toBe(6);
  });

  it('draws one centred tile for cover / no-repeat', () => {
    const svg = backgroundSvg(tile, 30, 20, { size: 'cover', position: '50% 50%', repeat: 'no-repeat' });
    expect(tiles(svg)).toBe(1);
    expect(svg).toContain('<svg x="0" y="-5" width="30" height="30" viewBox="0 0 10 10" preserveAspectRatio="none"><rect/></svg>');
  });

  it('repeats along one axis for repeat-x', () => {
    expect(tiles(backgroundSvg(tile, 30, 20, { size: '10px 10px', repeat: 'repeat-x' }))).toBe(3);
  });

  it('falls back to a sized image for markup without an svg element', () => {
    expect(backgroundSvg('not svg', 4, 4, {})).toBe('not svg');
  });
});
