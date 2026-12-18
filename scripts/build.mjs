import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const metadata = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
assert.equal(metadata.name, 'tradebridge', 'package.json name must be tradebridge');

const pagesMode = process.argv.includes('--pages');
const outDirName = pagesMode ? 'pages' : 'dist';
const out = path.join(root, outDirName);

try {
  const existing = await fs.lstat(out);
  assert(existing.isDirectory() && !existing.isSymbolicLink(), `${outDirName} must be a regular directory`);
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const rawHtml = await fs.readFile(path.join(root, 'src/ui/index.html'), 'utf8');
const html = pagesMode
  ? rawHtml.replace(
      '<script src="assets/lucide.min.js"></script>',
      '<script>window.__TB_STATIC_DEMO__ = true;</script>\n  <script src="assets/lucide.min.js"></script>'
    )
  : rawHtml;

const staging = await fs.mkdtemp(path.join(root, `.tradebridge-build-${outDirName}-`));

try {
  await fs.mkdir(path.join(staging, 'assets'));
  const browserOnly = {
    name: 'exclude-unused-node-adapters',
    setup(b) {
      b.onResolve({ filter: /^(fs|child_process)$/ }, args => ({ path: args.path, namespace: 'unused-node' }));
      b.onLoad({ filter: /.*/, namespace: 'unused-node' }, () => ({ contents: 'module.exports = {};', loader: 'js' }));
    }
  };
  const worker = await build({
    absWorkingDir: root,
    entryPoints: ['src/worker.js'],
    bundle: true,
    write: false,
    platform: 'browser',
    format: 'iife',
    target: 'es2020',
    minify: true,
    plugins: [browserOnly]
  });
  const workerText = worker.outputFiles[0].text;
  const workerPlugin = {
    name: 'offline-worker-source',
    setup(b) {
      b.onResolve({ filter: /worker-source\.js$/ }, () => ({ path: 'worker-source', namespace: 'worker-text' }));
      b.onLoad({ filter: /.*/, namespace: 'worker-text' }, () => ({ contents: `export default ${JSON.stringify(workerText)};`, loader: 'js' }));
    }
  };

  await build({
    absWorkingDir: root,
    entryPoints: ['src/ui/app.js'],
    outfile: path.join(staging, 'assets/tradebridge.js'),
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: 'es2020',
    minify: true,
    sourcemap: pagesMode ? false : 'external',
    plugins: [workerPlugin, browserOnly]
  });

  await fs.writeFile(path.join(staging, 'index.html'), html);
  await fs.copyFile(path.join(root, 'src/ui/styles.css'), path.join(staging, 'assets/styles.css'));
  await fs.copyFile(path.join(root, 'src/ui/enhancements.css'), path.join(staging, 'assets/enhancements.css'));
  for (const filename of ['route-map.png', 'portal-hero-map.png', 'lucide.min.js']) {
    await fs.copyFile(path.join(root, 'assets', filename), path.join(staging, 'assets', filename));
  }

  if (pagesMode) {
    await fs.writeFile(path.join(staging, '.nojekyll'), '');
  } else {
    await build({
      absWorkingDir: root,
      entryPoints: ['scripts/four-host-server.mjs'],
      outfile: path.join(staging, 'server.mjs'),
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node20',
      banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" }
    });
    await fs.copyFile(path.join(root, 'scripts/qr.py'), path.join(staging, 'qr.py'));
    await fs.mkdir(path.join(staging, 'vendor'));
    await fs.copyFile(path.join(root, 'scripts/vendor/qrencoder.py'), path.join(staging, 'vendor/qrencoder.py'));
    await fs.copyFile(path.join(root, 'scripts/vendor/LICENSE_QR.txt'), path.join(staging, 'vendor/LICENSE_QR.txt'));
    await fs.writeFile(
      path.join(staging, 'README.md'),
      `# TradeBridge ${metadata.version} Runtime\n\nStart locally with \`node dist/server.mjs\` or expose on LAN with \`node dist/server.mjs --lan\`.\nRole endpoints: \`/?role=A\`, \`/?role=B\`, \`/?role=C\`, \`/?role=D\`, \`/?role=BOARD\` (append \`&lock=1\` to lock a workstation to one role).\nState is persisted atomically to \`dist/.runtime/state.json\`.\n`
    );
    await fs.writeFile(
      path.join(staging, 'LICENSES.txt'),
      `TradeBridge ${metadata.version} Third-Party Open-Source Notices\n- javascript-lp-solver 0.4.24: Unlicense\n- esbuild 0.25.11: MIT (build-time only)\n- lucide: ISC\n- Natural Earth world geometry: Public Domain\n- ReportLab qrencoder.py: MIT (see vendor/LICENSE_QR.txt)\n- Optional local LLM runtime: Ollama (MIT); verify individual model licenses before commercial deployment.\n`
    );
  }

  await fs.rm(out, { recursive: true, force: true });
  await fs.rename(staging, out);
  console.log(`Built TradeBridge ${metadata.version} (${outDirName}): ${path.join(out, 'index.html')}`);
} finally {
  await fs.rm(staging, { recursive: true, force: true });
}
