import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

// Сборка витрины билетов: отдельный бандл без кода админки. Прод-раздача — frontend-nginx из
// client/build/tickets/, разработка — backend из server/public/tickets/.

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const clientRoot = resolve(packageRoot, '..');
const repoRoot = resolve(clientRoot, '..');
const sourceRoot = resolve(packageRoot, 'src');
const temporaryOutput = resolve(packageRoot, '.build');

// Нефункциональная цель TICKETING_SPECIFICATION.md §5: весь первый экран — не больше 150 КБ gzip.
const BUNDLE_BUDGET_BYTES = 150 * 1024;

const TARGETS = {
    client: [resolve(clientRoot, 'build/tickets')],
    server: [resolve(repoRoot, 'server/public/tickets')],
};
TARGETS.both = [...TARGETS.client, ...TARGETS.server];

const TOKEN_NAMES = [
    'primary-redesigned',
    'primary-hover-redesigned',
    'primary-contrast-redesigned',
    'primary-soft-bg-redesigned',
    'sidebar-bg-redesigned',
    'sidebar-text-redesigned',
    'sidebar-text-hover-redesigned',
    'sidebar-hover-bg-redesigned',
    'sidebar-group-label-redesigned',
    'card-border-redesigned',
    'success-bg-redesigned',
    'success-text-redesigned',
    'danger-bg-redesigned',
    'danger-text-redesigned',
    // Категориальная палитра: цвет категории мест по colorSlot схемы зала.
    ...Array.from({ length: 8 }, (_, index) => [`style-${index + 1}-bg-redesigned`, `style-${index + 1}-text-redesigned`]).flat(),
];

const RADIUS_NAMES = ['radius-sm-redesigned', 'radius-md-redesigned', 'radius-lg-redesigned', 'radius-pill-redesigned'];

const readTarget = () => {
    const flag = process.argv.indexOf('--target');
    const target = flag >= 0 ? process.argv[flag + 1] : 'both';
    if (!Object.hasOwn(TARGETS, target)) throw new Error(`Unknown build target: ${target}`);
    return target;
};

// Словари проверяет компилятор: каждый язык обязан иметь форму эталонного nl.ts.
const typecheck = async () => {
    const tsc = resolve(clientRoot, 'node_modules/typescript/bin/tsc');
    try {
        await promisify(execFile)(process.execPath, [tsc, '--noEmit', '-p', resolve(packageRoot, 'tsconfig.json')]);
    } catch (error) {
        throw new Error(`Ticket storefront typecheck failed:\n${error.stdout ?? error.message}`);
    }
};

const readTokens = async (file, names) => {
    const source = await readFile(resolve(clientRoot, 'src/app/styles', file), 'utf8');
    return names.map((name) => {
        const match = source.match(new RegExp(`--${name}:\\s*([^;]+);`));
        if (!match) throw new Error(`Missing design token --${name} in ${file}`);
        return `    --${name}: ${match[1].trim()};`;
    });
};

// Токены дизайна берутся из тем CRM при сборке: витрина не расходится с админкой по цветам.
const buildCss = async () => {
    const [light, dark, radius, layout] = await Promise.all([
        readTokens('themes/default.scss', TOKEN_NAMES),
        readTokens('themes/dark.scss', TOKEN_NAMES),
        readTokens('variables/global.scss', RADIUS_NAMES),
        readFile(resolve(sourceRoot, 'app.css'), 'utf8'),
    ]);
    return `:root {\n${[...light, ...radius].join('\n')}\n}\n\n.app_dark_theme {\n${dark.join('\n')}\n}\n\n${layout}`;
};

const assertOwnSourcesOnly = (metafile) => {
    const foreign = Object.keys(metafile.inputs)
        .map((input) => resolve(process.cwd(), input))
        .filter((input) => relative(sourceRoot, input).startsWith('..'));
    if (foreign.length > 0) throw new Error(`Ticket storefront bundles code outside its package:\n${foreign.join('\n')}`);
};

const buildJs = async () => {
    const result = await build({
        entryPoints: [resolve(sourceRoot, 'main.ts')],
        bundle: true,
        minify: true,
        format: 'iife',
        platform: 'browser',
        target: ['es2020'],
        entryNames: 'app-[hash]',
        outdir: temporaryOutput,
        metafile: true,
    });
    assertOwnSourcesOnly(result.metafile);
    const output = Object.keys(result.metafile.outputs).find((file) => file.endsWith('.js'));
    if (!output) throw new Error('esbuild did not produce a JavaScript bundle');
    const name = output.split('/').at(-1);
    return { name, source: await readFile(resolve(temporaryOutput, name)) };
};

// Скрипт для страницы сайта: имя без хеша, его подключает шорткод WordPress.
const HOST_SCRIPT_NAME = 'embed.js';

const buildHostScript = async () => {
    const result = await build({
        entryPoints: [resolve(sourceRoot, 'embed/host.ts')],
        bundle: true,
        minify: true,
        format: 'iife',
        platform: 'browser',
        target: ['es2018'],
        outfile: resolve(temporaryOutput, HOST_SCRIPT_NAME),
        metafile: true,
    });
    assertOwnSourcesOnly(result.metafile);
};

const assertWithinBudget = (parts) => {
    const gzipBytes = parts.reduce((total, part) => total + gzipSync(part).length, 0);
    if (gzipBytes > BUNDLE_BUDGET_BYTES) {
        throw new Error(`Ticket storefront is ${gzipBytes} bytes gzip, over the ${BUNDLE_BUDGET_BYTES} byte budget`);
    }
    return gzipBytes;
};

const writeDestination = async (destination, files) => {
    await rm(destination, { recursive: true, force: true });
    await mkdir(destination, { recursive: true });
    await cp(resolve(temporaryOutput, files.jsName), resolve(destination, files.jsName));
    await cp(resolve(temporaryOutput, HOST_SCRIPT_NAME), resolve(destination, HOST_SCRIPT_NAME));
    await writeFile(resolve(destination, files.cssName), files.css);
    await writeFile(resolve(destination, 'index.html'), files.html);
};

const main = async () => {
    const target = readTarget();
    await typecheck();
    await rm(temporaryOutput, { recursive: true, force: true });
    await mkdir(temporaryOutput, { recursive: true });

    const css = await buildCss();
    const cssName = `app-${createHash('sha256').update(css).digest('hex').slice(0, 10)}.css`;
    const js = await buildJs();
    await buildHostScript();
    const template = await readFile(resolve(sourceRoot, 'index.html'), 'utf8');
    const html = template.replace('__APP_CSS__', cssName).replace('__APP_JS__', js.name);
    const gzipBytes = assertWithinBudget([js.source, css, html]);

    await Promise.all(TARGETS[target].map((destination) => writeDestination(destination, { jsName: js.name, cssName, css, html })));
    await rm(temporaryOutput, { recursive: true, force: true });
    console.log(`Ticket storefront built for ${target}: ${js.name}, ${cssName}, ${gzipBytes} bytes gzip`);
};

await main();
