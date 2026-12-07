<script lang="ts">
	import Combobox from '$components/ui/combobox';
	import { suggest_formats } from '$lib/formats';

	let {
		value = $bindable(''),
		// eslint-disable-next-line no-useless-assignment -- bindable read outside component
		highlighted = $bindable(null),
		placeholder = ''
	}: {
		value?: string;
		placeholder?: string;
		highlighted?: string | null;
	} = $props();

	let input_value = $state('');

	const suggestion = $derived(suggest_formats(input_value));

	const items = $derived(
		suggestion.suggestions.map(({ def, match }) => ({
			value: def.id,
			match,
			label: def.name
		}))
	);
</script>

<Combobox
	bind:inputValue={input_value}
	bind:value
	{placeholder}
	{items}
	onHighlight={(h) => (highlighted = h.value)}
/>
