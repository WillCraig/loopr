import { expect, test, type Page } from '@playwright/test';

const TWO_TRACKS = `<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Short Loop</name><trkseg>
    <trkpt lat="10.000" lon="0"><ele>100</ele></trkpt>
    <trkpt lat="10.001" lon="0"><ele>100</ele></trkpt>
    <trkpt lat="10.001" lon="0.001"><ele>100</ele></trkpt>
    <trkpt lat="10.000" lon="0.001"><ele>100</ele></trkpt>
    <trkpt lat="10.000" lon="0"><ele>100</ele></trkpt>
  </trkseg></trk>
  <trk><name>Long Loop</name><trkseg>
    <trkpt lat="20.000" lon="1"><ele>50</ele></trkpt>
    <trkpt lat="20.010" lon="1"><ele>90</ele></trkpt>
    <trkpt lat="20.010" lon="1.010"><ele>70</ele></trkpt>
    <trkpt lat="20.000" lon="1.010"><ele>55</ele></trkpt>
    <trkpt lat="20.000" lon="1"><ele>50</ele></trkpt>
  </trkseg></trk>
</gpx>`;

const LOOP_THEN_ROAD = `<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Park Loop</name><trkseg>
    <trkpt lat="10" lon="0"/><trkpt lat="10.001" lon="0"/><trkpt lat="10" lon="0"/>
  </trkseg></trk>
  <trk><name>River Road</name><trkseg>
    <trkpt lat="30" lon="0"/><trkpt lat="30.05" lon="0"/>
  </trkseg></trk>
</gpx>`;

const GOOD_PLUS_COURSE_POINT = `<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Real Loop</name><trkseg>
    <trkpt lat="41.15" lon="-81.36"/><trkpt lat="41.16" lon="-81.36"/><trkpt lat="41.15" lon="-81.36"/>
  </trkseg></trk>
  <trk><name>Course Point</name><trkseg><trkpt lat="41.155" lon="-81.36"/></trkseg></trk>
</gpx>`;

const TWO_GOOD_PLUS_DROPPED = `<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Park Loop</name><trkseg>
    <trkpt lat="10" lon="0"/><trkpt lat="10.001" lon="0"/><trkpt lat="10" lon="0"/>
  </trkseg></trk>
  <trk><name>Course Point</name><trkseg><trkpt lat="10.0005" lon="0"/></trkseg></trk>
  <trk><name>River Road</name><trkseg>
    <trkpt lat="30" lon="0"/><trkpt lat="30.05" lon="0"/>
  </trkseg></trk>
</gpx>`;

const TWO_TRACK_COMMUTE = `<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Home Spur</name><trkseg>
    <trkpt lat="41.1480" lon="-81.3620"><ele>295</ele></trkpt>
    <trkpt lat="41.1490" lon="-81.3610"><ele>297</ele></trkpt>
    <trkpt lat="41.1500" lon="-81.3600"><ele>300</ele></trkpt>
  </trkseg></trk>
  <trk><name>Detour</name><trkseg>
    <trkpt lat="41.1400" lon="-81.3700"><ele>10</ele></trkpt>
    <trkpt lat="41.1410" lon="-81.3710"><ele>12</ele></trkpt>
  </trkseg></trk>
</gpx>`;

function gpxFile(name: string, xml: string) {
	return {
		name,
		mimeType: 'application/gpx+xml',
		buffer: Buffer.from(xml)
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

test('a one-track file keeps the current flow', async ({ page }) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles(
		gpxFile(
			'simple_loop.gpx',
			`<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Kent Square Loop</name><trkseg>
    <trkpt lat="41.1500" lon="-81.3600"><ele>300</ele></trkpt>
    <trkpt lat="41.1510" lon="-81.3600"><ele>320</ele></trkpt>
    <trkpt lat="41.1510" lon="-81.3590"><ele>310</ele></trkpt>
    <trkpt lat="41.1500" lon="-81.3590"><ele>305</ele></trkpt>
    <trkpt lat="41.1500" lon="-81.3600"><ele>300</ele></trkpt>
  </trkseg></trk>
</gpx>`
		)
	);
	await expect(page.getByTestId('track-picker')).toHaveCount(0);
	await expect(page.getByTestId('summary-name')).toContainText('Kent Square Loop x2');
	await expect(page.getByTestId('summary-laps')).toHaveText('2');
});

test('the review and the download describe the chosen track only', async ({ page }) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles(gpxFile('two.gpx', TWO_TRACKS));
	await expect(page.getByTestId('track-picker')).toBeVisible();
	await expect(page.getByTestId('track-picker')).toContainText(
		'The other tracks will not be in the download.'
	);
	await expect(page.getByTestId('summary-name')).toContainText('Short Loop x2');
	await expect(page.getByTestId('oab-callout')).toHaveCount(0);

	const shortXml = await downloadXml(page);
	expect(shortXml.match(/<trk>/g)).toHaveLength(1);
	expect(shortXml).toContain('Short Loop x2');
	expect(shortXml).not.toContain('20.01');

	const before = await page.getByTestId('summary-total').textContent();
	await page.getByTestId('track-choice-1').click();
	await expect(page.getByTestId('summary-name')).toContainText('Long Loop x2');
	await expect(page.getByTestId('summary-total')).not.toHaveText(before ?? '');

	const longXml = await downloadXml(page);
	expect(longXml.match(/<trk>/g)).toHaveLength(1);
	expect(longXml).toContain('Long Loop x2');
	expect(longXml).not.toContain('10.001');
});

