import { describe, expect, it } from 'vitest';
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
	computeLandingPatch,
	computePatch,
	computeVersion,
	firstParentCount,
	isCommitOnMainChain,
	isValidVersion,
	parseMajorMinor,
	readBaseline,
	resolveHeadVersion,
	resolveLandingVersion,
	resolveVersion
} from '../../scripts/version';

describe('version format', () => {
	it('accepts only MAJOR.MINOR.PATCH', () => {
		expect(isValidVersion('1.0.0')).toBe(true);
		expect(isValidVersion('1.0.30')).toBe(true);
		expect(isValidVersion('1.2.62')).toBe(true);
		expect(isValidVersion('1.0')).toBe(false);
		expect(isValidVersion('0.0.257')).toBe(true);
		expect(isValidVersion('v1.0.30')).toBe(false);
		expect(isValidVersion('1.0.30-foo')).toBe(false);
	});

	it('extracts MAJOR.MINOR for the checked-in line', () => {
		expect(parseMajorMinor('1.0.0')).toBe('1.0');
		expect(parseMajorMinor('1.2.62')).toBe('1.2');
	});

	it('rejects a version without PATCH', () => {
		expect(() => parseMajorMinor('1.0')).toThrow();
	});
});

describe('version calculation', () => {
	it('gives the baseline commit the tag PATCH', () => {
		// count(B) == count(B), so PATCH == starting PATCH (the tag's).
		expect(computePatch(0, 7, 7)).toBe(0);
		expect(computeVersion('1.0', 0, 7, 7)).toBe('1.0.0');
	});

	it('climbs one PATCH per first-parent commit on main', () => {
		// Baseline at count 7, main tip at count 37: 0 + 37 - 7 = 30.
		expect(computePatch(0, 37, 7)).toBe(30);
		expect(computeVersion('1.0', 0, 37, 7)).toBe('1.0.30');
		expect(computeVersion('1.0', 0, 38, 7)).toBe('1.0.31');
	});

	it('never resets PATCH within the same MAJOR.MINOR line', () => {
		expect(computePatch(0, 8, 7)).toBe(1);
		expect(computePatch(0, 100, 7)).toBe(93);
	});

	it('landing version is merge-base count plus one', () => {
		// Side-branch commits do not count until they land: even a branch
		// with several commits only advances PATCH by one on arrival.
		expect(computeLandingPatch(0, 37, 7)).toBe(31);
		expect(computeLandingPatch(0, 7, 7)).toBe(1);
	});

	it('respects a non-0 starting PATCH after a deliberate bump', () => {
		// New baseline at count 14 with starting PATCH 0: that commit is 2.0.0.
		expect(computeVersion('2.0', 0, 14, 14)).toBe('2.0.0');
		expect(computeVersion('2.0', 0, 15, 14)).toBe('2.0.1');
	});
});

describe('version calculation in this repo', () => {
	it('reads the checked-in baseline from package.json', () => {
		const info = readBaseline();
		expect(info.majorMinor).toBe('1.0');
		expect(info.packageVersion).toBe('1.0.0');
		expect(info.startingPatch).toBe(0);
		expect(info.baselineCommit).toMatch(/^[0-9a-f]{40}$/);
	});

	it('gives the baseline commit the tag version', () => {
		const info = readBaseline();
		expect(firstParentCount(info.baselineCommit)).toBe(7);
		expect(resolveHeadVersion({ commit: info.baselineCommit })).toBe('1.0.0');
	});

	it('gives HEAD its first-parent version', () => {
		const info = readBaseline();
		const countB = firstParentCount(info.baselineCommit);
		const countHead = firstParentCount('HEAD');
		const head = resolveHeadVersion();
		const landing = resolveLandingVersion();
		expect(isValidVersion(head)).toBe(true);
		expect(isValidVersion(landing)).toBe(true);
		expect(head).toBe(computeVersion(info.majorMinor, info.startingPatch, countHead, countB));
		expect(head.startsWith('1.0.')).toBe(true);
		expect(landing.startsWith('1.0.')).toBe(true);
	});

	it('gives the side branch the landing version (merge-base plus one)', () => {
		const info = readBaseline();
		const countB = firstParentCount(info.baselineCommit);
		const base = execSync('git merge-base HEAD origin/main', {
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'pipe']
		}).trim();
		const countBase = firstParentCount(base);
		expect(resolveLandingVersion()).toBe(
			computeVersion(info.majorMinor, info.startingPatch, countBase + 1, countB)
		);
	});

	it('resolves the app version through the same path the build uses', () => {
		const version = resolveVersion();
		expect(isValidVersion(version)).toBe(true);
		expect(version.startsWith('1.0.')).toBe(true);
	});
});

