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

const OFFSET_COMMUTE = `<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Across Town</name><trkseg>
    <trkpt lat="41.00" lon="-81.36"><ele>200</ele></trkpt>
    <trkpt lat="41.02" lon="-81.36"><ele>220</ele></trkpt>
  </trkseg></trk>
</gpx>`;

const FAR_LOOP = `<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Far Loop</name><trkseg>
    <trkpt lat="35.0000" lon="-85.0000"><ele>100</ele></trkpt>
    <trkpt lat="35.0100" lon="-85.0000"><ele>110</ele></trkpt>
    <trkpt lat="35.0100" lon="-84.9900"><ele>105</ele></trkpt>
    <trkpt lat="35.0000" lon="-84.9900"><ele>102</ele></trkpt>
    <trkpt lat="35.0000" lon="-85.0000"><ele>100</ele></trkpt>
  </trkseg></trk>
</gpx>`;

/** Load `simple_loop.gpx` with the offset commute and tick "Include that jump". */
async function confirmOffsetGap(page: Page) {
	await page.goto('/loopr/');
	await page
		.locator('[data-testid="file-input"]')
		.setInputFiles(gpxFile('simple_loop.gpx', readFileSync(resolve(fixtures, 'simple_loop.gpx'))));
	await expect(page.getByTestId('summary')).toBeVisible();
	await page.getByTestId('commute-toggle').click();
	await page
		.locator('[data-testid="file-input"]')
		.setInputFiles(gpxFile('offset.gpx', OFFSET_COMMUTE));
	await expect(page.getByTestId('commute-gap')).toBeVisible();
	await page.getByTestId('commute-gap').getByText('Include that jump', { exact: true }).click();
	await expect(page.getByTestId('commute-gap-check')).toBeChecked();
	await expect(page.getByTestId('download-button')).toBeEnabled();
}

/** The loop drop zone is first in the DOM; the commute's Replace is last. */
async function replaceLoop(page: Page, name: string, contents: string) {
	await page.getByRole('button', { name: 'Replace ↻' }).first().click();
	await page.locator('[data-testid="file-input"]').setInputFiles(gpxFile(name, contents));
	await expect(page.getByTestId('summary')).toBeVisible();
}

