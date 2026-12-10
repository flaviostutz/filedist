// Parsing of package spec strings (npm, git, local) into typed targets. Pure functions, no I/O.

export type PackageTarget = {
  source: 'npm' | 'git' | 'local';
  packageName: string;
  requestedVersion?: string;
  repository?: string;
};

export type PackageSourceKind = 'npm' | 'git' | 'local';

const GIT_SOURCE_REGEX = /^(?:https?|ssh|git|file):\/\/|^git@/i;
const SOURCE_PREFIX_REGEX = /^(npm|git):(.*)$/s;
const GIT_HOST_PATH_REGEX = /^[\d.A-Za-z-]+\.[A-Za-z]{2,}(?::\d+)?[/:].+/;
const FILE_SOURCE_REGEX = /^file:\/\//i;
export function parsePackageTarget(spec: string): PackageTarget {
  const { source, value } = parsePackageSpecWithSource(spec);
  if (source === 'local') {
    return { source, packageName: value };
  }
  if (source === 'npm') {
    if (GIT_SOURCE_REGEX.test(value)) {
      throw new Error(
        `Git repository specs must use the "git:" prefix. Received "${spec}". ` +
          'Use a package string such as "git:github.com/org/repo.git@ref".',
      );
    }

    const atIdx = value.lastIndexOf('@');
    if (atIdx > 0) {
      const requestedVersion = value.slice(atIdx + 1);
      return {
        source,
        packageName: value.slice(0, atIdx),
        ...(requestedVersion ? { requestedVersion } : {}),
      };
    }
    return { source, packageName: value };
  }

  const normalizedSpec = normalizeGitSpec(value);
  const { repository, ref } = splitGitSpec(normalizedSpec);
  return {
    source,
    packageName: normalizeGitRepository(repository),
    ...(ref ? { requestedVersion: ref } : {}),
    repository,
  };
}

function parsePackageSpecWithSource(spec: string): {
  source: PackageSourceKind;
  value: string;
} {
  if (FILE_SOURCE_REGEX.test(spec)) {
    const value = spec.slice('file://'.length);
    if (!value) {
      throw new Error('Package spec is missing a path after the "file://" prefix.');
    }
    return { source: 'local', value };
  }

  const match = spec.match(SOURCE_PREFIX_REGEX);
  if (!match) {
    return { source: 'npm', value: spec };
  }

  const [, source, value] = match;
  if (!value) {
    throw new Error(`Package spec is missing a value after the "${source}:" prefix.`);
  }

  return { source: source as PackageSourceKind, value };
}

function normalizeGitSpec(spec: string): string {
  if (GIT_SOURCE_REGEX.test(spec)) {
    return spec;
  }

  if (GIT_HOST_PATH_REGEX.test(spec)) {
    return `https://${spec}`;
  }

  throw new Error(
    `Git package specs must point to a repository URL or host/path. Received "${spec}". ` +
      'Use a package string such as "git:https://host/org/repo.git@ref" or ' +
      '"git:github.com/org/repo.git@ref".',
  );
}

function splitGitSpec(spec: string): { repository: string; ref?: string } {
  if (spec.startsWith('git@')) {
    const firstAt = spec.indexOf('@');
    const lastAt = spec.lastIndexOf('@');
    if (lastAt > firstAt) {
      const ref = spec.slice(lastAt + 1);
      return { repository: spec.slice(0, lastAt), ...(ref ? { ref } : {}) };
    }
    return { repository: spec };
  }

  const schemeEnd = spec.indexOf('://');
  if (schemeEnd !== -1) {
    const authStart = schemeEnd + 3;
    const pathStart = spec.indexOf('/', authStart);
    const authEnd = pathStart === -1 ? spec.length : pathStart;
    const lastAt = spec.lastIndexOf('@');
    if (lastAt >= authEnd) {
      const ref = spec.slice(lastAt + 1);
      return { repository: spec.slice(0, lastAt), ...(ref ? { ref } : {}) };
    }
    return { repository: spec };
  }

  throw new Error(
    `Git package specs must point to a repository URL or host/path. Received "${spec}". ` +
      'Use a package string such as "git:https://host/org/repo.git@ref" or ' +
      '"git:github.com/org/repo.git@ref".',
  );
}

function normalizeGitRepository(repository: string): string {
  return repository.replace(/\/+$/, '');
}
