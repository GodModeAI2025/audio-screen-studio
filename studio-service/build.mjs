import { notices } from './notices.mjs';
import { build } from 'esbuild';
import { mkdir, copyFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
process.chdir(dirname(fileURLToPath(import.meta.url)));
await mkdir('dist', { recursive: true });
await mkdir('dist/Bridge', { recursive: true });
for (const f of ['index.html', 'style.css']) await copyFile('web/' + f, 'dist/' + f);
for (const f of ['call.html', 'call.css']) await copyFile('web/' + f, 'dist/Bridge/' + f);
const bundles = new Set();
for (const name of ['client', 'call']) {
  const out = await build({
    entryPoints: ['web/' + name + '.js'],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    minify: true,
    target: 'safari17',
    legalComments: 'inline',
    metafile: true,
    outfile: name === 'client' ? 'dist/client.js' : 'dist/Bridge/call.js',
  });
  for (const key of Object.keys(out.metafile.inputs)) {
    if (key.includes('node_modules/')) {
      const first = key.split('node_modules/').pop().split('/');
      bundles.add(first[0].startsWith('@') ? first[0] + '/' + first[1] : first[0]);
    }
  }
}
await notices(bundles);
