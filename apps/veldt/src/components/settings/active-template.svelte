<script lang="ts">
	import TagDoc from '$components/editor/document/tag-doc.svelte';
	import { TagDocState } from '$lib/editor';
	import type { TemplateStruct } from '@veldt/yjs-schema';

	const { template }: { template: TemplateStruct } = $props();

	const doc_state = $derived.by(() => {
		return new TagDocState(template.get('template'), () => {});
	});
</script>

<TagDoc {doc_state} />
