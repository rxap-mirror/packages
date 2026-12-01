// What the capture records per variant for the `references` check (docs/verify.md): the requests that failed or were served
// with the wrong MIME type, the console errors and the uncaught exceptions of the page. Written to
// `<cacheDir>/<project>/references.json` (a `ReferencesIndex`).
import { requestProblem, type AssetRequest, type CaptureReferences, type ConsoleMessage, type ReferencesIndex } from '../verify/references';
import type { PwPage } from './playwright-types';

/** The part of a page the recorder listens to. */
export type ReferencePage = Pick<PwPage, 'on'>;

export interface ReferenceRecorder {
  /** forgets what was recorded so far: the next capture starts here */
  reset(): void;
  /** what was recorded since `reset` for the capture `key` (`<project>/<Class>/<captureKey>`), nothing for a clean capture; resets */
  take(key: string): CaptureReferences | undefined;
}

/** Listens to a page for the whole run: call `reset` before and `take` after every capture. */
export function recordReferences(page: ReferencePage): ReferenceRecorder {
  let requests: AssetRequest[] = [];
  let messages: ConsoleMessage[] = [];
  let pageErrors: string[] = [];
  const keep = (r: AssetRequest) => {
    if (requestProblem(r)) requests.push(r);
  };
  page.on('response', (r) => {
    const contentType = r.headers()['content-type'];
    keep({ url: r.url(), status: r.status(), ...(contentType && { contentType }) });
  });
  page.on('requestfailed', (r) => {
    const failure = r.failure()?.errorText;
    if (failure) keep({ url: r.url(), failure });
  });
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') messages.push({ type: m.type(), text: m.text() });
  });
  page.on('pageerror', (e) => pageErrors.push(e.message));
  const reset = () => {
    requests = [];
    messages = [];
    pageErrors = [];
  };
  return {
    reset,
    take(key) {
      const out: CaptureReferences | undefined = requests.length || messages.length || pageErrors.length ? { key, ...(requests.length && { requests }), ...(messages.length && { console: messages }), ...(pageErrors.length && { pageErrors }) } : undefined;
      reset();
      return out;
    },
  };
}

/**
 * The references of a run: the previous file's, but the classes of this run (all, or `only`) of the project, plus the new
 * ones, sorted by key.
 */
export function mergeReferences(previous: ReferencesIndex | undefined, current: CaptureReferences[], only: ReadonlySet<string> | null, project: string): ReferencesIndex {
  const kept = (previous?.captures ?? []).filter((c) => {
    const [p, className] = c.key.split('/');
    return p !== project || (only !== null && !only.has(className));
  });
  return { captures: [...kept, ...current].sort((a, b) => a.key.localeCompare(b.key)) };
}
