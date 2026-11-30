// Run with: pnpm test:scripts
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { closureOf, localVersion, registryConfig, consumerSnippets } from './figcraft-registry.mjs';

const all = new Map([
  ['@rxap/figcraft', { name: '@rxap/figcraft', manifest: { dependencies: { tslib: '2', '@rxap/utilities': '^1' } } }],
  ['@rxap/plugin-figcraft', { name: '@rxap/plugin-figcraft', manifest: { dependencies: { '@rxap/figcraft': '^0', '@rxap/workspace-utilities': '^2' } } }],
  ['@rxap/workspace-utilities', { name: '@rxap/workspace-utilities', manifest: { dependencies: { '@rxap/utilities': '^1' }, peerDependencies: { '@rxap/node-utilities': '^1' } } }],
  ['@rxap/utilities', { name: '@rxap/utilities', manifest: {} }],
  ['@rxap/node-utilities', { name: '@rxap/node-utilities', manifest: {} }],
  ['@rxap/unrelated', { name: '@rxap/unrelated', manifest: {} }],
]);

describe('figcraft-registry', () => {
  it('the closure is the roots plus every workspace package they reach, sorted', () => {
    assert.deepEqual(closureOf(['@rxap/figcraft', '@rxap/plugin-figcraft'], all).map((p) => p.name), [
      '@rxap/figcraft',
      '@rxap/node-utilities',
      '@rxap/plugin-figcraft',
      '@rxap/utilities',
      '@rxap/workspace-utilities',
    ]);
  });

  it('an unknown root is an error that names it', () => {
    assert.throws(() => closureOf(['@rxap/nope'], all), /@rxap\/nope/);
  });

  it('the local version is unique per run and still matched by the original ^range', () => {
    assert.equal(localVersion('24.0.0-dev.1', '20261130101500'), '24.0.0-dev.1.local.20261130101500');
    assert.equal(localVersion('1.2.3', '1'), '1.2.3-local.1');
  });

  it('the config serves the closure only locally and proxies every other package, @rxap ones too', () => {
    const yml = registryConfig({ storage: '/s', names: ['@rxap/figcraft', '@rxap/utilities'] });
    assert.match(yml, /storage: \/s/);
    const local = yml.indexOf("'@rxap/figcraft':");
    const scope = yml.indexOf("'@rxap/**':");
    assert.ok(local > -1 && local < scope, 'closure packages come before the @rxap wildcard');
    const localBlock = yml.slice(local, yml.indexOf("'@rxap/utilities':"));
    assert.doesNotMatch(localBlock, /proxy/);
    const scopeBlock = yml.slice(scope);
    assert.match(scopeBlock, /'@rxap\/\*\*':[\s\S]*proxy: npmjs/);
    assert.match(scopeBlock, /'\*\*':[\s\S]*proxy: npmjs/);
  });

  it('prints npm, pnpm and yarn settings for the consumer', () => {
    const s = consumerSnippets({ registry: 'http://localhost:4875', tag: 'figcraft-local' });
    assert.match(s.npmrc, /@rxap:registry=http:\/\/localhost:4875/);
    assert.match(s.yarnrc, /npmScopes:[\s\S]*rxap:[\s\S]*npmRegistryServer: "http:\/\/localhost:4875"/);
    assert.match(s.install, /@rxap\/plugin-figcraft@figcraft-local/);
  });
});