async function replaceCommute(page: Page, name: string, contents: string) {
	await page.getByRole('button', { name: 'Replace ↻' }).last().click();
	await page.locator('[data-testid="file-input"]').setInputFiles(gpxFile(name, contents));
	await expect(page.getByTestId('commute-gap')).toBeVisible();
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

test('replacing the loop file clears a confirmed commute gap', async ({ page }) => {
	await confirmOffsetGap(page);

	await replaceLoop(page, 'far_loop.gpx', FAR_LOOP);

	const gap = page.getByTestId('commute-gap');
	await expect(gap).toBeVisible();
	await expect(gap).toContainText(/mi from the loop/i);
	await expect(page.getByTestId('commute-gap-check')).not.toBeChecked();
	await expect(page.getByTestId('download-button')).toBeDisabled();
	await expect(page.getByText('Confirm the jump between the commute and the loop.')).toBeVisible();

	await gap.getByText('Include that jump', { exact: true }).click();
	await expect(page.getByTestId('commute-gap-check')).toBeChecked();
	await expect(page.getByTestId('download-button')).toBeEnabled();
});

test('the track picker clears a confirmed gap, and switching back does not resurrect it', async ({
	page
}) => {
	const twoLoops = `<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Near Loop</name><trkseg>
    <trkpt lat="41.1500" lon="-81.3600"><ele>300</ele></trkpt>
    <trkpt lat="41.1510" lon="-81.3600"><ele>320</ele></trkpt>
    <trkpt lat="41.1510" lon="-81.3590"><ele>310</ele></trkpt>
    <trkpt lat="41.1500" lon="-81.3590"><ele>305</ele></trkpt>
    <trkpt lat="41.1500" lon="-81.3600"><ele>300</ele></trkpt>
  </trkseg></trk>
  <trk><name>Far Loop</name><trkseg>
    <trkpt lat="35.0000" lon="-85.0000"><ele>100</ele></trkpt>
    <trkpt lat="35.0100" lon="-85.0000"><ele>110</ele></trkpt>
    <trkpt lat="35.0100" lon="-84.9900"><ele>105</ele></trkpt>
    <trkpt lat="35.0000" lon="-84.9900"><ele>102</ele></trkpt>
    <trkpt lat="35.0000" lon="-85.0000"><ele>100</ele></trkpt>
  </trkseg></trk>
</gpx>`;
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles(gpxFile('two.gpx', twoLoops));
	await expect(page.getByTestId('summary')).toBeVisible();
	await page.getByTestId('commute-toggle').click();
	await page
		.locator('[data-testid="file-input"]')
		.setInputFiles(gpxFile('offset.gpx', OFFSET_COMMUTE));
	await expect(page.getByTestId('commute-gap')).toBeVisible();
	await page.getByTestId('commute-gap').getByText('Include that jump', { exact: true }).click();
	await expect(page.getByTestId('download-button')).toBeEnabled();

	await page.getByTestId('track-choice-1').click();
	await expect(page.getByTestId('summary-name')).toContainText('Far Loop');
	await expect(page.getByTestId('commute-gap')).toBeVisible();
	await expect(page.getByTestId('commute-gap-check')).not.toBeChecked();
	await expect(page.getByTestId('download-button')).toBeDisabled();

	await page.getByTestId('track-choice-0').click();
	await expect(page.getByTestId('summary-name')).toContainText('Near Loop');
	await expect(page.getByTestId('commute-gap-check')).not.toBeChecked();
	await expect(page.getByTestId('download-button')).toBeDisabled();
	await expect(page.getByText('Confirm the jump between the commute and the loop.')).toBeVisible();
});

test('replacing the commute file clears a confirmed gap', async ({ page }) => {
	await confirmOffsetGap(page);

	await replaceCommute(
		page,
		'offset2.gpx',
		`<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Elsewhere</name><trkseg>
    <trkpt lat="41.00" lon="-81.36"><ele>200</ele></trkpt>
    <trkpt lat="41.05" lon="-81.36"><ele>220</ele></trkpt>
  </trkseg></trk>
</gpx>`
	);

	await expect(page.getByTestId('commute-gap-check')).not.toBeChecked();
	await expect(page.getByTestId('download-button')).toBeDisabled();
	await page.getByTestId('commute-gap').getByText('Include that jump', { exact: true }).click();
	await expect(page.getByTestId('download-button')).toBeEnabled();
});

test('clearing the loop and loading the sample clears a confirmed gap', async ({ page }) => {
	await confirmOffsetGap(page);

	await page.getByRole('button', { name: 'Replace ↻' }).first().click();
	await page.getByTestId('sample-button').click();
	await expect(page.getByTestId('summary')).toBeVisible();

	await expect(page.getByTestId('commute-gap')).toBeVisible();
	await expect(page.getByTestId('commute-gap-check')).not.toBeChecked();
	await expect(page.getByTestId('download-button')).toBeDisabled();
});

test('a stale commute flip does not survive replacing the loop', async ({ page }) => {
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
	await page.getByTestId('commute-flip').click();
	await expect(page.getByTestId('commute-flip-check')).toBeChecked();
	const climb = page.getByTestId('summary-commute-climb');
	const climbText = async () => (await climb.textContent())?.replace(/\s+/g, ' ').trim();
	await expect.poll(climbText).toBe('16 ft up, 0 ft down');

	// Same loop start, different loop file: the flip must still be cleared.
	await replaceLoop(
		page,
		'other_loop.gpx',
		`<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Other Loop</name><trkseg>
    <trkpt lat="41.1500" lon="-81.3600"><ele>300</ele></trkpt>
    <trkpt lat="41.1600" lon="-81.3600"><ele>320</ele></trkpt>
    <trkpt lat="41.1600" lon="-81.3500"><ele>310</ele></trkpt>
    <trkpt lat="41.1500" lon="-81.3500"><ele>305</ele></trkpt>
    <trkpt lat="41.1500" lon="-81.3600"><ele>300</ele></trkpt>
  </trkseg></trk>
</gpx>`
	);
	await expect(page.getByTestId('commute-flip')).toBeVisible();
	await expect(page.getByTestId('commute-flip-check')).not.toBeChecked();
	await expect.poll(climbText).toBe('0 ft up, 16 ft down');
});

test('a confirmed gap survives a units toggle and reversing a closed loop', async ({ page }) => {
	await confirmOffsetGap(page);

	await page.getByRole('radio', { name: 'km', exact: true }).click();
	await expect(page.getByTestId('commute-gap')).toContainText(/km from the loop/i);
	await expect(page.getByTestId('commute-gap-check')).toBeChecked();
	await expect(page.getByTestId('download-button')).toBeEnabled();

	await page.getByTestId('reverse-loop').click();
	await expect(page.getByTestId('commute-gap-check')).toBeChecked();
	await expect(page.getByTestId('download-button')).toBeEnabled();

	await page.getByRole('radio', { name: 'mi', exact: true }).click();
	await expect(page.getByTestId('commute-gap-check')).toBeChecked();
	await expect(page.getByTestId('download-button')).toBeEnabled();
});

test('a confirmed gap survives changing the simplify point target', async ({ page }) => {
	// A closed square loop with enough points that 9 laps bust the point
	// budget, which is what makes the simplify control appear. Thinning
	// preserves the first/last points, so the confirmed join must survive.
	const perSide = 1500;
	const points: string[] = [];
	const seg = (lat0: number, lon0: number, lat1: number, lon1: number) => {
		for (let i = 0; i < perSide; i++) {
			const t = i / perSide;
			points.push(
				`    <trkpt lat="${(lat0 + (lat1 - lat0) * t).toFixed(6)}" lon="${(lon0 + (lon1 - lon0) * t).toFixed(6)}"><ele>100</ele></trkpt>`
			);
		}
	};
	seg(41.15, -81.36, 41.16, -81.36);
	seg(41.16, -81.36, 41.16, -81.35);
	seg(41.16, -81.35, 41.15, -81.35);
	seg(41.15, -81.35, 41.15, -81.36);
	points.push(`    <trkpt lat="41.150000" lon="-81.360000"><ele>100</ele></trkpt>`);
	const bigLoop = `<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Big Loop</name><trkseg>
${points.join('\n')}
  </trkseg></trk>
</gpx>`;

	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles(gpxFile('big.gpx', bigLoop));
	await expect(page.getByTestId('summary')).toBeVisible({ timeout: 15000 });
	await page.getByTestId('commute-toggle').click();
	await page
		.locator('[data-testid="file-input"]')
		.setInputFiles(gpxFile('offset.gpx', OFFSET_COMMUTE));
	await expect(page.getByTestId('commute-gap')).toBeVisible();
	await page.getByTestId('commute-gap').getByText('Include that jump', { exact: true }).click();
	await expect(page.getByTestId('commute-gap-check')).toBeChecked();

	await page.getByTestId('laps-input').fill('9');
	await expect(page.getByTestId('simplify')).toBeVisible();
	await expect(page.getByTestId('commute-gap-check')).toBeChecked();

	await page.getByTestId('point-target').fill('500');
	await expect(page.getByTestId('simplify-tolerance')).toBeVisible();
	await expect(page.getByTestId('commute-gap-check')).toBeChecked();
	await expect(page.getByTestId('download-button')).toBeEnabled();
});

test('replacing the loop clears a confirmed one-way jump', async ({ page }) => {
	await page.goto('/loopr/');
	await page
		.locator('[data-testid="file-input"]')
		.setInputFiles(
			gpxFile('point_to_point.gpx', readFileSync(resolve(fixtures, 'point_to_point.gpx')))
		);
	await page.getByTestId('oab-off').click();
	await page.getByTestId('laps-input').fill('2');
	await expect(page.getByTestId('one-way-confirm')).toBeVisible();
	await page.getByTestId('one-way-confirm').click();
	await expect(page.getByTestId('one-way-confirm-check')).toBeChecked();
	await expect(page.getByTestId('download-button')).toBeEnabled();

	await replaceLoop(
		page,
		'other_p2p.gpx',
		`<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Other Path</name><trkseg>
    <trkpt lat="40.0000" lon="-80.0000"><ele>100</ele></trkpt>
    <trkpt lat="40.0050" lon="-80.0000"><ele>110</ele></trkpt>
    <trkpt lat="40.0100" lon="-80.0000"><ele>120</ele></trkpt>
  </trkseg></trk>
</gpx>`
	);
	await page.getByTestId('oab-off').click();
	await page.getByTestId('laps-input').fill('2');
	await expect(page.getByTestId('one-way-confirm')).toBeVisible();
	await expect(page.getByTestId('one-way-confirm-check')).not.toBeChecked();
	await expect(page.getByTestId('download-button')).toBeDisabled();

	await page.getByTestId('one-way-confirm').click();
	await expect(page.getByTestId('download-button')).toBeEnabled();
});
