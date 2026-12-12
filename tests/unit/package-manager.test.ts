import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Bun is the only supported package manager (#47). CI, deploy, and the
 * package.json scripts all run through Bun from bun.lock, so the README
 * must not send contributors to pnpm (which would create an untracked
 * pnpm-lock.yaml and a different dependency graph than CI tested).
 * The Bun version has one source of truth: the packageManager field in
 * package.json, which oven-sh/setup-bun reads when no bun-version
 * input pins it again in a workflow.
 */
describe('package manager', () => {
	function workflowFiles(): string[] {
		const dir = join(process.cwd(), '.github', 'workflows');
		expect(existsSync(dir)).toBe(true);
		return readdirSync(dir)
			.filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'))
			.map((name) => join(dir, name));
	}

	it('package.json declares the Bun version CI installs', () => {
		const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as {
			packageManager?: string;
		};
		expect(pkg.packageManager).toMatch(/^bun@\d+\.\d+\.\d+$/);
		expect(existsSync(join(process.cwd(), 'bun.lock'))).toBe(true);
		expect(existsSync(join(process.cwd(), 'pnpm-lock.yaml'))).toBe(false);
	});

	it('no workflow re-pins the Bun version', () => {
		for (const file of workflowFiles()) {
			expect(readFileSync(file, 'utf8'), file).not.toMatch(/bun-version:/);
		}
	});

	it('live contributor docs use Bun only, not pnpm or corepack', () => {
		const liveFiles = [
			join(process.cwd(), 'README.md'),
			join(process.cwd(), '.env.example'),
			join(process.cwd(), 'package.json'),
			...workflowFiles()
		];
		for (const file of liveFiles) {
			const text = readFileSync(file, 'utf8');
			expect(text, file).not.toMatch(/\bpnpm\b/i);
			expect(text, file).not.toMatch(/\bcorepack\b/i);
			expect(text, file).not.toMatch(/pnpm-lock\.yaml/);
		}
	});
});
