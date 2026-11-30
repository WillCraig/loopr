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

async function downloadXml(page: Page): Promise<{ name: string; xml: string }> {
	const downloadPromise = page.waitForEvent('download');
	await page.getByTestId('download-button').click();
	const download = await downloadPromise;
	const stream = await download.createReadStream();
	const chunks: Buffer[] = [];
	for await (const chunk of stream) chunks.push(chunk as Buffer);
	return {
		name: download.suggestedFilename(),
		xml: Buffer.concat(chunks).toString('utf8')
	};
}

function trackPoints(xml: string): { lat: string; lon: string }[] {
	return [...xml.matchAll(/<trkpt lat="([^"]+)" lon="([^"]+)"/g)].map((match) => ({
		lat: match[1],
		lon: match[2]
	}));
}

const ASYMMETRIC = `<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Block</name><trkseg>
    <trkpt lat="41.1500" lon="-81.3600"><ele>100</ele></trkpt>
    <trkpt lat="41.1510" lon="-81.3600"><ele>150</ele></trkpt>
    <trkpt lat="41.1510" lon="-81.3590"><ele>140</ele></trkpt>
    <trkpt lat="41.1500" lon="-81.3590"><ele>130</ele></trkpt>
    <trkpt lat="41.1500" lon="-81.3600"><ele>120</ele></trkpt>
  </trkseg></trk>
</gpx>`;

test('reversing a closed loop swaps the climb and redraws the same point count', async ({
	page
}) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles(gpxFile('block.gpx', ASYMMETRIC));
	await expect(page.getByTestId('summary-name')).toHaveText('Block x2');
	await expect(page.getByTestId('summary-gain')).toContainText('328');
	await expect(page.getByTestId('summary-loss')).toContainText('197');
	await expect(page.getByTestId('reverse-loop-check')).not.toBeChecked();

	const drawn = page.getByTestId('preview-laps');
	const before = await drawn.getAttribute('d');
	await page.getByTestId('reverse-loop').click();

	await expect(page.getByTestId('summary-name')).toContainText('Block reversed x2');
	await expect(page.getByTestId('summary-reversed-chip')).toBeVisible();
	await expect(page.getByTestId('summary-gain')).toContainText('197');
	await expect(page.getByTestId('summary-loss')).toContainText('328');
	await expect(drawn).not.toHaveAttribute('d', before ?? '');

	const saved = await downloadXml(page);
	expect(saved.name).toBe('block-reversed-x2.gpx');
	const points = trackPoints(saved.xml);
	// 5 points, closed, two laps: 2·4+1.
	expect(points).toHaveLength(9);
	expect(points[1]).toEqual({ lat: '41.15', lon: '-81.359' });
	const shown = Number((await page.getByTestId('preview-points').textContent())?.match(/\d+/)?.[0]);
	expect(shown).toBe(points.length);
});

test('a typed name keeps reversed out of the filename', async ({ page }) => {
	await page.goto('/loopr/');
	await page
		.locator('[data-testid="file-input"]')
		.setInputFiles(gpxFile('simple_loop.gpx', readFileSync(resolve(fixtures, 'simple_loop.gpx'))));
	await page.getByTestId('reverse-loop').click();
	await page.getByRole('button', { name: 'Rename this route (optional)' }).click();
	await page.getByTestId('rename-input').fill('Evening crit');

	await expect(page.getByTestId('summary-name')).toContainText('Evening crit');
	await expect(page.getByTestId('summary-reversed-chip')).toBeVisible();
	const saved = await downloadXml(page);
	expect(saved.name).toBe('simple_loop-x2.gpx');
	expect(saved.xml).toContain('<name>Evening crit</name>');
	expect(saved.xml).not.toContain('reversed');
});

test('reversing an out-and-back produces the far point first, and does not flip the commute', async ({
	page
}) => {
	await page.goto('/loopr/');
	await page
		.locator('[data-testid="file-input"]')
		.setInputFiles(
			gpxFile('point_to_point.gpx', readFileSync(resolve(fixtures, 'point_to_point.gpx')))
		);
	await expect(page.getByTestId('summary')).toBeVisible();
	await page.getByTestId('commute-toggle').click();
	await page
		.locator('[data-testid="file-input"]')
		.setInputFiles(
			gpxFile('commute_segment.gpx', readFileSync(resolve(fixtures, 'commute_segment.gpx')))
		);
	await expect(page.getByTestId('summary-commute')).toBeVisible();

	await expect(page.getByTestId('commute-gap')).toHaveCount(0);
	await expect(page.getByTestId('commute-flip')).toHaveCount(0);
	await expect(page.getByTestId('download-button')).toBeEnabled();

	await page.getByTestId('reverse-loop').click();
	await expect(page.getByTestId('summary-name')).toContainText(
		'River Path North reversed out & back'
	);
	await expect(page.getByTestId('commute-gap')).toBeVisible();
	await expect(page.getByTestId('commute-flip')).toHaveCount(0);
	await expect(page.getByTestId('download-button')).toBeDisabled();

	await page.getByTestId('commute-gap').locator('label.check').click();
	await expect(page.getByTestId('download-button')).toBeEnabled();
	const saved = await downloadXml(page);
	expect(saved.name).toBe('point_to_point-reversed-out-and-back-with-commute.gpx');
	const points = trackPoints(saved.xml);
	// Commute still leaves from its own start. The loop, after reverse, begins at the old far point.
	expect(points[0]).toEqual({ lat: '41.148', lon: '-81.362' });
	expect(points[points.length - 1]).toEqual({ lat: '41.148', lon: '-81.362' });
	expect(points[3]).toEqual({ lat: '41.16', lon: '-81.36' });
});
