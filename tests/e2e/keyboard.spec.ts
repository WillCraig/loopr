import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = resolve(here, '..', 'fixtures');

function gpxFile(name: string, contents: string | Buffer) {
	return {
		name,
		mimeType: 'application/gpx+xml',
		buffer: Buffer.isBuffer(contents) ? contents : Buffer.from(contents)
	};
}

interface ActiveInfo {
	testId: string | null;
	id: string | null;
	name: string | null;
	tag: string;
	text: string;
}

async function activeInfo(page: Page): Promise<ActiveInfo | null> {
	return page.evaluate(() => {
		const el = document.activeElement as HTMLElement | null;
		if (!el) return null;
		return {
			testId: el.getAttribute('data-testid'),
			id: el.id || null,
			name: el.getAttribute('name'),
			tag: el.tagName,
			text: (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)
		};
	});
}

/** Tabs forward (never programmatic focus) until the predicate matches. */
async function tabUntil(
	page: Page,
	predicate: (info: ActiveInfo) => boolean,
	label: string,
	maxTabs = 150
): Promise<ActiveInfo> {
	for (let i = 0; i < maxTabs; i++) {
		const info = await activeInfo(page);
		if (info && predicate(info)) return info;
		await page.keyboard.press('Tab');
	}
	throw new Error(
		`Tab never reached ${label}; last focused: ${JSON.stringify(await activeInfo(page))}`
	);
}

/** Shift+Tabs backward until the predicate matches. */
async function shiftTabUntil(
	page: Page,
	predicate: (info: ActiveInfo) => boolean,
	label: string,
	maxTabs = 60
): Promise<ActiveInfo> {
	for (let i = 0; i < maxTabs; i++) {
		const info = await activeInfo(page);
		if (info && predicate(info)) return info;
		await page.keyboard.press('Shift+Tab');
	}
	throw new Error(
		`Shift+Tab never reached ${label}; last focused: ${JSON.stringify(await activeInfo(page))}`
	);
}

async function loadSampleByKeyboard(page: Page) {
	await page.goto('/loopr/');
	await tabUntil(page, (i) => i.testId === 'sample-button', 'the sample button');
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('summary')).toBeVisible();
}

/** The decorative box next to a checkbox must draw the accent ring when focused. */
async function expectBoxFocusRing(page: Page, testId: string) {
	const readOutline = () =>
		page.evaluate((tid) => {
			const input = document.querySelector(`[data-testid="${tid}"]`);
			const box = input?.nextElementSibling;
			if (!box) return null;
			const style = getComputedStyle(box);
			return { width: style.outlineWidth, style: style.outlineStyle };
		}, testId);
	// Poll: the box transitions outline-width over 150ms on focus.
	await expect.poll(readOutline).toEqual({ width: '2px', style: 'solid' });
}

async function tabIndexes(page: Page, selector: string): Promise<number[]> {
	return page.evaluate(
		(sel) => [...document.querySelectorAll(sel)].map((el) => (el as HTMLElement).tabIndex),
		selector
	);
}

test('markers and reverse checkboxes are reachable by Tab and toggle with Space', async ({
	page
}) => {
	await loadSampleByKeyboard(page);

	// Reverse loop
	await tabUntil(page, (i) => i.testId === 'reverse-loop-check', 'reverse-loop checkbox');
	await expect(page.getByTestId('reverse-loop-check')).toBeFocused();
	await expectBoxFocusRing(page, 'reverse-loop-check');
	const reverse = page.getByTestId('reverse-loop-check');
	await expect(reverse).not.toBeChecked();
	await page.keyboard.press('Space');
	await expect(reverse).toBeChecked();
	await page.keyboard.press('Space');
	await expect(reverse).not.toBeChecked();

	// Markers (further down the page, in the lap configuration)
	await tabUntil(page, (i) => i.testId === 'markers-checkbox', 'markers checkbox');
	await expect(page.getByTestId('markers-checkbox')).toBeFocused();
	await expectBoxFocusRing(page, 'markers-checkbox');
	const markers = page.getByTestId('markers-checkbox');
	const markersWasChecked = await markers.isChecked();
	await page.keyboard.press('Space');
	await expect(markers).toBeChecked({ checked: !markersWasChecked });
	await page.keyboard.press('Space');
	await expect(markers).toBeChecked({ checked: markersWasChecked });
});

