import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The build computes the app version from git history (scripts/version.ts,
 * injected via vite.config.ts). A shallow `actions/checkout` (the default
 * `fetch-depth: 1`) lacks the baseline commit and crashes the build, so
 * every checkout step in every workflow must fetch full history.
 */
describe('workflow checkout depth', () => {
	function workflowFiles(): string[] {
		const dir = join(process.cwd(), '.github', 'workflows');
		expect(existsSync(dir)).toBe(true);
		return readdirSync(dir)
			.filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'))
			.map((name) => join(dir, name));
	}

	it('every actions/checkout step fetches full history (fetch-depth: 0)', () => {
		const files = workflowFiles();
		expect(files.length).toBeGreaterThan(0);
		for (const file of files) {
			const lines = readFileSync(file, 'utf8').split('\n');
			for (let i = 0; i < lines.length; i++) {
				if (!lines[i].includes('actions/checkout')) continue;
				const indent = lines[i].match(/^( *)/)?.[1].length ?? 0;
				let hasFetchDepthZero = false;
				for (let j = i + 1; j < lines.length; j++) {
					const line = lines[j];
					if (line.trim() === '') continue;
					const nextIndent = line.match(/^( *)/)?.[1].length ?? 0;
					// A sibling step ("- ...") or a job boundary ends this step.
					if (nextIndent <= indent && (line.trimStart().startsWith('- ') || nextIndent < indent)) {
						break;
					}
					if (/fetch-depth:\s*0/.test(line)) {
						hasFetchDepthZero = true;
						break;
					}
				}
				expect(hasFetchDepthZero, `${file}:${i + 1} checkout lacks fetch-depth: 0`).toBe(true);
			}
		}
	});
});
