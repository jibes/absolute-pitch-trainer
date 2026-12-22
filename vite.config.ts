import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const listFiles = (dir: string, prefix = ''): string[] =>
  readdirSync(dir).flatMap((f) =>
    statSync(join(dir, f)).isDirectory() ? listFiles(join(dir, f), `${prefix}${f}/`) : [`${prefix}${f}`],
  );

/** Emits sw.js with the complete file list, so that everything is available offline after one visit. */
function serviceWorker(): Plugin {
  return {
    name: 'service-worker',
    apply: 'build',
    generateBundle(_, bundle) {
      const publicFiles = listFiles('public').filter((f) => !f.endsWith('.sha256'));
      const hash = createHash('sha256');
      for (const f of publicFiles) hash.update(f).update(readFileSync(join('public', f)));
      for (const [name, item] of Object.entries(bundle)) {
        hash.update(name).update(item.type === 'chunk' ? item.code : item.source);
      }
      const files = ['./', ...Object.keys(bundle), ...publicFiles];
      const source = readFileSync('src/sw.js', 'utf8')
        .replace('__VERSION__', hash.digest('hex').slice(0, 12))
        .replace('__FILES__', JSON.stringify(files));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [serviceWorker()],
  test: { include: ['tests/**/*.test.ts'], testTimeout: 60_000 },
});
