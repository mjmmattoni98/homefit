import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Keeps the repo on one pinned Bun, `bun fmt` as the only formatter and ESLint as the only
// full linter. CLAUDE.md explains why.
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
	cwd: root,
	encoding: 'utf8'
})
	.split('\n')
	.filter((path) => path !== '' && existsSync(join(root, path)));

const manifest = JSON.parse(read('package.json')) as {
	engines: { bun: string };
	scripts: Record<string, string>;
	prettier?: unknown;
	[group: string]: unknown;
};
const version = read('.bun-version').trim();
const workflows = files.filter((path) => /^\.github\/.*\.ya?ml$/.test(path));

/** Every place a command can be run from, one line each, without comment lines. */
const commands = [
	...Object.entries(manifest.scripts).map(([name, line]) => ({ from: `script "${name}"`, line })),
	...files
		.filter(
			(path) =>
				workflows.includes(path) ||
				/(^|\/)(Dockerfile[^/]*|compose[^/]*\.ya?ml)$/.test(path) ||
				/^(scripts|\.husky|\.githooks)\//.test(path)
		)
		.flatMap((path) =>
			read(path)
				.split('\n')
				.filter((line) => !/^\s*(#|\/\/)/.test(line))
				.map((line) => ({ from: path, line }))
		)
];
const offenders = (bad: (line: string) => boolean) =>
	commands.filter(({ line }) => bad(line)).map(({ from, line }) => `${from}: ${line.trim()}`);

/** The arguments of each `bun fmt` or `bun lint` in a line, up to the next shell operator. */
const builtin = (name: 'fmt' | 'lint', line: string) =>
	[...line.matchAll(new RegExp(`\\bbun ${name}\\b([^&|;]*)`, 'g'))].map((match) => match[1]);

describe('Bun version', () => {
	it('is pinned to an exact release that package.json accepts', () => {
		expect(version).toMatch(/^\d+\.\d+\.\d+$/);
		expect(Bun.semver.satisfies(version, manifest.engines.bun)).toBe(true);
		expect(Bun.semver.satisfies('1.4.99', manifest.engines.bun)).toBe(false);
	});

	it('is the same in every container image', () => {
		const images = files
			.filter((path) => /(^|\/)(Dockerfile[^/]*|compose[^/]*\.ya?ml)$/.test(path))
			.flatMap((path) => [...read(path).matchAll(/oven\/bun(\S*)/g)].map((match) => match[1]));

		expect(images.length).toBeGreaterThan(0);
		for (const tag of images) expect(tag).toMatch(new RegExp(`^:${version}(-|$)`));
	});

	it('is read from .bun-version by every setup-bun step', () => {
		type Step = { uses?: string; with?: Record<string, unknown> };
		const steps = workflows
			.map((path) => Bun.YAML.parse(read(path)) as { jobs?: Record<string, { steps?: Step[] }> })
			.flatMap((workflow) => Object.values(workflow.jobs ?? {}))
			.flatMap((job) => job.steps ?? [])
			.filter((step) => step.uses?.startsWith('oven-sh/setup-bun@'));

		expect(steps.length).toBeGreaterThan(0);
		for (const step of steps) expect(step.with).toEqual({ 'bun-version-file': '.bun-version' });
	});
});

describe('formatter and linter', () => {
	it('does not bring Prettier back as a package, a config or a command', () => {
		const packages = ['dependencies', 'devDependencies', 'optionalDependencies']
			.flatMap((group) => Object.keys((manifest[group] as object | undefined) ?? {}))
			.filter((name) => /(^|[/-])prettier($|[/-])/.test(name));
		const configs = files.filter((path) =>
			/(^|\/)(\.prettierrc[^/]*|\.prettierignore|prettier\.config\.[^/]+)$/.test(path)
		);

		expect(packages).toEqual([]);
		expect(configs).toEqual([]);
		expect(manifest.prettier).toBeUndefined();
		expect(offenders((line) => /\bprettier\b/.test(line))).toEqual([]);
	});

	it('checks formatting and runs ESLint in the lint script', () => {
		expect(manifest.scripts.lint).toBe('bun fmt --no-script --check && eslint .');
	});

	it('runs the built-in commands, with a thread cap on bun lint', () => {
		expect(
			offenders((line) =>
				[...builtin('fmt', line), ...builtin('lint', line)].some(
					(args) => !args.includes('--no-script')
				)
			)
		).toEqual([]);
		expect(
			offenders((line) => builtin('lint', line).some((args) => !/--threads=\d/.test(args)))
		).toEqual([]);
	});

	it('has its own root configs, so no tool looks in a parent directory', () => {
		expect(files).toContain('eslint.config.js');
		expect(read('bunfig.toml')).toMatch(/^\[fmt\]$/m);
	});
});
