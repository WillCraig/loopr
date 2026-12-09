import { defineConfig } from 'vitest/config';
import { sveltekit } from '@sveltejs/kit/vite';
import { getAppVersion } from './scripts/version';

export default defineConfig({
	plugins: [sveltekit()],
	define: {
		__APP_VERSION__: JSON.stringify(getAppVersion())
	},
	test: {
		environment: 'happy-dom',
		include: ['tests/unit/**/*.{test,spec}.ts'],
		expect: { requireAssertions: true }
	}
});
