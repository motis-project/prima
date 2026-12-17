import { test, expect, type Page } from '@playwright/test';
import { writeFileSync } from 'fs';
import { sql } from 'kysely';
import { tmpdir } from 'os';
import { join } from 'path';
import QRCode from 'qrcode';
import { hashPassword } from '../src/lib/server/auth/password';
import { DAY, HOUR, MINUTE, SECOND } from '../src/lib/util/time';
import { login, in6Days, execSQL, TAXI_OWNER, offset, dayString, logout } from './utils';
import {
	clearE2EData,
	seedAvailability,
	seedTourWithEvents,
	seedUser,
	seedVehicle,
	seedWeisswasserCompany
} from './testData';

const fromTime = in6Days.getTime();
const toTime = in6Days.getTime() + DAY - SECOND;
const taxiOwnerEmail = TAXI_OWNER.email;
const customerEmail = 'driver-test-customer@test.de';

const seededTicketCode = '12345';
const cameraFeed = join(tmpdir(), 'prima-e2e-ticket.y4m');
writeQrCodeVideo(seededTicketCode, cameraFeed);

test.use({
	permissions: ['camera'],
	launchOptions: {
		slowMo: 200,
		args: [
			'--use-fake-ui-for-media-stream',
			'--use-fake-device-for-media-stream',
			`--use-file-for-fake-video-capture=${cameraFeed}`
		]
	}
});

test.beforeAll(async () => {
	const taxiOwnerPasswordHash = await hashPassword(TAXI_OWNER.password);
	const customerPasswordHash = await hashPassword('longEnough2');

	await clearE2EData();
	const companyId = await seedWeisswasserCompany();

	await seedUser({
		email: taxiOwnerEmail,
		passwordHash: taxiOwnerPasswordHash,
		companyId,
		isTaxiOwner: true
	});
	const customerId = await seedUser({
		email: customerEmail,
		name: 'driver test customer',
		passwordHash: customerPasswordHash
	});

	const vehicle1 = await seedVehicle({ licensePlate: 'GR-TU-11', companyId });
	await seedVehicle({ licensePlate: 'GR-TU-12', companyId });

	const availabilityStart = in6Days.getTime() + HOUR * 7;
	await seedAvailability({
		startTime: availabilityStart,
		endTime: availabilityStart + HOUR * 3,
		vehicleId: vehicle1
	});

	await seedTourWithEvents({
		vehicleId: vehicle1,
		customerId,
		pickupTime: availabilityStart + HOUR,
		dropoffTime: availabilityStart + HOUR + MINUTE * 30
	});
	await seedTourWithEvents({
		vehicleId: vehicle1,
		customerId,
		pickupTime: availabilityStart + HOUR * 2,
		dropoffTime: availabilityStart + HOUR * 2 + MINUTE * 30
	});
});

test('Get tours', async ({ page }) => {
	await login(page, TAXI_OWNER);

	const response = await page
		.context()
		.request.get(`/api/driver/tour?fromTime=${fromTime}&toTime=${toTime}`);
	expect(response.status()).toBe(200);

	const responseBody = await response.json();
	expect(responseBody).toHaveLength(2);
	expect(responseBody[0]).toHaveProperty('tourId');
	expect(responseBody[0]).toHaveProperty('events');

	const events = responseBody[0]['events'];
	expect(events).toHaveLength(2);
	expect(events[0]).toHaveProperty('requestId');

	const requestId = events[0]['requestId'];
	expect(requestId).not.toBeNaN();
});

test('Get vehicles', async ({ page }) => {
	await login(page, TAXI_OWNER);

	const response = await page.context().request.get('/api/driver/vehicle');
	expect(response.status()).toBe(200);

	const responseBody = await response.json();
	expect(responseBody).not.toHaveLength(0);
});

