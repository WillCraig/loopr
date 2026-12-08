import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join } from 'node:path';

export interface VersionBaselineInfo {
	/** MAJOR.MINOR line, e.g. "1.0" (derived from package.json version). */
	majorMinor: string;
	/** Full checked-in package.json version string, e.g. "1.0.0". */
	packageVersion: string;
	/** Baseline commit SHA where the MAJOR.MINOR line started. */
	baselineCommit: string;
	/** PATCH value of the baseline commit. */
	startingPatch: number;
}

export interface ResolveOptions {
	commit?: string;
	mainRef?: string;
	cwd?: string;
}

const VERSION_RE = /^\d+\.\d+\.\d+$/;

export function isValidVersion(version: string): boolean {
	return VERSION_RE.test(version);
}

export function parseMajorMinor(version: string): string {
	if (!isValidVersion(version)) {
		throw new Error(`Invalid version "${version}": expected MAJOR.MINOR.PATCH`);
	}
	const parts = version.split('.');
	return `${parts[0]}.${parts[1]}`;
}

export function computePatch(startingPatch: number, countC: number, countB: number): number {
	return startingPatch + countC - countB;
}

export function computeVersion(
	majorMinor: string,
	startingPatch: number,
	countC: number,
	countB: number
): string {
	const patch = computePatch(startingPatch, countC, countB);
	return `${majorMinor}.${patch}`;
}

/** PATCH the side branch will have when it lands: merge-base count + 1. */
export function computeLandingPatch(
	startingPatch: number,
	countMergeBase: number,
	countB: number
): number {
	return computePatch(startingPatch, countMergeBase + 1, countB);
}

function git(args: string, cwd?: string): string {
	return execSync(`git ${args}`, {
		encoding: 'utf8',
		cwd,
		stdio: ['ignore', 'pipe', 'pipe']
	}).trim();
}

export function firstParentCount(commit: string, cwd?: string): number {
	const out = git(`rev-list --first-parent --count ${commit}`, cwd);
	const n = Number(out);
	if (!Number.isInteger(n) || n < 0) {
		throw new Error(`Unexpected first-parent count for ${commit}: "${out}"`);
	}
	return n;
}

export function mergeBase(a: string, b: string, cwd?: string): string {
	return git(`merge-base ${a} ${b}`, cwd);
}

export function getCurrentBranch(cwd?: string): string {
	try {
		return git('rev-parse --abbrev-ref HEAD', cwd);
	} catch {
		return 'HEAD';
	}
}

/**
 * True when the commit sits on the first-parent chain of the default
 * branch (`git rev-list --first-parent <mainRef>`), regardless of the
 * checked-out branch name. GitHub Actions `actions/checkout` always
 * leaves HEAD detached, so the branch name cannot decide this.
 */
export function isCommitOnMainChain(opts: ResolveOptions = {}): boolean {
	const commit = opts.commit ?? 'HEAD';
	const mainRef = opts.mainRef ?? resolveMainRef(opts.cwd);
	let commitSha: string;
	try {
		commitSha = git(`rev-parse ${commit}`, opts.cwd);
	} catch {
		return false;
	}
	let chain: string;
	try {
		chain = git(`rev-list --first-parent ${mainRef}`, opts.cwd);
	} catch {
		return false;
	}
	return chain.split('\n').some((line) => line.trim() === commitSha);
}

/** Prefer origin/main, fall back to local main. */
export function resolveMainRef(cwd?: string): string {
	for (const ref of ['origin/main', 'main']) {
		try {
			git(`rev-parse --verify ${ref}`, cwd);
			return ref;
		} catch {
			continue;
		}
	}
	return 'main';
}

export function readBaseline(cwd?: string): VersionBaselineInfo {
	const root = cwd ?? process.cwd();
	const raw = readFileSync(join(root, 'package.json'), 'utf8');
	const pkg = JSON.parse(raw) as {
		version?: string;
		versionBaseline?: { commit?: string; startingPatch?: number };
	};
	if (typeof pkg.version !== 'string' || !isValidVersion(pkg.version)) {
		throw new Error(`package.json version must be MAJOR.MINOR.PATCH, got "${String(pkg.version)}"`);
	}
	const baseline = pkg.versionBaseline;
	if (
		!baseline ||
		typeof baseline.commit !== 'string' ||
		typeof baseline.startingPatch !== 'number'
	) {
		throw new Error('package.json is missing versionBaseline { commit, startingPatch }');
	}
	if (!Number.isInteger(baseline.startingPatch) || baseline.startingPatch < 0) {
		throw new Error(
			`versionBaseline.startingPatch must be a non-negative integer, got "${String(baseline.startingPatch)}"`
		);
	}
	return {
		majorMinor: parseMajorMinor(pkg.version),
		packageVersion: pkg.version,
		baselineCommit: baseline.commit,
		startingPatch: baseline.startingPatch
	};
}

