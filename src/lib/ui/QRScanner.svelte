<script lang="ts">
	import QrScanner from 'qr-scanner';
	import * as Dialog from '$lib/shadcn/dialog';

	let { open = $bindable(false), onScan }: { open: boolean; onScan: (value: string) => void } =
		$props();

	let video = $state<HTMLVideoElement>();
	let error = $state(false);

	$effect(() => {
		if (!open || !video) return;

		error = false;
		const scanner = new QrScanner(
			video,
			(result) => {
				scanner.stop();
				open = false;
				onScan(result.data);
			},
			{ highlightScanRegion: true }
		);
		scanner.start().catch(() => (error = true));
		return () => scanner.destroy();
	});
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="w-full sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>Ticket scannen</Dialog.Title>
		</Dialog.Header>
		{#if error}
			Kamera nicht verfügbar. Bitte den Kamerazugriff erlauben oder die PIN eingeben.
		{/if}
		<div class="relative">
			<video bind:this={video} class="aspect-square w-full object-cover" playsinline muted></video>
		</div>
	</Dialog.Content>
</Dialog.Root>