test('Set ticket checked', async ({ page }) => {
	await login(page, TAXI_OWNER);

	const toursResponse = await page
		.context()
		.request.get(`/api/driver/tour?fromTime=${fromTime}&toTime=${toTime}`);
	expect(toursResponse.status()).toBe(200);

	const tours = await toursResponse.json();
	expect(tours).toHaveLength(2);
	expect(tours[0]).toHaveProperty('events');

	const events = tours[0]['events'];
	expect(events).toHaveLength(2);
	expect(events[0]).toHaveProperty('requestId');

	const requestId = events[0]['requestId'];
	expect(requestId).not.toBeNaN();

	const ticketCode = 'a7d421840cf89e052d7c1aa74caf66d8';
	await execSQL(sql`UPDATE "request" SET ticket_code = ${ticketCode} WHERE id = ${requestId}`);

	const response1 = await page
		.context()
		.request.put(`/api/driver/ticket?requestId=${requestId}&ticketCode=${ticketCode}`);
	expect(response1.status()).toBe(204);

	const response2 = await page
		.context()
		.request.put(`/api/driver/ticket?requestId="NaN"&ticketCode=${ticketCode}`);
	expect(response2.status()).toBe(400);

	const response3 = await page
		.context()
		.request.put(`/api/driver/ticket?requestId=${requestId}&ticketCode=invalidCode`);
	expect(response3.status()).toBe(404);
});

test('Set tour fare', async ({ page }) => {
	await login(page, TAXI_OWNER);

	const toursResponse = await page
		.context()
		.request.get(`/api/driver/tour?fromTime=${fromTime}&toTime=${toTime}`);
	expect(toursResponse.status()).toBe(200);

	const tours = await toursResponse.json();
	expect(tours).toHaveLength(2);
	expect(tours[0]).toHaveProperty('tourId');

	const tourId = tours[0]['tourId'];
	expect(tourId).not.toBeNaN();

	const fare = 1234;

	const response1 = await page
		.context()
		.request.put(`/api/driver/fare?tourId=${tourId}&fare=${fare}`);
	expect(response1.status()).toBe(204);

	const response2 = await page.context().request.put(`/api/driver/fare?tourId=NaN&fare=${fare}`);
	expect(response2.status()).toBe(400);

	const response3 = await page.context().request.put(`/api/driver/fare?tourId=${tourId}&fare=NaN`);
	expect(response3.status()).toBe(400);
});

type Availability = {
	from: number;
	to: number;
};

async function updateAvailability(
	from: number[],
	to: number[],
	add: boolean[],
	vehicleId: number,
	expected: Availability[],
	page: Page
) {
	const payload = {
		vehicleId,
		from,
		to,
		add,
		offset: offset,
		date: dayString
	};
	const response = await page.context().request.post(`api/driver/availability`, { data: payload });
	expect(response.status()).toBe(200);

	const responseBody = await response.json();
	expect(responseBody).toHaveProperty('tours');
	expect(responseBody).toHaveProperty('vehicles');
	expect(responseBody).toHaveProperty('from');
	expect(responseBody).toHaveProperty('to');
	expect(responseBody).toHaveProperty('add');
	expect(responseBody).not.toHaveProperty('companyDataComplete');
	expect(responseBody).not.toHaveProperty('companyCoordinates');
	expect(responseBody).not.toHaveProperty('utcDate');

	const vehicles = responseBody['vehicles'];
	expect(vehicles).toHaveLength(2);

	expect(responseBody['from']).toEqual(from);
	expect(responseBody['to']).toEqual(to);
	expect(responseBody['add']).toEqual(add);

	const availability = vehicles[0].availability;
	expect(availability).toHaveLength(expected.length);

	let i = 0;
	while (i < availability.length) {
		expect(availability[i].startTime).toEqual(expected[i].from);
		expect(availability[i].endTime).toEqual(expected[i].to);
		i++;
	}

	return availability;
}