test('out-and-back follows the chosen track, not a later one', async ({ page }) => {
	await page.goto('/loopr/');
	await page
		.locator('[data-testid="file-input"]')
		.setInputFiles(gpxFile('mixed.gpx', LOOP_THEN_ROAD));
	await expect(page.getByTestId('oab-callout')).toHaveCount(0);
	await expect(page.getByTestId('summary-name')).toContainText('Park Loop x2');

	await page.getByTestId('track-choice-1').click();
	await expect(page.getByTestId('oab-callout')).toBeVisible();
	await expect(page.getByTestId('summary-name')).toContainText('River Road out & back');
	await expect(page.getByTestId('laps-input')).toHaveValue('1');
});

test('a multi-track commute names its first track and can be saved with no lap', async ({
	page
}) => {
	await page.goto('/loopr/');
	await page
		.locator('[data-testid="file-input"]')
		.first()
		.setInputFiles({
			name: 'simple_loop.gpx',
			mimeType: 'application/gpx+xml',
			buffer: Buffer.from(
				`<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Kent Square Loop</name><trkseg>
    <trkpt lat="41.1500" lon="-81.3600"><ele>300</ele></trkpt>
    <trkpt lat="41.1510" lon="-81.3600"><ele>320</ele></trkpt>
    <trkpt lat="41.1500" lon="-81.3600"><ele>300</ele></trkpt>
  </trkseg></trk>
</gpx>`
			)
		});

	await expect(page.getByTestId('summary')).toBeVisible();
	await page.getByTestId('commute-toggle').click();
	await page
		.locator('section')
		.filter({ hasText: '01b — Commute' })
		.getByTestId('file-input')
		.setInputFiles(gpxFile('commute.gpx', TWO_TRACK_COMMUTE));
	await expect(page.getByTestId('commute-track-note')).toHaveText(
		'Using the first track, Home Spur.'
	);
	await expect(page.getByText('in the file')).toBeVisible();

	await page.getByRole('radio', { name: 'Minimum distance' }).click();
	await page.getByTestId('min-distance-input').fill('0.1');
	await page.getByRole('radio', { name: /Total ride/ }).click();
	await expect(page.getByTestId('commute-covers')).toBeVisible();
	await expect(page.getByTestId('summary-laps')).toHaveText('1');

	const kept = await downloadXml(page);
	expect(kept).toContain('41.151');

	await page.getByTestId('commute-only').click();
	await expect(page.getByTestId('summary-laps')).toHaveText('0');
	await expect(page.getByTestId('summary-name')).toContainText('Home Spur out & back');

	const downloadPromise = page.waitForEvent('download');
	await page.getByTestId('download-button').click();
	const download = await downloadPromise;
	expect(download.suggestedFilename()).toBe('simple_loop-commute-only.gpx');
	const stream = await download.createReadStream();
	const chunks: Buffer[] = [];
	for await (const chunk of stream) chunks.push(chunk as Buffer);
	const xml = Buffer.concat(chunks).toString('utf8');
	expect(xml).toContain('Home Spur out &amp; back');
	expect(xml).not.toContain('41.151');
	expect(xml).not.toContain('-81.37');
	expect(xml.match(/<trk>/g)).toHaveLength(1);
});

test('a single-point track alongside a good loop is ignored, named, and still downloads', async ({
	page
}) => {
	await page.goto('/loopr/');
	await page
		.locator('[data-testid="file-input"]')
		.setInputFiles(gpxFile('mixed.gpx', GOOD_PLUS_COURSE_POINT));
	await expect(page.getByTestId('dropped-tracks-notice')).toHaveText(
		'Ignored 1 track with no usable points: Course Point'
	);
	await expect(page.getByTestId('track-picker')).toHaveCount(0);
	await expect(page.getByTestId('summary-name')).toContainText('Real Loop x2');

	const xml = await downloadXml(page);
	expect(xml.match(/<trk>/g)).toHaveLength(1);
	expect(xml).toContain('Real Loop x2');
	expect(xml).not.toContain('41.155');
});

test('when more than one usable track remains the picker opens over the survivors only', async ({
	page
}) => {
	await page.goto('/loopr/');
	await page
		.locator('[data-testid="file-input"]')
		.setInputFiles(gpxFile('mixed.gpx', TWO_GOOD_PLUS_DROPPED));
	await expect(page.getByTestId('dropped-tracks-notice')).toHaveText(
		'Ignored 1 track with no usable points: Course Point'
	);
	await expect(page.getByTestId('track-picker')).toBeVisible();
	await expect(page.getByTestId('summary-name')).toContainText('Park Loop x2');

	// Choice 1 is the second survivor, not the dropped course point.
	await page.getByTestId('track-choice-1').click();
	await expect(page.getByTestId('summary-name')).toContainText('River Road out & back');
});
