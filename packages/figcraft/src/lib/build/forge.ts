// The dev resource of a component set links its source file in the forge (GitLab, GitHub) of the repository.

export type ForgeKind = 'gitlab' | 'github' | 'none';

export interface ForgeOptions {
  /** `none` leaves the dev resources out; default: found from the host of `origin` */
  kind?: ForgeKind;
  /** the repository's web url (`https://gitlab.com/group/project`); default: derived from `git remote get-url origin` */
  baseUrl?: string;
  /** the branch the links point at; default: the one `origin/HEAD` names, else `development` */
  branch?: string;
}

/** Runs git in the workspace root and returns its trimmed output; throws when git fails. */
export type GitRunner = (args: string[]) => string;

const blob = (kind: 'gitlab' | 'github') => (kind === 'gitlab' ? '-/blob' : 'blob');

/**
 * The url below which the repository's files are browsable on the branch (`<base>/<path>` is a file), from a git
 * remote url; null for a host that is neither GitHub nor GitLab (unless `kind` says which).
 */
export function forgeBaseUrl(remote: string, branch: string, kind?: 'gitlab' | 'github'): string | null {
  const m = /(?:@|\/\/)([^/:@]+)[:/](.+?)(?:\.git)?\/?$/.exec(remote.trim());
  if (!m) return null;
  const [, host, repo] = m;
  const k = kind ?? (/github/.test(host) ? 'github' : /gitlab/.test(host) ? 'gitlab' : null);
  return k ? `https://${host}/${repo}/${blob(k)}/${branch}` : null;
}

/** The forge base url of the workspace's repository, or null for no links. */
export function detectForge(options: ForgeOptions | undefined, git: GitRunner): string | null {
  const kind = options?.kind;
  if (kind === 'none') return null;
  const named = kind as 'gitlab' | 'github' | undefined;
  let branch = options?.branch;
  const defaultBranch = (): string => {
    if (branch) return branch;
    try {
      return git(['symbolic-ref', 'refs/remotes/origin/HEAD']).replace(/^refs\/remotes\/origin\//, '');
    } catch {
      // no origin/HEAD: the default branch of rxap/packages
      return 'development';
    }
  };
  if (options?.baseUrl) {
    branch = defaultBranch();
    return `${options.baseUrl.replace(/\/$/, '')}/${blob(named ?? (/github/.test(options.baseUrl) ? 'github' : 'gitlab'))}/${branch}`;
  }
  let remote: string;
  try {
    remote = git(['remote', 'get-url', 'origin']);
  } catch {
    return null;
  }
  return forgeBaseUrl(remote, defaultBranch(), named);
}
