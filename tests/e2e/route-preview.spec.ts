import { expect, test } from '@playwright/test';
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

async function downloadXml(page: import('@playwright/test').Page): Promise<string> {
	const downloadPromise = page.waitForEvent('download');
	await page.getByTestId('download-button').click();
	const download = await downloadPromise;
	const stream = await download.createReadStream();
	const chunks: Buffer[] = [];
	for await (const chunk of stream) chunks.push(chunk as Buffer);
	return Buffer.concat(chunks).toString('utf8');
}

test('the drawn point count matches the file, and nothing asks a tile server', async ({ page }) => {
	const urls: string[] = [];
	page.on('request', (request) => urls.push(request.url()));
	await page.goto('/loopr/');
	await page.getByTestId('sample-button').click();
	await expect(page.getByTestId('route-preview')).toBeVisible();
	const shown = async () =>
		Number((await page.getByTestId('preview-points').textContent())?.match(/\d+/)?.[0]);

	await expect.poll(shown).toBeGreaterThan(1);
	const first = await shown();
	let xml = await downloadXml(page);
	expect((xml.match(/<trkpt/g) ?? []).length).toBe(first);

	await page.getByTestId('laps-input').fill('4');
	await expect.poll(shown).toBeGreaterThan(first);
	xml = await downloadXml(page);
	expect((xml.match(/<trkpt/g) ?? []).length).toBe(await shown());

	expect(urls.join('\n')).not.toMatch(
		/openstreetmap|mapbox|arcgisonline|cartocdn|stamen|basemaps/i
	);
});

test('a commute is three parts of one line, and a one-way file redraws', async ({ page }) => {
	await page.goto('/loopr/');
	await page
		.locator('[data-testid="file-input"]')
		.setInputFiles(gpxFile('simple_loop.gpx', readFileSync(resolve(fixtures, 'simple_loop.gpx'))));
	await expect(page.getByTestId('preview-laps')).toBeVisible();
	await expect(page.getByTestId('preview-out')).toHaveCount(0);
	await expect(page.getByTestId('preview-steep').first()).toHaveAttribute('d', /^M/);
	await expect(page.getByTestId('preview-profile')).toBeVisible();

	await page.getByTestId('commute-toggle').click();
	await page
		.locator('[data-testid="file-input"]')
		.setInputFiles(
			gpxFile('commute_segment.gpx', readFileSync(resolve(fixtures, 'commute_segment.gpx')))
		);
	await expect(page.getByTestId('preview-out')).toBeVisible();
	await expect(page.getByTestId('preview-home')).toBeVisible();
	const shown = Number((await page.getByTestId('preview-points').textContent())?.match(/\d+/)?.[0]);
	const xml = await downloadXml(page);
	expect((xml.match(/<trkpt/g) ?? []).length).toBe(shown);
});

test('markers show the lap pins and the turnaround, and a flat file says so', async ({ page }) => {
	await page.goto('/loopr/');
	await page
		.locator('[data-testid="file-input"]')
		.setInputFiles(
			gpxFile('point_to_point.gpx', readFileSync(resolve(fixtures, 'point_to_point.gpx')))
		);
	await expect(page.getByTestId('preview-turnaround')).toBeVisible();
	await page.getByTestId('laps-input').fill('3');
	await expect(page.getByTestId('preview-pin')).toHaveCount(3);

	const before = await page.getByTestId('preview-points').textContent();
	await page.getByTestId('oab-off').click();
	await expect(page.getByTestId('preview-turnaround')).toHaveCount(0);
	await expect(page.getByTestId('preview-points')).not.toHaveText(before ?? '');

	await page.getByRole('button', { name: 'Replace ↻' }).click();
	await page.locator('[data-testid="file-input"]').setInputFiles(
		gpxFile(
			'flat.gpx',
			`<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Flat</name><trkseg>
    <trkpt lat="41.15" lon="-81.36"></trkpt>
    <trkpt lat="41.16" lon="-81.36"></trkpt>
    <trkpt lat="41.16" lon="-81.35"></trkpt>
  </trkseg></trk>
</gpx>`
		)
	);
	await expect(page.getByTestId('preview-no-elevation')).toHaveText('No elevation in this file.');
	await expect(page.getByTestId('preview-profile')).toHaveCount(0);
	await expect(page.getByTestId('preview-map')).toBeVisible();
});
