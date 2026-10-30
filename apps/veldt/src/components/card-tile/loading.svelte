<script lang="ts">
	const { width }: { width: string | number } = $props();
</script>

<div class="flex h-7 grow bg-foreground p-0.5" style={`width:${width}px`}>
	<div class="flex grow justify-between bg-background px-1 text-sm">
		<span class="truncate">loading...</span>
	</div>
</div>
