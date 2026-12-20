import { serve } from '../main.mjs';
import { secret } from '../store.mjs';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
const cfg = {
  dir: mkdtempSync(join(tmpdir(), 'studio-native-')),
  hostKey: secret(),
  flags: ['screen', 'editor', 'planner'],
};
const service = await serve(cfg);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
try {
  const c = spawn(process.argv[2], [join(root, 'dist/Bridge/call.html')], {
    timeout: 80000,
    stdio: 'inherit',
    env: { ...process.env, TEST_KEY: cfg.hostKey, TEST_SERVICE: service.url },
  });
  const [rc] = await once(c, 'exit');
  process.exitCode = rc ?? 2;
} finally {
  await service.close();
  rmSync(cfg.dir, { recursive: true });
}
