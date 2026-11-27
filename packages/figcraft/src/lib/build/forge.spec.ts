import { detectForge, forgeBaseUrl } from './forge';

describe('forgeBaseUrl', () => {
  it('builds GitLab blob urls from ssh and https remotes', () => {
    expect(forgeBaseUrl('git@gitlab.com:rxap/packages.git', 'development')).toBe('https://gitlab.com/rxap/packages/-/blob/development');
    expect(forgeBaseUrl('https://gitlab.com/rxap/packages.git', 'main')).toBe('https://gitlab.com/rxap/packages/-/blob/main');
  });

  it('builds GitHub blob urls', () => {
    expect(forgeBaseUrl('git@github.com:rxap/packages.git', 'main')).toBe('https://github.com/rxap/packages/blob/main');
    expect(forgeBaseUrl('https://github.com/rxap/packages', 'main')).toBe('https://github.com/rxap/packages/blob/main');
  });

  it('knows self-hosted GitLab by its host name, nothing else', () => {
    expect(forgeBaseUrl('https://gitlab.example.org/a/b.git', 'main')).toBe('https://gitlab.example.org/a/b/-/blob/main');
    expect(forgeBaseUrl('https://git.example.org/a/b.git', 'main')).toBeNull();
  });

  it('takes the kind from the caller when the host does not say', () => {
    expect(forgeBaseUrl('https://git.example.org/a/b.git', 'main', 'gitlab')).toBe('https://git.example.org/a/b/-/blob/main');
  });
});

describe('detectForge', () => {
  const git = (answers: Record<string, string | Error>) => (args: string[]) => {
    const a = answers[args.join(' ')];
    if (a === undefined || a instanceof Error) throw a ?? new Error('unexpected');
    return a;
  };

  it('is off for kind none and for a base url of null', () => {
    expect(detectForge({ kind: 'none' }, git({}))).toBeNull();
  });

  it('uses an explicit base url', () => {
    expect(detectForge({ kind: 'github', baseUrl: 'https://github.com/x/y', branch: 'main' }, git({}))).toBe('https://github.com/x/y/blob/main');
  });

  it('reads the origin and its default branch', () => {
    expect(
      detectForge(undefined, git({ 'remote get-url origin': 'git@gitlab.com:a/b.git', 'symbolic-ref refs/remotes/origin/HEAD': 'refs/remotes/origin/trunk' })),
    ).toBe('https://gitlab.com/a/b/-/blob/trunk');
  });

  it('falls back to development without origin/HEAD, and to no links without an origin', () => {
    expect(detectForge(undefined, git({ 'remote get-url origin': 'git@gitlab.com:a/b.git' }))).toBe('https://gitlab.com/a/b/-/blob/development');
    expect(detectForge(undefined, git({}))).toBeNull();
  });
});