test('units radiogroup: one tab stop, arrows move selection with wrapping', async ({ page }) => {
	await page.goto('/loopr/');

	await tabUntil(page, (i) => i.tag === 'BUTTON' && i.text === 'mi', 'the selected units radio');
	const mi = page.getByRole('radio', { name: 'mi', exact: true });
	const km = page.getByRole('radio', { name: 'km', exact: true });
	await expect(mi).toBeFocused();
	await expect(mi).toHaveAttribute('aria-checked', 'true');
	expect(await tabIndexes(page, '.units-toggle button')).toEqual([0, -1]);

	await page.keyboard.press('ArrowRight');
	await expect(km).toBeFocused();
	await expect(km).toHaveAttribute('aria-checked', 'true');
	await expect(mi).toHaveAttribute('aria-checked', 'false');
	expect(await tabIndexes(page, '.units-toggle button')).toEqual([-1, 0]);

	// Wraps last -> first, and ArrowLeft wraps first -> last.
	await page.keyboard.press('ArrowRight');
	await expect(mi).toBeFocused();
	await expect(mi).toHaveAttribute('aria-checked', 'true');
	await page.keyboard.press('ArrowLeft');
	await expect(km).toBeFocused();
	await expect(km).toHaveAttribute('aria-checked', 'true');

	// ArrowDown/ArrowUp behave like ArrowRight/ArrowLeft.
	await page.keyboard.press('ArrowDown');
	await expect(mi).toBeFocused();
	await page.keyboard.press('ArrowUp');
	await expect(km).toBeFocused();

	// Enter still activates the focused radio (regression guard).
	await page.keyboard.press('Enter');
	await expect(km).toHaveAttribute('aria-checked', 'true');
});

test('lap mode radiogroup: one tab stop, arrows move selection with wrapping', async ({ page }) => {
	await loadSampleByKeyboard(page);

	await tabUntil(
		page,
		(i) => i.tag === 'BUTTON' && i.text === 'Number of laps',
		'the selected lap-mode radio'
	);
	const laps = page.getByRole('radio', { name: 'Number of laps' });
	const distance = page.getByRole('radio', { name: 'Minimum distance' });
	const climbing = page.getByRole('radio', { name: 'Minimum climbing' });
	await expect(laps).toBeFocused();
	await expect(laps).toHaveAttribute('aria-checked', 'true');
	expect(await tabIndexes(page, '.lap-mode--seg button')).toEqual([0, -1, -1]);

	await page.keyboard.press('ArrowRight');
	await expect(distance).toBeFocused();
	await expect(distance).toHaveAttribute('aria-checked', 'true');
	expect(await tabIndexes(page, '.lap-mode--seg button')).toEqual([-1, 0, -1]);

	await page.keyboard.press('ArrowDown');
	await expect(climbing).toBeFocused();
	await expect(climbing).toHaveAttribute('aria-checked', 'true');

	// Wraps last -> first; ArrowLeft from first wraps to last.
	await page.keyboard.press('ArrowRight');
	await expect(laps).toBeFocused();
	await page.keyboard.press('ArrowLeft');
	await expect(climbing).toBeFocused();
	await expect(climbing).toHaveAttribute('aria-checked', 'true');

	// Space still activates the focused radio (regression guard).
	await page.keyboard.press('Space');
	await expect(climbing).toHaveAttribute('aria-checked', 'true');
});

test('out-and-back radiogroup: arrows toggle with a single tab stop', async ({ page }) => {
	await page.goto('/loopr/');
	await page
		.locator('[data-testid="file-input"]')
		.setInputFiles(
			gpxFile('point_to_point.gpx', readFileSync(resolve(fixtures, 'point_to_point.gpx')))
		);
	await expect(page.getByTestId('oab-callout')).toBeVisible();

	await tabUntil(page, (i) => i.testId === 'oab-on', 'the out-and-back radio');
	await expect(page.getByTestId('oab-on')).toBeFocused();
	await expect(page.getByTestId('oab-on')).toHaveAttribute('aria-checked', 'true');
	expect(await tabIndexes(page, '.oab-toggle button')).toEqual([0, -1]);

	await page.keyboard.press('ArrowRight');
	await expect(page.getByTestId('oab-off')).toBeFocused();
	await expect(page.getByTestId('oab-off')).toHaveAttribute('aria-checked', 'true');
	await expect(page.getByTestId('oab-on')).toHaveAttribute('aria-checked', 'false');
	expect(await tabIndexes(page, '.oab-toggle button')).toEqual([-1, 0]);

	await page.keyboard.press('ArrowLeft');
	await expect(page.getByTestId('oab-on')).toBeFocused();
	await expect(page.getByTestId('oab-on')).toHaveAttribute('aria-checked', 'true');
});