test('Update availability', async ({ page }) => {
	await login(page, TAXI_OWNER);

	const licensePlate = 'GR-TU-11';
	const queryRes = await execSQL(
		sql<{ id: number }>`SELECT id FROM vehicle WHERE license_plate = ${licensePlate}`
	);
	const vehicleId = queryRes.rows[0].id;
	const in6Days8am = in6Days.getTime() + HOUR * 7;

	// FETCH
	const availability = await updateAvailability(
		[],
		[],
		[],
		vehicleId,
		[{ from: in6Days8am, to: in6Days8am + HOUR * 3 }],
		page
	);
	const av1 = availability[0];
	expect(av1.startTime).not.toBeFalsy();
	expect(av1.endTime).not.toBeFalsy();

	// UPDATE 1, add availabilty
	const fromTime = in6Days8am + HOUR * 4;
	const toTime = fromTime + MINUTE * 90;

	const expected1: Availability = { from: av1.startTime, to: av1.endTime };
	const expected2: Availability = { from: fromTime, to: toTime };
	await updateAvailability([fromTime], [toTime], [true], vehicleId, [expected1, expected2], page);

	// UPDATE 2, remove availabilty
	const fromTime2 = fromTime + MINUTE * 30;
	const toTime2 = fromTime + HOUR;

	const expected3: Availability = { from: fromTime, to: fromTime2 };
	const expected4: Availability = { from: toTime2, to: toTime };
	await updateAvailability(
		[fromTime2],
		[toTime2],
		[false],
		vehicleId,
		[expected1, expected3, expected4],
		page
	);

	await logout(page);
});

// Writes an uncompressed video showing the QR code, to be used as the browser's fake camera.
function writeQrCodeVideo(content: string, path: string) {
	const [width, height, scale] = [640, 480, 10];
	const { data, size } = QRCode.create(content).modules;
	const left = Math.floor((width - size * scale) / 2);
	const top = Math.floor((height - size * scale) / 2);
	const luma = Buffer.alloc(width * height, 235);
	for (let y = 0; y < size * scale; ++y) {
		for (let x = 0; x < size * scale; ++x) {
			if (data[Math.floor(y / scale) * size + Math.floor(x / scale)]) {
				luma[(top + y) * width + left + x] = 16;
			}
		}
	}
	const frame = Buffer.concat([
		Buffer.from('FRAME\n'),
		luma,
		Buffer.alloc((width * height) / 2, 128)
	]);
	const header = Buffer.from(`YUV4MPEG2 W${width} H${height} F10:1 Ip A1:1 C420jpeg\n`);
	writeFileSync(path, Buffer.concat([header, frame, frame]));
}

async function openSecondTour(page: Page) {
	await page.goto(`/taxi/availability?offset=${offset}&date=${dayString}`);
	await page.waitForTimeout(1000);
	await page.getByTestId(`GR-TU-11-${dayString}T09:00:00.000Z`).locator('div').click();
	await expect(page.getByRole('heading', { name: 'Übersicht' })).toBeVisible();
}

test('Scan ticket in tour dialog on mobile', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await login(page, TAXI_OWNER);
	await openSecondTour(page);

	const dialog = page.getByRole('dialog');
	expect(await dialog.evaluate((e) => e.scrollWidth <= window.innerWidth)).toBe(true);
	await expect(page.getByText('Ticket verifiziert')).toBeHidden();

	await page.getByRole('button', { name: 'Ticket scannen' }).click();
	await expect(page.getByText('Ticket gültig, Fahrpreis: 3,00')).toBeVisible();

	await openSecondTour(page);
	await expect(page.getByText('Ticket verifiziert')).toBeVisible();
});

test('Enter ticket PIN and fare in tour dialog', async ({ page }) => {
	await login(page, TAXI_OWNER);
	await openSecondTour(page);
	const pin = page.getByPlaceholder('Ticket-PIN');
	const fare = page.getByLabel('Taxameter');

	await pin.fill('abc');
	expect(await pin.evaluate((e: HTMLInputElement) => e.checkValidity())).toBe(false);

	await pin.fill('99999');
	await pin.press('Enter');
	await expect(page.getByText('Ticket ungültig')).toBeVisible();

	await pin.fill(seededTicketCode);
	await pin.press('Enter');
	await expect(page.getByText('Ticket gültig, Fahrpreis: 3,00')).toBeVisible();

	for (const invalid of ['abc', '0,00', '12,345', '1234']) {
		await fare.fill(invalid);
		expect(await fare.evaluate((e: HTMLInputElement) => e.checkValidity())).toBe(false);
	}

	await fare.fill('12,05');
	await fare.press('Enter');
	await expect(page.getByText('Taxameterstand gespeichert')).toBeVisible();

	await openSecondTour(page);
	await expect(fare).toHaveValue('12,05');
});
