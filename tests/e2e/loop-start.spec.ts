import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { haversine } from '../../src/lib/gpx/geo';

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = resolve(here, '..', 'fixtures');

function gpxFile(name: string) {
	return {
		name: `${name}.gpx`,
		mimeType: 'application/gpx+xml',
		buffer: readFileSync(resolve(fixtures, `${name}.gpx`))
	};
}

async function downloadXml(page: Page): Promise<string> {
	const downloadPromise = page.waitForEvent('download');
	await page.getByTestId('download-button').click();
	const download = await downloadPromise;
	const stream = await download.createReadStream();
	const chunks: Buffer[] = [];
	for await (const chunk of stream) chunks.push(chunk as Buffer);
	return Buffer.concat(chunks).toString('utf8');
}

function firstPoint(xml: string): { lat: number; lon: number } {
	const match = xml.match(/<trkpt lat="([^"]+)" lon="([^"]+)"/);
	if (!match) throw new Error('no track point');
	return { lat: Number(match[1]), lon: Number(match[2]) };
}

function waypoint(xml: string, name: string): { lat: number; lon: number } {
	const block = xml.split('<wpt').find((part) => part.includes(`<name>${name}</name>`));
	if (!block) throw new Error(`missing ${name}`);
	const match = block.match(/lat="([^"]+)" lon="([^"]+)"/);
	if (!match) throw new Error(`missing coordinates for ${name}`);
	return { lat: Number(match[1]), lon: Number(match[2]) };
}

test('moving the start by a distance keeps the loop length and moves lap 2', async ({ page }) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles(gpxFile('simple_loop'));
	await expect(page.getByTestId('start-seam')).toBeVisible();
	await page.getByRole('radio', { name: 'km' }).click();
	const total = page.getByTestId('summary-total');
	const before = await total.textContent();

	const leg = haversine(41.15, -81.36, 41.151, -81.36);
	await page.getByTestId('start-distance').fill((leg / 1000).toFixed(6));
	await expect(total).toHaveText(before ?? '');

	const xml = await downloadXml(page);
	const start = firstPoint(xml);
	expect(start.lat).toBeCloseTo(41.151, 4);
	expect(start.lon).toBeCloseTo(-81.36, 4);
	const lap2 = waypoint(xml, 'Lap 2 start');
	expect(haversine(lap2.lat, lap2.lon, start.lat, start.lon)).toBeCloseTo(15, 0);
	expect(haversine(lap2.lat, lap2.lon, 41.15, -81.36)).toBeGreaterThan(50);
});

test('dragging the drawn loop moves the start distance', async ({ page }) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles(gpxFile('simple_loop'));
	const distance = page.getByTestId('start-distance');
	await expect(distance).toHaveValue('0');
	const line = page.getByTestId('preview-laps');
	const box = await line.boundingBox();
	if (!box) throw new Error('loop line has no box');
	await line.click({ position: { x: box.width / 2, y: 4 }, force: true });
	await expect(distance).not.toHaveValue('0');
});

test('100 laps on the short loop download 100 distinct lap pins', async ({ page }) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles(gpxFile('simple_loop'));
	await expect(page.getByTestId('start-seam')).toBeVisible();
	await page.getByTestId('laps-input').fill('100');
	await expect(page.getByTestId('download-button')).toBeEnabled();

	const xml = await downloadXml(page);
	const pins = [
		...xml.matchAll(/<wpt lat="([^"]+)" lon="([^"]+)">[\s\S]*?<name>Lap \d+ start<\/name>/g)
	].map((m) => `${m[1]},${m[2]}`);
	expect(pins).toHaveLength(100);
	expect(new Set(pins).size).toBe(100);
});

test('markers that cannot fit on a tiny loop block the download until markers are off', async ({
	page
}) => {
	await page.goto('/loopr/');
	const tiny = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="loopr-test" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Tiny Loop</name><trkseg>
    <trkpt lat="0" lon="0"/><trkpt lat="0.000005" lon="0"/>
    <trkpt lat="0.000005" lon="0.000005"/><trkpt lat="0" lon="0.000005"/>
    <trkpt lat="0" lon="0"/>
  </trkseg></trk>
</gpx>`;
	await page.locator('[data-testid="file-input"]').setInputFiles({
		name: 'tiny_loop.gpx',
		mimeType: 'application/gpx+xml',
		buffer: Buffer.from(tiny)
	});
	await expect(page.getByTestId('start-seam')).toBeVisible();
	// ~2.2 m loop at the default 2 laps: markers on cannot be spaced 1 m apart.
	await expect(page.getByTestId('download-button')).toBeDisabled();
	await expect(page.getByText(/too short to space that many lap markers/)).toBeVisible();

	// The checkbox itself is visually hidden behind a custom box; click its label.
	await page.getByText('Add a marker at the start of each lap').click();
	await expect(page.getByTestId('download-button')).toBeEnabled();
});

test('a point-to-point route has no start control', async ({ page }) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles(gpxFile('point_to_point'));
	await expect(page.getByTestId('oab-callout')).toBeVisible();
	await expect(page.getByTestId('start-seam')).toHaveCount(0);
});
