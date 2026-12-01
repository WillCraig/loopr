import { expect, test } from '@playwright/test';

const EARTH_RADIUS_M = 6371008.8;

/** A point `north` meters north and `east` meters east of the equator. */
function trkpt(north: number, east: number, ele?: number): string {
	const lat = (north / EARTH_RADIUS_M) * (180 / Math.PI);
	const lon = (east / EARTH_RADIUS_M) * (180 / Math.PI);
	const elevation = ele === undefined ? '' : `<ele>${ele}</ele>`;
	return `<trkpt lat="${lat}" lon="${lon}">${elevation}</trkpt>`;
}

/**
 * Closed 400 m square. The north side jitters (raw gain 16 m, one 100 m window
 * of +2 m). The east side has no elevation, which used to be read as a climb
 * from sea level.
 */
const GAP_LOOP = `<?xml version="1.0"?>
<gpx version="1.1" creator="x" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Gap Loop</name><trkseg>
    ${trkpt(0, 0, 100)}
    ${trkpt(25, 0, 108)}
    ${trkpt(50, 0, 101)}
    ${trkpt(75, 0, 109)}
    ${trkpt(100, 0, 102)}
    ${trkpt(100, 100)}
    ${trkpt(0, 100, 102)}
    ${trkpt(0, 0, 100)}
  </trkseg></trk>
</gpx>`;

test('a gap in elevation is not climb, and the hint names the figure the target used', async ({
	page
}) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles({
		name: 'gap-loop.gpx',
		mimeType: 'application/gpx+xml',
		buffer: Buffer.from(GAP_LOOP)
	});

	// Two laps of the 16 m raw gain. The old sum booked the gap and showed about 774 ft.
	await expect(page.getByTestId('summary-gain')).toContainText('105');
	await expect(page.getByTestId('summary-unknown-elevation')).toHaveText(
		'0.1 mi of each lap had no elevation.'
	);

	await page.getByRole('radio', { name: 'Minimum climbing' }).click();
	await page.getByTestId('min-elevation-input').fill('30');
	const hint = page.getByTestId('elevation-hint');
	await expect(hint).toContainText('1 lap');
	await expect(hint).toContainText('using raw gain');
	await expect(page.getByTestId('elevation-unknown')).toContainText('0.1 mi');

	await page.getByRole('radio', { name: /Smoothed gain/ }).click();
	await expect(hint).toContainText('5 laps');
	await expect(hint).toContainText('using smoothed gain');
	// The card keeps the raw sum: 5 laps of 16 m, not 5 laps of the smoothed 2 m.
	await expect(page.getByTestId('summary-gain')).toContainText('262');
	await expect(page.getByTestId('summary')).toContainText('52 ft / lap');
});
