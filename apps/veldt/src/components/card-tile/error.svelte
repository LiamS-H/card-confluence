<script lang="ts">
	const { message, width }: { message: string; width: string | number } = $props();
</script>

<div class="flex h-7 grow bg-foreground p-0.5 pl-0" style={`width:${width}px`}>
	<div class="flex grow justify-between bg-destructive px-1 text-sm">
		<span class="truncate text-foreground">{message}</span>
	</div>
</div>