test('commute gap confirmation gates the download until Space accepts it', async ({ page }) => {
	await page.goto('/loopr/');
	await page
		.locator('[data-testid="file-input"]')
		.setInputFiles(gpxFile('simple_loop.gpx', readFileSync(resolve(fixtures, 'simple_loop.gpx'))));
	await expect(page.getByTestId('summary')).toBeVisible();
	await page.getByTestId('commute-toggle').click();
	await page.locator('[data-testid="file-input"]').setInputFiles(
		gpxFile(
			'offset.gpx',
			`<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Across Town</name><trkseg>
    <trkpt lat="41.00" lon="-81.36"><ele>200</ele></trkpt>
    <trkpt lat="41.02" lon="-81.36"><ele>220</ele></trkpt>
  </trkseg></trk>
</gpx>`
		)
	);
	await expect(page.getByTestId('commute-gap')).toBeVisible();
	await expect(page.getByTestId('download-button')).toBeDisabled();

	await tabUntil(page, (i) => i.testId === 'commute-gap-check', 'commute gap checkbox');
	await expect(page.getByTestId('commute-gap-check')).toBeFocused();
	await expectBoxFocusRing(page, 'commute-gap-check');
	await page.keyboard.press('Space');
	await expect(page.getByTestId('commute-gap-check')).toBeChecked();
	await expect(page.getByTestId('download-button')).toBeEnabled();
});

test('commute flip checkbox toggles from the keyboard', async ({ page }) => {
	await page.goto('/loopr/');
	await page
		.locator('[data-testid="file-input"]')
		.setInputFiles(gpxFile('simple_loop.gpx', readFileSync(resolve(fixtures, 'simple_loop.gpx'))));
	await expect(page.getByTestId('summary')).toBeVisible();
	await page.getByTestId('commute-toggle').click();
	await page.locator('[data-testid="file-input"]').setInputFiles(
		gpxFile(
			'backward.gpx',
			`<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Home to Kent</name><trkseg>
    <trkpt lat="41.1500" lon="-81.3600"><ele>300</ele></trkpt>
    <trkpt lat="41.1490" lon="-81.3610"><ele>297</ele></trkpt>
    <trkpt lat="41.1480" lon="-81.3620"><ele>295</ele></trkpt>
  </trkseg></trk>
</gpx>`
		)
	);
	await expect(page.getByTestId('commute-flip')).toBeVisible();
	const climb = page.getByTestId('summary-commute-climb');
	await expect
		.poll(async () => (await climb.textContent())?.replace(/\s+/g, ' ').trim())
		.toBe('0 ft up, 16 ft down');

	await tabUntil(page, (i) => i.testId === 'commute-flip-check', 'commute flip checkbox');
	await expect(page.getByTestId('commute-flip-check')).toBeFocused();
	await expectBoxFocusRing(page, 'commute-flip-check');
	await page.keyboard.press('Space');
	await expect(page.getByTestId('commute-flip-check')).toBeChecked();
	await expect
		.poll(async () => (await climb.textContent())?.replace(/\s+/g, ' ').trim())
		.toBe('16 ft up, 0 ft down');
});

test('one-way jump confirmation gates the download until Space accepts it', async ({ page }) => {
	await page.goto('/loopr/');
	await page
		.locator('[data-testid="file-input"]')
		.setInputFiles(
			gpxFile('point_to_point.gpx', readFileSync(resolve(fixtures, 'point_to_point.gpx')))
		);
	await page.getByTestId('oab-off').click();
	await page.getByTestId('laps-input').fill('2');
	await expect(page.getByTestId('one-way-confirm')).toBeVisible();
	await expect(page.getByTestId('download-button')).toBeDisabled();

	await tabUntil(page, (i) => i.testId === 'one-way-confirm-check', 'one-way checkbox');
	await expect(page.getByTestId('one-way-confirm-check')).toBeFocused();
	await expectBoxFocusRing(page, 'one-way-confirm-check');
	await page.keyboard.press('Space');
	await expect(page.getByTestId('one-way-confirm-check')).toBeChecked();
	await expect(page.getByTestId('download-button')).toBeEnabled();
});