/** Version of the given commit itself (correct when on main). */
export function resolveHeadVersion(opts: ResolveOptions = {}): string {
	const info = readBaseline(opts.cwd);
	const countB = firstParentCount(info.baselineCommit, opts.cwd);
	const countC = firstParentCount(opts.commit ?? 'HEAD', opts.cwd);
	return computeVersion(info.majorMinor, info.startingPatch, countC, countB);
}

/** Version the current HEAD will have once merged onto main. */
export function resolveLandingVersion(opts: ResolveOptions = {}): string {
	const info = readBaseline(opts.cwd);
	const countB = firstParentCount(info.baselineCommit, opts.cwd);
	const mainRef = opts.mainRef ?? resolveMainRef(opts.cwd);
	const base = mergeBase(opts.commit ?? 'HEAD', mainRef, opts.cwd);
	const countBase = firstParentCount(base, opts.cwd);
	const patch = computeLandingPatch(info.startingPatch, countBase, countB);
	return `${info.majorMinor}.${patch}`;
}

/**
 * App version for the current checkout: HEAD's version when HEAD is on
 * the default branch's first-parent chain, otherwise the landing
 * version (merge-base + 1) for a side branch (see rule point 2).
 * Branch names are not used: checkout is detached in CI.
 */
export function resolveVersion(opts: ResolveOptions = {}): string {
	const mainRef = opts.mainRef ?? resolveMainRef(opts.cwd);
	const commit = opts.commit ?? 'HEAD';
	if (commit !== 'HEAD') {
		return resolveHeadVersion({ ...opts, mainRef, commit });
	}
	if (isCommitOnMainChain({ commit, mainRef, cwd: opts.cwd })) {
		return resolveHeadVersion({ ...opts, mainRef, commit });
	}
	return resolveLandingVersion({ ...opts, mainRef, commit });
}

/** Alias used by vite.config.ts. */
export function getAppVersion(): string {
	return resolveVersion();
}

export function findHardcodedVersionStrings(cwd?: string): string[] {
	const root = join(cwd ?? process.cwd(), 'src');
	const hits: string[] = [];
	if (!existsSync(root)) return hits;
	const files: string[] = [];
	const walk = (dir: string): void => {
		for (const entry of readdirSync(dir)) {
			const full = join(dir, entry);
			const st = statSync(full);
			if (st.isDirectory()) walk(full);
			else if (full.endsWith('.ts') || full.endsWith('.tsx') || full.endsWith('.js'))
				files.push(full);
		}
	};
	walk(root);
	const pattern = /\bv\d+\.\d+(?:\.\d+)?\b/;
	for (const file of files) {
		const text = readFileSync(file, 'utf8');
		if (pattern.test(text)) hits.push(file);
	}
	return hits;
}

/**
 * SvelteKit's adapter-static builds into `build/`; accept `dist/` too so
 * the check still works if the adapter output ever changes.
 */
function buildOutputDirs(cwd?: string): string[] {
	const root = cwd ?? process.cwd();
	return ['build', 'dist'].map((name) => join(root, name)).filter((dir) => existsSync(dir));
}

export function builtProductContainsVersion(version: string, cwd?: string): boolean {
	for (const root of buildOutputDirs(cwd)) {
		const stack = [root];
		while (stack.length > 0) {
			const dir = stack.pop() as string;
			for (const entry of readdirSync(dir)) {
				const full = join(dir, entry);
				const st = statSync(full);
				if (st.isDirectory()) stack.push(full);
				else if (
					st.isFile() &&
					(full.endsWith('.js') || full.endsWith('.html') || full.endsWith('.css'))
				) {
					if (readFileSync(full, 'utf8').includes(version)) return true;
				}
			}
		}
	}
	return false;
}

