// Writes .br (quality 11) and .gz (level 9) files next to every compressible
// file in a folder, only when the file is at least 1 KB and the result is
// smaller. No dependencies: node:zlib only.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const EXT = new Set(['.js', '.mjs', '.css', '.html', '.svg', '.json', '.webmanifest', '.txt', '.xml']);
const MIN = 1024;

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.isFile()) yield p;
  }
}

export function precompressDir(dir) {
  const out = { files: 0, br: 0, gz: 0 };
  for (const f of [...walk(dir)]) {
    if (!EXT.has(path.extname(f).toLowerCase())) continue;
    const data = fs.readFileSync(f);
    if (data.length < MIN) continue;
    out.files++;
    const br = zlib.brotliCompressSync(data, {
      params: {
        [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
        [zlib.constants.BROTLI_PARAM_SIZE_HINT]: data.length,
      },
    });
    const gz = zlib.gzipSync(data, { level: 9 });
    for (const [ext, buf, key] of [['.br', br, 'br'], ['.gz', gz, 'gz']]) {
      if (buf.length < data.length) {
        fs.writeFileSync(f + ext, buf);
        out[key]++;
      } else {
        fs.rmSync(f + ext, { force: true });
      }
    }
  }
  return out;
}
