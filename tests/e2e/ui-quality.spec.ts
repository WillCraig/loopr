import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';

async function loadSample(page: Page) {
	await page.goto('/loopr/');
	await page.getByTestId('sample-button').click();
	await expect(page.getByTestId('summary')).toBeVisible();
}

async function expectNoSeriousViolations(page: Page, state: string) {
	// Let CSS transitions finish first: scanning mid-fade (e.g. .btn-primary
	// transitioning off its disabled colors) measures colors no state rests at.
	await page.evaluate(() =>
		Promise.allSettled(document.getAnimations().map((animation) => animation.finished))
	);
	const results = await new AxeBuilder({ page }).analyze();
	const problems = results.violations
		.filter(
			({ id, impact }) => id === 'color-contrast' || impact === 'serious' || impact === 'critical'
		)
		.map(
			({ id, nodes }) =>
				`${state}: ${id} (${nodes.map((node) => node.target.join(' ')).join('; ')})`
		);
	expect(problems).toEqual([]);
}

async function loadError(page: Page) {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles({
		name: 'broken.gpx',
		mimeType: 'application/gpx+xml',
		buffer: Buffer.from('<gpx><unclosed></gpx>')
	});
	await expect(page.getByRole('alert')).toBeVisible();
}

async function loadPointToPoint(page: Page) {
	await page.goto('/loopr/');
	await page
		.locator('[data-testid="file-input"]')
		.setInputFiles(resolve('tests', 'fixtures', 'point_to_point.gpx'));
	await expect(page.getByTestId('oab-callout')).toBeVisible();
}

test('the app and its essential assets are available without browser errors', async ({ page }) => {
	const browserErrors: string[] = [];
	const failedResponses: string[] = [];
	page.on('console', (message) => {
		if (message.type() === 'error') browserErrors.push(message.text());
	});
	page.on('pageerror', (error) => browserErrors.push(error.message));
	page.on('response', (response) => {
		if (response.status() >= 400) failedResponses.push(`${response.status()} ${response.url()}`);
	});

	const response = await page.goto('/loopr/');
	expect(response?.status()).toBe(200);
	await expect(page).toHaveTitle(/loopr/i);
	await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
		'href',
		'https://willcraig.github.io/loopr/'
	);
	await expect(page.getByRole('heading', { level: 1 })).toContainText('Repeat any loop');
	await expect(page.getByRole('button', { name: /Drop your GPX file/i })).toBeVisible();
	await expect(page.getByRole('main')).toBeVisible();
	await expect(page.getByRole('contentinfo')).toBeVisible();
	await expect(page.getByRole('link', { name: 'Skip to main content' })).toHaveAttribute(
		'href',
		'#main'
	);

	expect(failedResponses).toEqual([]);
	expect(browserErrors).toEqual([]);
});

test('the core UI journey works', async ({ page }) => {
	await loadSample(page);

	await expect(page.getByTestId('summary-name')).toContainText('x2');
	await page.getByRole('button', { name: 'More laps' }).click();
	await expect(page.getByTestId('summary-laps')).toHaveText('3');

	await page.getByRole('radio', { name: 'km' }).click();
	await expect(page.getByTestId('summary-total')).toContainText('km');
	await expect(page.getByTestId('download-button')).toBeEnabled();

	const downloadPromise = page.waitForEvent('download');
	await page.getByTestId('download-button').click();
	await expect((await downloadPromise).suggestedFilename()).toBe('blue-ridge-sampler-x3.gpx');
});

test('the empty, loaded, error and point-to-point screens have no serious accessibility violations', async ({
	page
}) => {
	await page.emulateMedia({ colorScheme: 'light' });

	await page.goto('/loopr/');
	await expect
		.poll(() => page.evaluate(() => document.documentElement.getAttribute('data-dark')))
		.toBeNull();
	await expectNoSeriousViolations(page, 'empty (light)');

	await loadError(page);
	await expectNoSeriousViolations(page, 'error (light)');

	await loadSample(page);
	await expectNoSeriousViolations(page, 'loaded (light)');

	await loadPointToPoint(page);
	await expectNoSeriousViolations(page, 'point-to-point (light)');
});

test('the empty, loaded, error and point-to-point screens have no serious accessibility violations in dark', async ({
	page
}) => {
	await page.emulateMedia({ colorScheme: 'dark' });

	await page.goto('/loopr/');
	await expect
		.poll(() => page.evaluate(() => document.documentElement.getAttribute('data-dark')))
		.toBe('1');
	await expectNoSeriousViolations(page, 'empty (dark)');

	await loadError(page);
	await expectNoSeriousViolations(page, 'error (dark)');

	await loadSample(page);
	await expectNoSeriousViolations(page, 'loaded (dark)');

	await loadPointToPoint(page);
	await expectNoSeriousViolations(page, 'point-to-point (dark)');
});

test('keyboard activation works for the primary controls', async ({ page }) => {
	await page.goto('/loopr/');
	const kilometers = page.getByRole('radio', { name: 'km', exact: true });
	await kilometers.focus();
	await expect(kilometers).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(kilometers).toHaveAttribute('aria-checked', 'true');

	const dropzone = page.getByRole('button', { name: /Drop your GPX file/i });
	await dropzone.focus();
	await expect(dropzone).toBeFocused();
	const chooserPromise = page.waitForEvent('filechooser');
	await page.keyboard.press('Enter');
	await (await chooserPromise).setFiles([]);

	await page.getByTestId('sample-button').focus();
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('summary')).toBeVisible();
});

test('the page never overflows the viewport', async ({ page }) => {
	await loadSample(page);
	const dimensions = await page.evaluate(() => ({
		documentWidth: document.documentElement.scrollWidth,
		viewportWidth: document.documentElement.clientWidth
	}));
	expect(dimensions.documentWidth).toBeLessThanOrEqual(dimensions.viewportWidth);
	await page.getByTestId('download-button').scrollIntoViewIfNeeded();
	await expect(page.getByTestId('download-button')).toBeVisible();
});
