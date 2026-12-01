import * as fs from 'node:fs';
import * as path from 'node:path';
import { writeJson } from '../util/fs';
import { VERIFY_CHECKS, VerifyResult } from './types';

/** The verify report as markdown (`report.md`). */
export function renderReportMarkdown(result: VerifyResult): string {
  const { counts, findings, uncovered, empty, visual } = result;
  const byCheck = (c: string) => findings.filter((f) => f.check === c);
  const worst = [...visual].sort((a, b) => b.ratio - a.ratio).slice(0, 20);
  const median = visual.length ? visual.map((v) => v.ratio).sort((a, b) => a - b)[visual.length >> 1] : 0;
  const accepted = visual.flatMap((v) => (v.accepted ?? []).map((a) => ({ ...a, key: `${v.key} (${v.mode})` })));
  const list = <T>(items: T[], line: (t: T) => string) => (items.length ? items.map(line) : ['None.']);
  return [
    `# ${result.file ? path.basename(result.file) : 'design'} verification`,
    '',
    `File: \`${result.file ?? ''}\` · ${counts.classes} components and directives with a selector, ${counts.sets} component sets, ${counts.variants} variants, ${uncovered.length} without a showcase`,
    '',
    '| Check | Findings |',
    '|---|---|',
    ...VERIFY_CHECKS.map((c) => `| ${c} | ${byCheck(c).length} |`),
    '',
    visual.length ? `Visual: median ${(median * 100).toFixed(2)} % differing pixels; worst:` : 'Visual: skipped.',
    '',
    ...worst.map((v) => `- ${v.key} (${v.mode}): ${(v.ratio * 100).toFixed(2)} %`),
    '',
    '## Findings',
    '',
    ...list(findings, (f) => `- **${f.check}** \`${f.item}\`: ${f.message}`),
    '',
    '## Variants that render nothing',
    '',
    ...list(empty, (e) => `- ${e}`),
    '',
    '## Not in the design (no showcase)',
    '',
    ...list(uncovered, (u) => `- ${u.project} \`${u.selector}\` (${u.className}, ${u.kind}): ${u.reason}`),
    '',
    '## Accepted differences',
    '',
    ...list(accepted, (a) => `- **${a.category}** \`${a.key}\` ${a.width}x${a.height} at ${a.x},${a.y}: ${a.why}`),
    '',
  ].join('\n');
}

/** Writes `report.json` (the result as is) and `report.md` into `dir`. */
export function writeReports(dir: string, result: VerifyResult): { json: string; md: string } {
  const json = path.join(dir, 'report.json');
  const md = path.join(dir, 'report.md');
  writeJson(json, result);
  fs.writeFileSync(md, renderReportMarkdown(result));
  return { json, md };
}
