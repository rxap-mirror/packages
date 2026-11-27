#!/usr/bin/env node
import { runCli } from '../lib/cli/cli';
import { defaultDeps } from '../lib/cli/default-deps';

runCli(process.argv.slice(2), defaultDeps).then(
  (code) => {
    process.exitCode = code;
  },
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  },
);