test('native climb-basis radios: single tab stop, native arrows, row focus ring', async ({
	page
}) => {
	await loadSampleByKeyboard(page);

	// Switch to elevation mode with the lap-mode radiogroup arrows.
	await tabUntil(
		page,
		(i) => i.tag === 'BUTTON' && i.text === 'Number of laps',
		'the lap-mode radio'
	);
	await page.keyboard.press('ArrowRight');
	await page.keyboard.press('ArrowRight');
	await expect(page.getByRole('radio', { name: 'Minimum climbing' })).toHaveAttribute(
		'aria-checked',
		'true'
	);
	await expect(page.getByTestId('climb-basis')).toBeVisible();

	await tabUntil(page, (i) => i.testId === 'climb-basis-raw', 'the raw climb-basis radio');
	await expect(page.getByTestId('climb-basis-raw')).toBeFocused();
	await expect(page.getByTestId('climb-basis-raw')).toBeChecked();

	// Single tab stop: Tab leaves the group for the elevation input.
	await page.keyboard.press('Tab');
	await expect(page.locator('#min-elevation-input')).toBeFocused();

	// Shift+Tab returns to the group's checked radio; arrows then move
	// selection natively (no custom key handling in the component).
	await page.keyboard.press('Shift+Tab');
	await expect(page.getByTestId('climb-basis-raw')).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(page.getByTestId('climb-basis-smoothed')).toBeFocused();
	await expect(page.getByTestId('climb-basis-smoothed')).toBeChecked();
	await expect(page.getByTestId('climb-basis-raw')).not.toBeChecked();

	// The focus ring lands on the whole .scope-option row.
	const rowOutline = await page.evaluate(() => {
		const input = document.querySelector('[data-testid="climb-basis-smoothed"]');
		const row = input?.closest('.scope-option');
		if (!row) return null;
		const style = getComputedStyle(row);
		return { width: style.outlineWidth, style: style.outlineStyle };
	});
	expect(rowOutline).toEqual({ width: '2px', style: 'solid' });

	await page.keyboard.press('ArrowUp');
	await expect(page.getByTestId('climb-basis-raw')).toBeChecked();
});

test('full keyboard flow: sample, markers, distance scope, download', async ({ page }) => {
	await loadSampleByKeyboard(page);

	// Attach a commute that meets the sample loop exactly at its start
	// point (38.0293, -78.4182 — see sample.ts), so no gap confirmation
	// is needed and the distance-scope radios render in distance mode.
	await page.getByTestId('commute-toggle').click();
	await page
		.locator('[data-testid="file-input"]')
		.last()
		.setInputFiles(
			gpxFile(
				'commute.gpx',
				`<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Commute</name><trkseg>
    <trkpt lat="38.0200" lon="-78.4182"><ele>180</ele></trkpt>
    <trkpt lat="38.0293" lon="-78.4182"><ele>180</ele></trkpt>
  </trkseg></trk>
</gpx>`
			)
		);
	await expect(page.getByText('commute.gpx')).toBeVisible();
	await expect(page.getByTestId('commute-gap')).toHaveCount(0);
	await expect(page.getByTestId('download-button')).toBeEnabled();

	// Toggle markers off from the keyboard.
	await tabUntil(page, (i) => i.testId === 'markers-checkbox', 'markers checkbox');
	const markers = page.getByTestId('markers-checkbox');
	const markersWasChecked = await markers.isChecked();
	await page.keyboard.press('Space');
	await expect(markers).toBeChecked({ checked: !markersWasChecked });

	// Back up to the lap-mode group and switch to distance with arrows.
	await shiftTabUntil(
		page,
		(i) => i.tag === 'BUTTON' && i.text === 'Number of laps',
		'the lap-mode radio'
	);
	await page.keyboard.press('ArrowRight');
	await expect(page.getByRole('radio', { name: 'Minimum distance' })).toHaveAttribute(
		'aria-checked',
		'true'
	);

	// Tab lands on the checked distance-scope native radio; ArrowDown
	// selects "Total ride".
	await tabUntil(page, (i) => i.name === 'dist-scope', 'the distance-scope radio');
	const scopeChecked = () =>
		page.evaluate(() =>
			[...document.querySelectorAll<HTMLInputElement>('input[name="dist-scope"]')].map(
				(el) => el.checked
			)
		);
	expect(await scopeChecked()).toEqual([true, false]);
	await page.keyboard.press('ArrowDown');
	await expect.poll(scopeChecked).toEqual([false, true]);

	// Tab to download and fire it with Enter.
	await tabUntil(page, (i) => i.testId === 'download-button', 'the download button');
	await expect(page.getByTestId('download-button')).toBeEnabled();
	const downloadPromise = page.waitForEvent('download');
	await page.keyboard.press('Enter');
	const download = await downloadPromise;
	expect(download.suggestedFilename()).toMatch(/^blue-ridge-sampler.*\.gpx$/);
});
