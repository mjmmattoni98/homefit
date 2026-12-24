import { readFileSync } from 'node:fs';
import { paraglideVitePlugin } from '@inlang/paraglide-js';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import adapter from '@sveltejs/adapter-bun';
import { sveltekit } from '@sveltejs/kit/vite';

const originBanner = readFileSync(new URL('./origin-banner.js', import.meta.url), 'utf8');
const compileTarget = process.env.HOMEFIT_COMPILE_TARGET?.trim();

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true,
				experimental: { async: true }
			},
			experimental: { remoteFunctions: true },
			adapter: adapter({
				buildOptions: {
					compile: {
						...(compileTarget ? { target: compileTarget as Bun.Build.CompileTarget } : {}),
						// Grows the heap more slowly and collects garbage more often: the app is small and runs on a Pi.
						execArgv: ['--smol']
					},
					minify: true,
					sourcemap: 'none',
					banner: originBanner
				}
			}),
			csp: {
				mode: 'nonce',
				directives: {
					'default-src': ['self'],
					'script-src': ['self'],
					// Charts, positioning controls and theme changes use dynamic inline styles.
					'style-src': ['self', 'unsafe-inline'],
					'img-src': ['self'],
					'font-src': ['self'],
					'connect-src': ['self'],
					'object-src': ['none'],
					'base-uri': ['self'],
					'form-action': ['self'],
					'frame-ancestors': ['none']
				}
			}
		}),

		paraglideVitePlugin({
			project: './project.inlang',
			outdir: './src/lib/paraglide',
			emitTsDeclarations: true
		})
	],
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				optimizeDeps: {
					include: [
						'@lucide/svelte/icons/alert-circle',
						'@lucide/svelte/icons/chevrons-up-down',
						'@lucide/svelte/icons/search',
						'@lucide/svelte/icons/x',
						'@lucide/svelte/icons/arrow-right',
						'@lucide/svelte/icons/heart-pulse',
						'@lucide/svelte/icons/info',
						'@lucide/svelte/icons/check',
						'@lucide/svelte/icons/undo-2',
						'@lucide/svelte/icons/languages',
						'@lucide/svelte/icons/log-out',
						'@lucide/svelte/icons/moon',
						'@lucide/svelte/icons/sun',
						'@lucide/svelte/icons/user'
					]
				},
				test: {
					name: 'client',
					browser: {
						enabled: true,
						provider: playwright(),
						instances: [{ browser: 'chromium', headless: true }]
					},
					include: ['src/**/*.svelte.{test,spec}.{js,ts}'],
					exclude: ['src/lib/server/**']
				}
			},

			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					globalSetup: './src/lib/server/testing/database-snapshot.ts',
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