describe('detached HEAD version', () => {
	function git(cwd: string, args: string): string {
		return execSync(`git ${args}`, {
			encoding: 'utf8',
			cwd,
			stdio: ['ignore', 'pipe', 'pipe']
		}).trim();
	}

	function commit(cwd: string, name: string, msg: string): void {
		writeFileSync(join(cwd, name), msg);
		git(cwd, 'add .');
		git(cwd, `commit -m "${msg}"`);
	}

	// Main holds root + package.json (count 2). Baseline is the root.
	function setupVersionedRepo(dir: string): string {
		git(dir, 'init -b main');
		git(dir, 'config user.email test@example.com');
		git(dir, 'config user.name Test');
		commit(dir, 'a.txt', 'root');
		const root = git(dir, 'rev-parse HEAD');
		writeFileSync(
			join(dir, 'package.json'),
			JSON.stringify(
				{
					name: 'x',
					private: true,
					version: '1.0.0',
					versionBaseline: { commit: root, startingPatch: 0 }
				},
				null,
				2
			)
		);
		git(dir, 'add package.json');
		git(dir, 'commit -m "package"');
		return root;
	}

	it("uses HEAD's version for a detached checkout at the tip of main", () => {
		const dir = mkdtempSync(join(tmpdir(), 'loopr-version-'));
		try {
			setupVersionedRepo(dir);
			const tip = git(dir, 'rev-parse HEAD');
			git(dir, `checkout --detach ${tip}`);
			expect(isCommitOnMainChain({ cwd: dir, mainRef: 'main' })).toBe(true);
			// Count is 2, so PATCH is 1 (not the landing +1 = 2).
			expect(resolveVersion({ cwd: dir, mainRef: 'main' })).toBe('1.0.1');
			expect(resolveVersion({ cwd: dir, mainRef: 'main' })).toBe(
				resolveHeadVersion({ cwd: dir, mainRef: 'main' })
			);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	it('uses the landing version for a detached PR merge ref', () => {
		const dir = mkdtempSync(join(tmpdir(), 'loopr-version-'));
		try {
			setupVersionedRepo(dir);
			git(dir, 'checkout -b feature');
			commit(dir, 'b.txt', 'feature');
			const featureTip = git(dir, 'rev-parse HEAD');
			// Keep main behind and detach at the would-be merge commit.
			git(dir, 'checkout --detach main');
			git(dir, `merge --no-ff ${featureTip} -m merge`);
			// The merge commit is not on main\'s first-parent chain.
			expect(isCommitOnMainChain({ cwd: dir, mainRef: 'main' })).toBe(false);
			// Merge-base is the main tip (count 2), so landing is 1.0.2.
			expect(resolveVersion({ cwd: dir, mainRef: 'main' })).toBe('1.0.2');
			expect(resolveVersion({ cwd: dir, mainRef: 'main' })).toBe(
				resolveLandingVersion({ cwd: dir, mainRef: 'main' })
			);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	it('uses the landing version for a detached side-branch commit', () => {
		const dir = mkdtempSync(join(tmpdir(), 'loopr-version-'));
		try {
			setupVersionedRepo(dir);
			git(dir, 'checkout -b feature');
			commit(dir, 'b.txt', 'feature1');
			commit(dir, 'c.txt', 'feature2');
			const featureTip = git(dir, 'rev-parse HEAD');
			git(dir, `checkout --detach ${featureTip}`);
			expect(isCommitOnMainChain({ cwd: dir, mainRef: 'main' })).toBe(false);
			// Two side commits still land as a single +1 from the main tip.
			expect(resolveVersion({ cwd: dir, mainRef: 'main' })).toBe('1.0.2');
			expect(resolveVersion({ cwd: dir, mainRef: 'main' })).toBe(
				resolveLandingVersion({ cwd: dir, mainRef: 'main' })
			);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe('first-parent counts in a scratch repo', () => {
	function git(cwd: string, args: string): string {
		return execSync(`git ${args}`, {
			encoding: 'utf8',
			cwd,
			stdio: ['ignore', 'pipe', 'pipe']
		}).trim();
	}

	function commit(cwd: string, name: string, msg: string): void {
		writeFileSync(join(cwd, name), msg);
		git(cwd, 'add .');
		git(cwd, `commit -m "${msg}"`);
	}

	it('ignores side-branch commits until the merge lands', () => {
		const dir = mkdtempSync(join(tmpdir(), 'loopr-version-'));
		try {
			git(dir, 'init -b main');
			git(dir, 'config user.email test@example.com');
			git(dir, 'config user.name Test');
			commit(dir, 'a.txt', 'root');
			const root = git(dir, 'rev-parse HEAD');
			expect(firstParentCount(root, dir)).toBe(1);

			// Side branch with two commits.
			git(dir, 'checkout -b feature');
			commit(dir, 'b.txt', 'feature1');
			commit(dir, 'c.txt', 'feature2');
			const featureTip = git(dir, 'rev-parse HEAD');
			expect(firstParentCount(featureTip, dir)).toBe(3);

			git(dir, 'checkout main');
			commit(dir, 'd.txt', 'main1');
			expect(firstParentCount('HEAD', dir)).toBe(2);

			// Merge the feature branch: main\'s first-parent chain is
			// root -> main1 -> merge, so the count is 3, not 5.
			git(dir, 'merge --no-ff feature -m merge');
			const mergeHead = git(dir, 'rev-parse HEAD');
			const countAfterMerge = firstParentCount(mergeHead, dir);
			expect(countAfterMerge).toBe(3);
			// Neither feature commit adds a separate PATCH on main.
			expect(computeVersion('1.0', 0, countAfterMerge, 1)).toBe('1.0.2');
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
