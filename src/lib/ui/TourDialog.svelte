<script lang="ts">
	import ArrowLeft from 'lucide-svelte/icons/arrow-left';
	import ArrowRight from 'lucide-svelte/icons/arrow-right';
	import LuggageIcon from 'lucide-svelte/icons/luggage';
	import WheelchairIcon from 'lucide-svelte/icons/accessibility';
	import PersonIcon from 'lucide-svelte/icons/user';
	import QrCodeIcon from 'lucide-svelte/icons/qr-code';
	import QRScanner from '$lib/ui/QRScanner.svelte';

	import { t } from '$lib/i18n/translation';

	import { Button } from '$lib/shadcn/button';
	import * as Dialog from '$lib/shadcn/dialog';
	import * as Table from '$lib/shadcn/table';
	import * as Card from '$lib/shadcn/card';

	import maplibregl from 'maplibre-gl';
	import { getStyle } from '$lib/map/style';
	import Map from '$lib/map/Map.svelte';
	import GeoJSON from '$lib/map/GeoJSON.svelte';
	import Layer from '$lib/map/Layer.svelte';

	import type { TourWithRequests } from '$lib/util/getToursTypes';
	import type { Itinerary } from '$lib/openapi';
	import { LOCALE, MIN_PREP } from '$lib/constants';
	import { carRouting } from '$lib/util/carRouting';
	import { polylineToGeoJSON } from '$lib/util/polylineToGeoJSON';
	import { getTourInfoShort } from '$lib/util/getTourInfoShort';
	import { getScheduledEventTime } from '$lib/util/getScheduledEventTime';
	import { env } from '$env/dynamic/public';
	import CancelMessageDialog from './CancelMessageDialog.svelte';
	import TableHead from '$lib/shadcn/table/table-head.svelte';
	import { BabyIcon } from 'lucide-svelte';
	import { posToLocation } from '$lib/map/Location';
	import Marker from '$lib/map/Marker.svelte';

	import { browser } from '$app/environment';

	let isMobile = $state(false);

	$effect(() => {
		if (!browser) return;

		const mediaQuery = window.matchMedia('(max-width: 767px)');

		const update = () => {
			isMobile = mediaQuery.matches;
		};

		update();
		mediaQuery.addEventListener('change', update);

		return () => mediaQuery.removeEventListener('change', update);
	});

	let {
		tours = $bindable(),
		isAdmin
	}: {
		tours: TourWithRequests[] | undefined;
		isAdmin: boolean;
	} = $props();
	const displayFare = (fare: number | null) => {
		if (!fare) {
			return '-';
		}
		let res: string = Math.floor(fare / 100) + ',' + (fare % 100);
		return res;
	};

	let tourIndex = $state(0);
	$effect(() => {
		if (tours && tourIndex >= tours.length) {
			tourIndex = 0;
		}
	});
	let tour = $derived(tours && tours[tourIndex]);
	let events = $derived(
		tour?.requests
			.flatMap((r) =>
				r.events.map((e) => {
					return {
						...e,
						kidsZeroToTwo: r.kidsZeroToTwo,
						kidsThreeToFour: r.kidsThreeToFour,
						kidsFiveToSix: r.kidsFiveToSix
					};
				})
			)
			.sort((e1, e2) => getScheduledEventTime(e1) - getScheduledEventTime(e2))
	);
	let company = $derived(tour && { lat: tour.companyLat!, lng: tour.companyLng! });
	let uncancelledEvents = $derived(events?.filter((e) => !e.cancelled));
	let cancelledByCompanyEvents = $derived(
		events?.filter((e) => e.cancelled && !e.cancelledByCustomer)
	);
	let relevantEvents = $derived(
		tour == null ? undefined : tour.cancelled ? cancelledByCompanyEvents : uncancelledEvents
	);

	const getRoutes = (): Promise<Itinerary | undefined>[] => {
		let routes: Array<Promise<Itinerary | undefined>> = [];
		if (tour == null || company == null || events!.length == 0) {
			return routes;
		}
		for (let e = 0; e < relevantEvents!.length - 1; e++) {
			const e1 = relevantEvents![e];
			const e2 = relevantEvents![e + 1];
			routes.push(carRouting(e1, e2));
		}
		return routes;
	};

	const routes = $derived(tour && getRoutes());
	const fromCompany = $derived(
		tour && company && relevantEvents?.length !== 0
			? carRouting(company, relevantEvents![0])
			: undefined
	);
	const toCompany = $derived(
		tour && company && relevantEvents?.length !== 0
			? carRouting(relevantEvents![relevantEvents!.length - 1], company)
			: undefined
	);

	$effect(() => {
		if (map && tour) {
			const box = new maplibregl.LngLatBounds(company, company);
			events!.forEach((e) => box.extend(e));
			const padding = {
				top: 64,
				right: 64,
				bottom: 64,
				left: 64
			};
			map.flyTo({ ...map.cameraForBounds(box), padding, zoom: 10 });
		}
	});

	let map = $state<undefined | maplibregl.Map>();
	let init = false;
	$effect(() => {
		if (map && !init) {
			map.addControl(new maplibregl.FullscreenControl());
			map.addControl(new maplibregl.NavigationControl(), 'bottom-left');
			init = true;
		}
	});

	const threshold = new Date();
	threshold.setMinutes(threshold.getMinutes() + MIN_PREP);

	let scannerOpen = $state(false);
	let scannedHash: string | null = null;

	function handleScan(value: string) {
		scannedHash = value;

		console.log('Scanned hash:', value);

		// You can now send it to your SvelteKit server.
	}
