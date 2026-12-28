import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  bumpSemver,
  bumpVersionFiles,
  parseSemver,
  resolveBumpTypeFromCommitMessage,
} from '../../../scripts/bump-version.mjs';
import { APP_VERSION } from '../version';

describe('ODIN Automated Versioning & Lockstep Bump Utility', () => {
  it('parses and bumps patch, minor, and major semver versions accurately', () => {
    expect(parseSemver('1.2.3')).toEqual({ major: 1, minor: 2, patch: 3 });
    expect(bumpSemver('1.0.0', 'patch')).toBe('1.0.1');
    expect(bumpSemver('1.0.9', 'patch')).toBe('1.0.10');
    expect(bumpSemver('1.2.3', 'minor')).toBe('1.3.0');
    expect(bumpSemver('1.2.3', 'major')).toBe('2.0.0');
    expect(() => parseSemver('invalid')).toThrow(/Invalid semver/);
  });

  it('infers semver bump tier from commit message conventions', () => {
    expect(resolveBumpTypeFromCommitMessage('fix: handle nvidia 504 html')).toBe('patch');
    expect(resolveBumpTypeFromCommitMessage('feat(scout): add HTF liquidity boxes')).toBe('minor');
    expect(resolveBumpTypeFromCommitMessage('chore: update readme [minor]')).toBe('minor');
    expect(resolveBumpTypeFromCommitMessage('refactor auth [major]')).toBe('major');
    expect(resolveBumpTypeFromCommitMessage('feat!: drop legacy api BREAKING CHANGE')).toBe('major');
  });

  it('bumps package.json and package-lock.json in lockstep so npm ci stays in sync', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'odin-ver-'));
    try {
      fs.writeFileSync(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ name: 'odin-test', version: '1.0.0' }, null, 2) + '\n',
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmpDir, 'package-lock.json'),
        JSON.stringify(
          {
            name: 'odin-test',
            version: '1.0.0',
            lockfileVersion: 3,
            packages: { '': { name: 'odin-test', version: '1.0.0' } },
          },
          null,
          2
        ) + '\n',
        'utf8'
      );

      const res = bumpVersionFiles({ rootDir: tmpDir, bumpType: 'patch' });
      expect(res).toEqual({ previousVersion: '1.0.0', nextVersion: '1.0.1', bumpType: 'patch' });

      const updatedPkg = JSON.parse(fs.readFileSync(path.join(tmpDir, 'package.json'), 'utf8'));
      const updatedLock = JSON.parse(fs.readFileSync(path.join(tmpDir, 'package-lock.json'), 'utf8'));
      expect(updatedPkg.version).toBe('1.0.1');
      expect(updatedLock.version).toBe('1.0.1');
      expect(updatedLock.packages[''].version).toBe('1.0.1');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('exposes APP_VERSION synced with package.json', () => {
    const rootPkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'));
    expect(APP_VERSION).toBe(rootPkg.version);
  });
});
