import adapter from '@sveltejs/adapter-cloudflare';

/** @type {import('@sveltejs/kit').Config} */
const config = {
	compilerOptions: {
		// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
		runes: ({ filename }) => (filename.split(/[/\\]/).includes('node_modules') ? undefined : true),
		warningFilter: (warning) => {
			// Only silences the 'unused-local' warning if the variable name starts with '_'
			if (warning.code === 'unused-local' && warning.message.includes("'_")) {
				return false;
			}
			return true;
		}
	},
	kit: { adapter: adapter(), alias: { $components: 'src/components' } }
};

export default config;