</script>

<Dialog.Root
	open={tour !== undefined}
	onOpenChange={(x) => {
		if (!x) {
			tours = undefined;
		}
	}}
>
	<Dialog.Content class="container max-h-screen">
		<Dialog.Header>
			<div class="flex items-center justify-between pr-4">
				<Dialog.Title>Tour Details Mobile</Dialog.Title>
				<div>
					{#if tours && tours.length > 1}
						{#each tours as tour, i}
							{#if tour != undefined}
								{@const tourInfo = getTourInfoShort(tour)}
								<Button
									onclick={() => {
										tourIndex = i;
									}}
									variant={tourIndex === i ? 'default' : 'outline'}
									class="mx-2"
								>
									{tourInfo.from} - {tourInfo.to}
								</Button>
							{/if}
						{/each}
					{/if}
				</div>
			</div>
		</Dialog.Header>
		<Dialog.Description>
			{#if isMobile}
				<div class="grid-rows-auto">
					{@render overview()}
					{@render details()}
					{#if tour?.cancelled}
						<div class="col-span-2">{@render message()}</div>
					{/if}
				</div>
			{:else}
				<div class="grid-rows-auto grid grid-cols-2 gap-4">
					{@render overview()}
					{@render mapView()}
					<div class="col-span-2">{@render details()}</div>
					{#if tour?.cancelled}
						<div class="col-span-2">{@render message()}</div>
					{/if}
				</div>
			{/if}
		</Dialog.Description>
	</Dialog.Content>
</Dialog.Root>

{#snippet overview()}
	<Card.Root>
		<Card.Header>
			<div class="flex w-full items-center justify-between">
				<Card.Title>Übersicht</Card.Title>
				{#if tour && !tour.cancelled && !isAdmin && tour.endTime > Date.now() && !tour.requests.some((r) => r.ticketChecked) && tour.fare === null}
					<CancelMessageDialog bind:tour={tours![tourIndex]} />
				{/if}
			</div>
		</Card.Header>
		<Card.Content>
			<div class="grid grid-flow-row grid-cols-2 flex-col gap-2">
				{#if tour}
					<div class="rounded bg-primary-foreground p-2">Startzeit</div>
					<div class="rounded bg-primary-foreground p-2 text-right">
						{new Date(tour!.startTime).toLocaleString(LOCALE).slice(0, -3)}
					</div>

					<div class="rounded bg-primary-foreground p-2">Endzeit</div>
					<div class="rounded bg-primary-foreground p-2 text-right">
						{new Date(tour!.endTime).toLocaleString(LOCALE).slice(0, -3)}
					</div>

					<div class="rounded bg-primary-foreground p-2">Kennzeichen</div>
					<div class="rounded bg-primary-foreground p-2 text-right">{tour!.licensePlate}</div>

					<div class="rounded bg-primary-foreground p-2">Preis</div>
					<div class="rounded bg-primary-foreground p-2 text-right">
						{displayFare(tour!.fare)} €
					</div>
				{/if}
			</div>
		</Card.Content>
	</Card.Root>
{/snippet}

{#snippet drawRoutes(
	routes: Array<Promise<Itinerary | undefined>>,
	name: string,
	color: string,
	outlineColor: string
)}
	{#each routes as segment, i}
		{#await segment then r}
			{#if r != undefined}
				{#each r.legs as leg}
					<GeoJSON id={name + '-r_ ' + i} data={polylineToGeoJSON(leg.legGeometry.points)}>
						<Layer
							id={name + '-path-outline_' + i}
							type="line"
							layout={{
								'line-join': 'round',
								'line-cap': 'round'
							}}
							filter={true}
							paint={{
								'line-color': outlineColor,
								'line-width': 7.5,
								'line-opacity': 0.5
							}}
						/>
						<Layer
							id={name + '-path_' + i}
							type="line"
							layout={{
								'line-join': 'round',
								'line-cap': 'round'
							}}
							filter={true}
							paint={{
								'line-color': color,
								'line-width': 5,
								'line-opacity': 0.5
							}}
						/>
					</GeoJSON>
					<Marker color="black" draggable={false} level={0} location={posToLocation(leg.from, 0)} />
				{/each}
			{/if}
		{/await}
	{/each}
{/snippet}

{#snippet mapView()}
	{#if company && routes && fromCompany && toCompany}
		<Map
			bind:map
			center={company}
			transformRequest={(url) => {
				if (url.startsWith('/')) {
					return { url: `${env.PUBLIC_MOTIS_URL}/tiles${url}` };
				}
			}}
			style={getStyle('light', 0)}
			zoom={10}
			class="h-full w-full rounded-lg border shadow"
			attribution={"&copy; <a href='http://www.openstreetmap.org/copyright' target='_blank'>OpenStreetMap</a>"}
		>
			{#if fromCompany && toCompany}
				{@render drawRoutes([fromCompany], 'outward', '#00ff00', '#000000')}
				{@render drawRoutes([toCompany], 'return', '#ff0000', '#000000')}
				{@render drawRoutes(routes, 'events', '#0000ff', '#000000')}
			{/if}
		</Map>
	{/if}
{/snippet}

{#snippet details()}
	<Card.Root class="max-h-80 overflow-y-auto">
		<Card.Header>
			<Card.Title>Tour Details</Card.Title>
			<Card.Description>Wegpunkte, Abfahrtszeiten und Kundeninformationen</Card.Description>
		</Card.Header>
		<Card.Content>
			{#if isMobile}
				{@render eventInfo()}
			{:else}
				<Table.Root>
					<Table.Header>
						<Table.Row>
							<Table.Head>Abfahrt</Table.Head>
							<Table.Head>Adresse</Table.Head>
							<Table.Head>Kunde</Table.Head>
							<Table.Head>Tel. Kunde</Table.Head>
							<Table.Head>Ein-/Ausstieg</Table.Head>
							{#if events?.some((e) => e.kidsZeroToTwo !== 0)}
								<TableHead>0-2 Jahre</TableHead>
							{/if}
							{#if events?.some((e) => e.kidsThreeToFour !== 0)}
								<TableHead>3-4 Jahre</TableHead>
							{/if}
							{#if events?.some((e) => e.kidsFiveToSix !== 0)}
								<TableHead>5-6 Jahre</TableHead>
							{/if}
							<Table.Head>Status</Table.Head>
						</Table.Row>
					</Table.Header>

					<Table.Body>
						{#if events}
							{#each events as event}
								<Table.Row>
									<Table.Cell>
										{new Date(getScheduledEventTime(event))
											.toLocaleString(LOCALE)
											.slice(0, -3)
											.replace(',', ' ')}
									</Table.Cell>
									<Table.Cell>{event.address}</Table.Cell>
									<Table.Cell>
										{event.customerName}
									</Table.Cell>
									<Table.Cell>
										{event.customerPhone}
									</Table.Cell>
									<Table.Cell
										class="flex items-center gap-2 {event.isPickup
											? 'text-green-500'
											: 'text-red-500'}"
									>
										{#if event.isPickup}
											<ArrowRight class="size-4" />
										{:else}
											<ArrowLeft class="size-4" />
										{/if}
										{#if event.wheelchairs}
											<span title={t.booking.foldableWheelchair}
												><WheelchairIcon class="size-4" /></span
											>
										{/if}
										<span class="flex items-center" title={t.booking.bookingFor(event.passengers)}>
											<PersonIcon class="size-4" />
											{event.passengers}
										</span>
										{#if event.luggage === 1}
											<span class="flex items-center" title={t.booking.handLuggage}>
												<LuggageIcon class="size-4" />
											</span>
										{:else if event.luggage === 3}
											<span class="flex items-center" title={t.booking.heavyLuggage}>
												<LuggageIcon class="size-4" />
												<LuggageIcon class="size-4" />
											</span>
										{/if}
									</Table.Cell>
									{#if events?.some((e) => e.kidsZeroToTwo !== 0)}
										{@render kids(event.isPickup, event.kidsZeroToTwo)}
									{/if}
									{#if events?.some((e) => e.kidsThreeToFour !== 0)}
										{@render kids(event.isPickup, event.kidsThreeToFour)}
									{/if}
									{#if events?.some((e) => e.kidsFiveToSix !== 0)}
										{@render kids(event.isPickup, event.kidsFiveToSix)}
									{/if}
									<Table.Cell>
										{#if event.isPickup && event.ticketChecked}
											<span class="text-green-500">Ticket verifiziert</span>
										{:else if event.isPickup && !event.cancelled && event.scheduledTimeEnd + event.nextLegDuration < Date.now()}
											<span class="text-red-500">Ticket nicht verifiziert</span>
										{:else if event.cancelled}
											<span class="text-orange-400"
												>{event.cancelledByCustomer
													? 'vom Kunden Storniert'
													: 'vom Unternehmen Storniert'}</span
											>
										{/if}
									</Table.Cell>
								</Table.Row>
							{/each}
						{/if}
					</Table.Body>
				</Table.Root>
			{/if}
		</Card.Content>
	</Card.Root>
{/snippet}

{#snippet eventInfo()}
	<Card.Root class="max-h-80 overflow-y-auto">
		<Card.Content>
			<div class="grid grid-flow-row grid-cols-2 flex-col gap-2">
				<div class="space-y-4">
					<Button onclick={() => (scannerOpen = true)}>Scan QR Code</Button>
					{#if scannedHash !== null}
						<p class="text-sm">Scanned hash: {scannedHash}</p>
					{/if}
					<QRScanner
						bind:open={scannerOpen}
						onScan={handleScan}
						onClose={() => (scannerOpen = false)}
					/>
				</div>
			</div>
		</Card.Content>
	</Card.Root>
{/snippet}

{#snippet message()}
	<Card.Root class="max-h-80 overflow-y-auto">
		<Card.Header>
			<Card.Title>Stornierungsnachricht</Card.Title>
		</Card.Header>
		<Card.Content>
			<div class="bg-primary-foreground">
				{#if tour!.message != null}
					{tour!.message}
				{:else}
					Die Tour wurde vom Kunden storniert.
				{/if}
			</div>
		</Card.Content>
	</Card.Root>
{/snippet}

{#snippet kids(isPickup: boolean, kids: number)}
	<Table.Cell class={isPickup ? 'text-green-500' : 'text-red-500'}>
		{#if kids !== 0}
			<span class="flex items-center">
				<span class="flex items-center gap-1">
					{#if isPickup}
						<ArrowRight class="size-4" />
					{:else}
						<ArrowLeft class="size-4" />
					{/if}
					<BabyIcon class="size-4" />
				</span>
				{kids}
			</span>
		{/if}
	</Table.Cell>
{/snippet}
