import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function parseSemver(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/.exec(String(version || '').trim());
  if (!match) {
    throw new Error(`Invalid semver version: "${version}"`);
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

export function resolveBumpTypeFromCommitMessage(message) {
  const text = String(message || '').toLowerCase();
  if (/\[major\]|\bbreaking change\b/.test(text)) return 'major';
  if (/\[minor\]|\bfeat(\([^)]+\))?:/.test(text)) return 'minor';
  return 'patch';
}

export function bumpSemver(version, bumpType = 'patch') {
  const { major, minor, patch } = parseSemver(version);
  if (bumpType === 'major') return `${major + 1}.0.0`;
  if (bumpType === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

export function bumpVersionFiles({
  rootDir = process.cwd(),
  bumpType = 'patch',
  commitMessage = '',
  dryRun = false,
} = {}) {
  const pkgPath = path.join(rootDir, 'package.json');
  const lockPath = path.join(rootDir, 'package-lock.json');

  const pkgRaw = fs.readFileSync(pkgPath, 'utf8');
  const pkgJson = JSON.parse(pkgRaw);
  const previousVersion = String(pkgJson.version || '1.0.0');
  const resolvedType =
    bumpType === 'auto' ? resolveBumpTypeFromCommitMessage(commitMessage) : bumpType;
  const nextVersion = bumpSemver(previousVersion, resolvedType);

  if (!dryRun) {
    pkgJson.version = nextVersion;
    fs.writeFileSync(pkgPath, `${JSON.stringify(pkgJson, null, 2)}\n`, 'utf8');

    if (fs.existsSync(lockPath)) {
      const lockRaw = fs.readFileSync(lockPath, 'utf8');
      const lockJson = JSON.parse(lockRaw);
      lockJson.version = nextVersion;
      if (lockJson.packages && typeof lockJson.packages === 'object' && lockJson.packages['']) {
        lockJson.packages[''].version = nextVersion;
      }
      fs.writeFileSync(lockPath, `${JSON.stringify(lockJson, null, 2)}\n`, 'utf8');
    }
  }

  return {
    previousVersion,
    nextVersion,
    bumpType: resolvedType,
  };
}

function parseCliArgs(argv) {
  let mode = 'patch';
  let commitMessage = '';
  let dryRun = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg.startsWith('--mode=')) {
      mode = arg.slice('--mode='.length) || 'patch';
    } else if (arg === '--mode' && argv[i + 1]) {
      mode = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--commit-msg=')) {
      commitMessage = arg.slice('--commit-msg='.length);
      if (mode === 'patch') mode = 'auto';
    } else if (arg === '--commit-msg' && argv[i + 1]) {
      commitMessage = argv[i + 1];
      if (mode === 'patch') mode = 'auto';
      i += 1;
    }
  }

  return { mode, commitMessage, dryRun };
}

const isExecutedDirectly =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isExecutedDirectly) {
  const { mode, commitMessage, dryRun } = parseCliArgs(process.argv.slice(2));
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const result = bumpVersionFiles({
    rootDir,
    bumpType: mode,
    commitMessage,
    dryRun,
  });

  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(
      process.env.GITHUB_OUTPUT,
      `previous_version=${result.previousVersion}\nversion=${result.nextVersion}\nbump_type=${result.bumpType}\n`,
      'utf8'
    );
  }

  console.log(
    `[odin-version] ${result.previousVersion} -> ${result.nextVersion} (${result.bumpType}${dryRun ? ', dry-run' : ''})`
  );
}