export function checkIntentionalBump(input: {
	baseRef: string;
	labels: string[];
	body: string;
	cwd?: string;
}): { changed: boolean; declared: boolean } {
	const cwd = input.cwd;
	const show = (
		ref: string
	): { version?: string; versionBaseline?: { commit?: string; startingPatch?: number } } => {
		const out = execSync(`git show ${ref}:package.json`, {
			encoding: 'utf8',
			cwd,
			stdio: ['ignore', 'pipe', 'pipe']
		});
		return JSON.parse(out) as {
			version?: string;
			versionBaseline?: { commit?: string; startingPatch?: number };
		};
	};
	let basePkg: {
		version?: string;
		versionBaseline?: { commit?: string; startingPatch?: number };
	};
	try {
		basePkg = show(input.baseRef);
	} catch {
		return { changed: false, declared: true };
	}
	const headPkg = JSON.parse(readFileSync(join(cwd ?? process.cwd(), 'package.json'), 'utf8')) as {
		version?: string;
		versionBaseline?: { commit?: string; startingPatch?: number };
	};
	const baseMajorMinor =
		typeof basePkg.version === 'string' ? parseMajorMinor(basePkg.version) : null;
	const headMajorMinor =
		typeof headPkg.version === 'string' ? parseMajorMinor(headPkg.version) : null;
	const baseBaseline = basePkg.versionBaseline?.commit ?? null;
	const headBaseline = headPkg.versionBaseline?.commit ?? null;
	const basePatch = basePkg.versionBaseline?.startingPatch ?? null;
	const headPatch = headPkg.versionBaseline?.startingPatch ?? null;
	// Establishing the first baseline (base had none) is setup, not a bump.
	const hadBaseline = basePkg.versionBaseline !== undefined;
	const baselineChanged = hadBaseline && (baseBaseline !== headBaseline || basePatch !== headPatch);
	const changed = baseMajorMinor !== headMajorMinor || baselineChanged;
	if (!changed) return { changed: false, declared: true };
	const hasLabel = input.labels.some((label) => label.toLowerCase() === 'version-bump');
	const bodyDeclares = /version-bump/i.test(input.body);
	return { changed: true, declared: hasLabel || bodyDeclares };
}

function main(): void {
	const args = process.argv.slice(2);
	const cmd = args.find((a) => !a.startsWith('-'));
	const hasCheck = args.includes('--check');
	if (cmd === undefined && args.includes('--print')) {
		console.log(resolveVersion());
		return;
	}
	if (hasCheck) {
		const version = resolveVersion();
		if (!isValidVersion(version)) {
			console.error(`Computed version "${version}" is not MAJOR.MINOR.PATCH`);
			process.exit(1);
		}
		const info = readBaseline();
		if (!version.startsWith(`${info.majorMinor}.`)) {
			console.error(
				`Computed version "${version}" does not start with MAJOR.MINOR "${info.majorMinor}" from package.json`
			);
			process.exit(1);
		}
		if (!isValidVersion(info.packageVersion)) {
			console.error(`Checked-in version "${info.packageVersion}" is not MAJOR.MINOR.PATCH`);
			process.exit(1);
		}
		const hardcoded = findHardcodedVersionStrings();
		if (hardcoded.length > 0) {
			console.error(
				`Hardcoded version strings found (use the computed version): ${hardcoded.join(', ')}`
			);
			process.exit(1);
		}
		if (args.includes('--check-built')) {
			if (buildOutputDirs().length === 0) {
				console.error('No build/ build output found for --check-built');
				process.exit(1);
			}
			if (!builtProductContainsVersion(version)) {
				console.error(`Built product does not contain computed version "${version}"`);
				process.exit(1);
			}
		} else if (buildOutputDirs().length > 0) {
			if (!builtProductContainsVersion(version)) {
				console.error(`Built product does not contain computed version "${version}"`);
				process.exit(1);
			}
		}
		const eventName = process.env['GITHUB_EVENT_NAME'] ?? '';
		const baseRefFlag = args.find((a) => a.startsWith('--base-ref='));
		const baseRef = baseRefFlag
			? baseRefFlag.slice('--base-ref='.length)
			: (process.env['BASE_REF'] ?? 'origin/main');
		const isPR = eventName === 'pull_request' || baseRefFlag !== undefined;
		if (isPR) {
			const labels = ((): string[] => {
				try {
					return JSON.parse(process.env['PR_LABELS'] ?? '[]') as string[];
				} catch {
					return [];
				}
			})();
			const body = process.env['PR_BODY'] ?? '';
			const result = checkIntentionalBump({ baseRef, labels, body });
			if (result.changed && !result.declared) {
				console.error(
					`MAJOR.MINOR or baseline changed vs ${baseRef} without a deliberate bump (add the "version-bump" label or mention version-bump in the PR body)`
				);
				process.exit(1);
			}
		}
		console.log(version);
		return;
	}
	// Default: print the app version.
	console.log(resolveVersion());
}

const invokedAsScript = process.argv[1] !== undefined && process.argv[1].endsWith('version.ts');
if (invokedAsScript) {
	main();
}
