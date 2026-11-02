<script lang="ts">
	import { onMount } from 'svelte';
	import QrScanner from 'qr-scanner';

	import {
		Dialog,
		DialogContent,
		DialogDescription,
		DialogHeader,
		DialogTitle
	} from '$lib/shadcn/dialog';

	import { Button } from '$lib/shadcn/button';

	type Props = {
		open: boolean;
		onScan?: (value: string) => void;
		onClose?: () => void;
	};

	let { open = $bindable(false), onScan, onClose }: Props = $props();

	let video: HTMLVideoElement;
	let scanner: QrScanner | null = null;

	let error = '';
	let isStarting = false;
	let isScanning = false;

	/**
	 * Start the camera and QR scanner.
	 */
	async function startScanner() {
		if (!video || scanner || isStarting) return;

		error = '';
		isStarting = true;

		try {
			scanner = new QrScanner(
				video,
				(result: { data: string }) => {
					handleResult(result.data);
				},
				{
					preferredCamera: 'environment',
					returnDetailedScanResult: true,
					highlightScanRegion: true,
					highlightCodeOutline: true
				}
			);

			await scanner.start();

			isScanning = true;
			console.log('scanning');
		} catch (err) {
			console.error('Failed to start QR scanner:', err);

			error = getCameraErrorMessage(err);
			scanner?.destroy();
			scanner = null;
			isScanning = false;
		} finally {
			isStarting = false;
		}
	}

	/**
	 * Stop and destroy the scanner.
	 */
	function stopScanner() {
		if (scanner) {
			scanner.stop();
			scanner.destroy();
			scanner = null;
		}

		isScanning = false;
	}

	/**
	 * Handle the decoded QR value.
	 */
	function handleResult(value: string) {
		console.log(value);

		// Stop scanning once we have a valid result.
		stopScanner();

		onScan?.(value);
		onClose?.();
	}

	function handleClose() {
		stopScanner();
		error = '';
		onClose?.();
	}

	function getCameraErrorMessage(err: unknown): string {
		if (err instanceof Error) {
			switch (err.name) {
				case 'NotAllowedError':
					return 'Camera permission was denied. Please allow camera access and try again.';

				case 'NotFoundError':
					return 'No camera was found on this device.';

				case 'NotReadableError':
					return 'The camera is already being used by another application.';

				case 'OverconstrainedError':
					return 'The requested camera could not be used.';

				default:
					return err.message || 'Unable to access the camera.';
			}
		}

		return 'Unable to access the camera.';
	}

	// Start/stop the scanner whenever the dialog opens/closes.
	$effect(() => {
		if (open) {
			// Wait until the dialog/video element exists in the DOM.
			setTimeout(() => {
				startScanner();
			}, 0);
		} else {
			stopScanner();
			error = '';
		}
	});

	onMount(() => {
		return () => {
			stopScanner();
		};
	});
</script>

<Dialog
	{open}
	onOpenChange={(value) => {
		if (!value) {
			handleClose();
		}
	}}
>
	<DialogContent class="sm:max-w-md">
		<DialogHeader>
			<DialogTitle>Scan QR Code</DialogTitle>

			<DialogDescription>Point your camera at a QR code containing a number.</DialogDescription>
		</DialogHeader>

		<div class="space-y-4">
			<div class="relative aspect-square w-full overflow-hidden rounded-lg bg-black">
				<video bind:this={video} class="h-full w-full object-cover" autoplay playsinline muted
				></video>

				{#if isStarting}
					<div class="absolute inset-0 flex items-center justify-center bg-black/60">
						<div class="text-center text-white">
							<div
								class="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-white border-t-transparent"
							></div>

							<p>Starting camera…</p>
						</div>
					</div>
				{/if}

				{#if !isStarting && !isScanning && !error}
					<div class="absolute inset-0 flex items-center justify-center">
						<p class="text-sm text-white">Starting scanner…</p>
					</div>
				{/if}
			</div>

			{#if error}
				<div
					class="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive"
				>
					{error}
				</div>
			{/if}

			<div class="flex justify-end gap-2">
				<Button variant="outline" onclick={handleClose}>Cancel</Button>
			</div>
		</div>
	</DialogContent>
</Dialog>
