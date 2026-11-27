import { runBuild } from '../build/build';
import { runCapture } from '../capture/capture';
import { detectChanges, formatChanges } from '../changes/detect';
import { readFigcraftDoc } from '../io/zip';
import { runVerify } from '../verify/run';
import type { CliDeps } from './cli';

/** The real commands the CLI binds to; `update-test` is loaded lazily (it needs the figcraft-cli). */
export const defaultDeps: CliDeps = {
  capture: (o) => runCapture(o),
  build: (o) => runBuild(o),
  verify: (o) => runVerify(o),
  changes: (file) => detectChanges(readFigcraftDoc(file)),
  formatChanges: (c) => formatChanges(c as never),
  updateTest: async (o) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('../build/update-test') as { runUpdateTest?: (o: unknown) => Promise<{ exitCode: number }> };
    if (!mod.runUpdateTest) throw new Error('update-test is not available in this build');
    return mod.runUpdateTest(o);
  },
  stdout: (m) => console.log(m),
  stderr: (m) => console.error(m),
};
