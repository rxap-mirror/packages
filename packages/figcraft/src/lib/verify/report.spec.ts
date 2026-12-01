import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { renderReportMarkdown, writeReports } from './report';
import { emptyResult, VerifyResult } from './types';

const result = (): VerifyResult => ({
  file: 'apps/viewer/src/app.figcraft',
  counts: { classes: 3, sets: 2, variants: 5 },
  findings: [
    { check: 'coverage', item: 'A', message: 'no component set' },
    { check: 'visual', item: 'k (light)', message: '12.0 % of the pixels differ (allowed 10.0 %)' },
    { check: 'tiers', item: 'lib', message: 'links "app"' },
  ],
  uncovered: [{ project: '@x/lib', className: 'FooComponent', kind: 'component', selector: 'app-foo', source: 'a.ts', reason: 'no @Showcase' }],
  empty: ['@x/lib Bar 1: renders nothing'],
  visual: [
    { key: 'a', mode: 'light', ratio: 0.05, sizeDelta: 0, max: 0.1, accepted: [{ x: 0, y: 0, width: 16, height: 16, tiles: 4, pixels: 90, why: 'kit lacks it', category: 'kit-gap' }] },
    { key: 'b', mode: 'dark', ratio: 0.002, sizeDelta: 0, max: 0.1 },
    { key: 'c', mode: 'light', ratio: 0.5, sizeDelta: 0, max: 0.1 },
  ],
});

describe('renderReportMarkdown', () => {
  const md = renderReportMarkdown(result());

  it('summarises counts and one row per check', () => {
    expect(md).toContain('# app.figcraft verification');
    expect(md).toContain('File: `apps/viewer/src/app.figcraft` · 3 components and directives with a selector, 2 component sets, 5 variants, 1 without a showcase');
    expect(md).toContain('| coverage | 1 |');
    expect(md).toContain('| visual | 1 |');
    expect(md).toContain('| layout | 0 |');
    expect(md).toContain('| tiers | 1 |');
    expect(md).toContain('| references | 0 |');
  });

  it('lists the median and the worst variants first', () => {
    expect(md).toContain('Visual: median 5.00 % differing pixels; worst:');
    expect(md.indexOf('- c (light): 50.00 %')).toBeLessThan(md.indexOf('- a (light): 5.00 %'));
  });

  it('lists findings, empty variants, the classes without a showcase and the accepted differences', () => {
    expect(md).toContain('- **coverage** `A`: no component set');
    expect(md).toContain('- @x/lib Bar 1: renders nothing');
    expect(md).toContain('- @x/lib `app-foo` (FooComponent, component): no @Showcase');
    expect(md).toContain('## Accepted differences');
    expect(md).toContain('- **kit-gap** `a (light)` 16x16 at 0,0: kit lacks it');
  });

  it('says None. for empty sections and skipped for no visual run', () => {
    const e = renderReportMarkdown(emptyResult());
    expect(e).toContain('Visual: skipped.');
    expect(e.match(/None\./g)).toHaveLength(4);
  });
});

describe('writeReports', () => {
  it('writes report.json (the result) and report.md', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-report-'));
    try {
      const files = writeReports(path.join(dir, 'verify'), result());
      expect(files).toEqual({ json: path.join(dir, 'verify', 'report.json'), md: path.join(dir, 'verify', 'report.md') });
      expect(JSON.parse(fs.readFileSync(files.json, 'utf8')).findings).toHaveLength(3);
      expect(fs.readFileSync(files.md, 'utf8')).toContain('## Findings');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
