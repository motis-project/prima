<script lang="ts">
	import QrCodeIcon from 'lucide-svelte/icons/qr-code';
	import { invalidateAll } from '$app/navigation';
	import { Button } from '$lib/shadcn/button';
	import { Input } from '$lib/shadcn/input';
	import QRScanner from '$lib/ui/QRScanner.svelte';
	import type { TourWithRequests } from '$lib/util/getToursTypes';
	import { getEuroString } from '$lib/util/odmPrice';

	let { tour = $bindable() }: { tour: TourWithRequests } = $props();

	let scannerOpen = $state(false);
	let pin = $state('');
	let fare = $state(tour.fare ? (tour.fare / 100).toFixed(2).replace('.', ',') : '');
	let message = $state<{ text: string; success: boolean }>();

	const put = (endpoint: string, params: Record<string, string>) =>
		fetch(`/api/driver/${endpoint}?${new URLSearchParams(params)}`, { method: 'PUT' });

	const checkTicket = async (ticketCode: string) => {
		// The code itself doesn't tell which of the tour's requests it belongs to.
		for (const request of tour.requests.filter((r) => !r.cancelled)) {
			const response = await put('ticket', { requestId: `${request.requestId}`, ticketCode });
			if (response.ok) {
				request.ticketChecked = true;
				request.events.forEach((e) => (e.ticketChecked = true));
				pin = '';
				return {
					text: `Ticket gültig, Fahrpreis: ${getEuroString(request.ticketPrice)}`,
					success: true
				};
			}
			if (response.status !== 404) throw response;
		}
		return { text: 'Ticket ungültig, Beförderung zum normalen Taxi-Tarif', success: false };
	};

	const saveFare = async () => {
		const savedTour = tour; // the user may switch tours while saving
		const cents = Math.round(parseFloat(fare.replace(',', '.')) * 100);
		const response = await put('fare', { tourId: `${savedTour.tourId}`, fare: `${cents}` });
		if (!response.ok) throw response;
		savedTour.fare = cents;
		return { text: 'Taxameterstand gespeichert', success: true };
	};

	const submit = async (action: () => Promise<typeof message>) => {
		message = undefined;
		try {
			message = await action();
			invalidateAll();
		} catch {
			message = { text: 'Speichern nicht möglich. Bitte erneut versuchen.', success: false };
		}
	};
</script>

<div class="mt-4 flex flex-col gap-2">
	<Button onclick={() => (scannerOpen = true)}><QrCodeIcon /> Ticket scannen</Button>
	<form
		class="flex gap-2"
		onsubmit={(e) => {
			e.preventDefault();
			submit(() => checkTicket(pin));
		}}
	>
		<Input
			placeholder="Ticket-PIN"
			title="Nur Ziffern"
			inputmode="numeric"
			required
			pattern="[0-9]+"
			bind:value={pin}
		/>
		<Button type="submit" variant="outline">Prüfen</Button>
	</form>
	<form
		class="flex items-center gap-2"
		onsubmit={(e) => {
			e.preventDefault();
			submit(saveFare);
		}}
	>
		<label for="taxameter">Taxameter:</label>
		<Input
			id="taxameter"
			placeholder="0,00"
			title="Betrag in Euro, z.B. 12,50"
			inputmode="decimal"
			required
			pattern={'(?![0.,]+$)[0-9]{1,3}([.,][0-9]{1,2})?'}
			bind:value={fare}
		/>
		<Button type="submit" variant="outline">Speichern</Button>
	</form>
	{#if message}
		<div class={message.success ? 'text-green-500' : 'text-red-500'}>{message.text}</div>
	{/if}
</div>

<QRScanner bind:open={scannerOpen} onScan={(code) => submit(() => checkTicket(code))} />
