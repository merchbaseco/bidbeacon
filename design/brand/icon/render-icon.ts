import { execFileSync } from 'node:child_process';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const dashboard = path.resolve(import.meta.dir, '../../../src/dashboard/public');
const outIndex = process.argv.indexOf('--out');
const out = outIndex === -1 ? dashboard : path.resolve(process.argv[outIndex + 1]);
mkdirSync(out, { recursive: true });

const render = (source: string, size: number) => execFileSync('rsvg-convert', ['-w', String(size), '-h', String(size), source]);

const mark = path.join(dashboard, 'mark.svg');
const small = path.join(import.meta.dir, 'mark-small.svg');
const tile = path.join(import.meta.dir, 'app-icon.svg');
const write = (name: string, bytes: Buffer) => writeFileSync(path.join(out, name), bytes);

write('icon.png', render(mark, 128));
write('apple-touch-icon.png', render(tile, 180));
write('favicon-16.png', render(small, 16));
write('favicon-32.png', render(small, 32));
execFileSync('magick', ['favicon-16.png', 'favicon-32.png', 'png:-', 'favicon.ico'], { cwd: out, input: render(mark, 48) });

if (statSync(path.join(out, 'icon.png')).size > 64 * 1024) {
    throw new Error('icon.png exceeds the 64 KiB MCP icon budget');
}
