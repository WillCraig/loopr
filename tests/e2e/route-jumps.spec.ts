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

test('a commute that already meets the loop downloads without a prompt', async ({ page }) => {
	await page.goto('/loopr/');
	await page
		.locator('[data-testid="file-input"]')
		.setInputFiles(gpxFile('simple_loop.gpx', readFileSync(resolve(fixtures, 'simple_loop.gpx'))));
	await expect(page.getByTestId('summary')).toBeVisible();
	await page.getByTestId('commute-toggle').click();
	await page
		.locator('[data-testid="file-input"]')
		.setInputFiles(
			gpxFile('commute_segment.gpx', readFileSync(resolve(fixtures, 'commute_segment.gpx')))
		);
	await expect(page.getByTestId('commute-gap')).toHaveCount(0);
	await expect(page.getByTestId('commute-flip')).toHaveCount(0);
	await expect(page.getByTestId('download-button')).toBeEnabled();
});

test('an offset commute stays off until the rider confirms the gap', async ({ page }) => {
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
	const gap = page.getByTestId('commute-gap');
	await expect(gap).toBeVisible();
	await expect(gap).toContainText(/mi from the loop/i);
	await expect(page.getByTestId('download-button')).toBeDisabled();
	await expect(page.getByText('Confirm the jump between the commute and the loop.')).toBeVisible();

	await gap.getByText('Include that jump', { exact: true }).click();
	await expect(page.getByTestId('download-button')).toBeEnabled();
});

test('a backwards commute can be flipped, swapping climb out and back', async ({ page }) => {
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
	await expect(page.getByTestId('download-button')).toBeEnabled();
	const climb = page.getByTestId('summary-commute-climb');
	const climbText = async () => (await climb.textContent())?.replace(/\s+/g, ' ').trim();
	await expect.poll(climbText).toBe('0 ft up, 16 ft down');
	const rideOut = page.getByTestId('preview-out');
	await expect(rideOut).toBeVisible();
	const outBeforeFlip = await rideOut.getAttribute('d');

	await page.getByTestId('commute-flip').click();
	await expect.poll(climbText).toBe('16 ft up, 0 ft down');
	await expect(rideOut).toBeVisible();
	await expect.poll(async () => rideOut.getAttribute('d')).not.toBe(outBeforeFlip);

	const downloadPromise = page.waitForEvent('download');
	await page.getByTestId('download-button').click();
	const download = await downloadPromise;
	const stream = await download.createReadStream();
	const chunks: Buffer[] = [];
	for await (const chunk of stream) chunks.push(chunk as Buffer);
	const xml = Buffer.concat(chunks).toString('utf8');
	expect(xml.indexOf('lat="41.148"')).toBeLessThan(xml.indexOf('lat="41.151"'));
});

test('a repeated one-way route waits for confirmation, then rejoins the start', async ({
	page
}) => {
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

	await page.getByTestId('one-way-confirm').click();
	await expect(page.getByTestId('download-button')).toBeEnabled();
	const downloadPromise = page.waitForEvent('download');
	await page.getByTestId('download-button').click();
	const download = await downloadPromise;
	const stream = await download.createReadStream();
	const chunks: Buffer[] = [];
	for await (const chunk of stream) chunks.push(chunk as Buffer);
	const xml = Buffer.concat(chunks).toString('utf8');
	const lats = [...xml.matchAll(/<trkpt lat="([^"]+)"/g)].map((match) => match[1]);
	expect(lats).toHaveLength(10);
	expect(lats[4]).toBe('41.16');
	expect(lats[5]).toBe('41.15');
});
