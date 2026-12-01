import { expect, test } from '@playwright/test';

function denseSquare(): Buffer {
	const corners: Array<[number, number]> = [
		[40, -80],
		[40.02, -80],
		[40.02, -79.98],
		[40, -79.98]
	];
	const perSide = 125;
	const body: string[] = [];
	for (let side = 0; side < corners.length; side++) {
		const start = corners[side];
		const next = corners[(side + 1) % corners.length];
		if (!start || !next) continue;
		const [lat, lon] = start;
		const [nextLat, nextLon] = next;
		for (let step = 0; step < perSide; step++) {
			const t = step / perSide;
			let pointLat = lat + (nextLat - lat) * t;
			const pointLon = lon + (nextLon - lon) * t;
			if (side === 1 && step === 62) pointLat += 0.0004;
			body.push(
				`<trkpt lat="${pointLat.toFixed(6)}" lon="${pointLon.toFixed(6)}"><ele>10</ele></trkpt>`
			);
		}
	}
	body.push('<trkpt lat="40.000000" lon="-80.000000"><ele>10</ele></trkpt>');
	return Buffer.from(
		`<?xml version="1.0"?><gpx version="1.1" creator="t" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Dense square</name><trkseg>${body.join('')}</trkseg></trk></gpx>`
	);
}

test('a dense loop can be thinned under the point budget', async ({ page }) => {
	await page.goto('/loopr/');
	await page.locator('[data-testid="file-input"]').setInputFiles({
		name: 'dense-square.gpx',
		mimeType: 'application/gpx+xml',
		buffer: denseSquare()
	});
	await expect(page.getByTestId('simplify')).toHaveCount(0);
	await expect(page.getByTestId('download-button')).toBeEnabled();

	await page.getByTestId('laps-input').fill('100');
	const budget = page.getByTestId('point-budget');
	await expect(budget).toBeVisible();
	await expect(budget).toContainText(/not shortened/i);
	await expect(page.getByTestId('download-button')).toBeDisabled();
	await expect(page.getByTestId('preview-original')).toHaveCount(0);

	await page.getByTestId('point-target').fill('5');
	await expect(budget).toHaveCount(0);
	await expect(page.getByTestId('download-button')).toBeEnabled();
	await expect(page.getByTestId('simplify-tolerance')).toBeVisible();
	const original = await page.getByTestId('preview-original').getAttribute('d');
	const simplified = await page.getByTestId('preview-laps').getAttribute('d');
	expect(original).toBeTruthy();
	expect(simplified).toBeTruthy();
	expect(simplified).not.toBe(original);

	const shown = await page.getByTestId('preview-points').textContent();
	const shownCount = Number(shown?.replace(/[^0-9]/g, ''));
	const downloadPromise = page.waitForEvent('download');
	await page.getByTestId('download-button').click();
	const download = await downloadPromise;
	const stream = await download.createReadStream();
	const chunks: Buffer[] = [];
	for await (const chunk of stream) chunks.push(chunk as Buffer);
	const xml = Buffer.concat(chunks).toString('utf8');
	const downloadedCount = xml.match(/<trkpt /g)?.length ?? 0;
	expect(downloadedCount).toBe(shownCount);
	expect(downloadedCount).toBeLessThan(50_000);
});
