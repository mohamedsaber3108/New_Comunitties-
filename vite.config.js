import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { renderLandingShell } from './scripts/landing-shell.mjs';
import { precompressDir } from './scripts/precompress.mjs';
import path from 'node:path';

// First paint without the app script: a tiny boot script sets the language
// and theme, and a static copy of the landing hero sits in #root until React
// replaces it (scripts/landing-shell.mjs). Faster LCP on slow phones.
// The app script starts after the first paint. The build moves the module
// script and its preloads out of the HTML into two meta tags; public/boot.js
// adds them back one frame after the page has painted. On a slow phone the
// CSS, the fonts and the static hero shell then load and paint first,
// without the 200 KB app script competing for the same bandwidth.
function deferAppScript() {
  return {
    name: 'usam-defer-app-script',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const scripts = [...html.matchAll(/<script type="module" crossorigin src="([^"]+)"><\/script>\s*/g)];
        const preloads = [...html.matchAll(/<link rel="modulepreload" crossorigin href="([^"]+)">\s*/g)];
        if (scripts.length !== 1) return html; // unexpected shape: leave the page as built
        let out = html;
        for (const m of [...scripts, ...preloads]) out = out.replace(m[0], '');
        const meta =
          `<meta name="usam-app" content="${scripts[0][1]}">` +
          `<meta name="usam-app-preload" content="${preloads.map((m) => m[1]).join(' ')}">`;
        // Preload only the fonts the first paint uses (measured with the
        // Lighthouse request list), per language: Arabic uses Tajawal 400 and
        // 800 (Arabic range); English uses DM Sans (400-800, Latin) and, on
        // the landing, Manrope headlines. boot.js adds the links for the
        // saved language from this table, so the other language's files are
        // never fetched in the critical path.
        const pick = (re) => Object.keys(ctx.bundle || {}).filter((f) => re.test(f)).map((f) => `/${f}`);
        const fontTable = {
          ar: pick(/tajawal-arabic-(400|800)-.*\.woff2$/),
          en: pick(/dmsans-latin-(?!ext)[^/]*\.woff2$/),
          enHome: pick(/manrope-latin-(?!ext)[^/]*\.woff2$/),
        };
        const fontMeta = `<meta name="usam-fonts" content='${JSON.stringify(fontTable)}'>`;
        // boot.js goes first in <head> (after the charset), with the app
        // meta tags before it: it must run before the stylesheet, so other
        // pages start the app at once, in parallel with the CSS.
        // Page files for the opened address (src/pages/routes.json): boot.js
        // asks for them next to the app script, so the first screen does not
        // wait for the app to start and then fetch the page.
        const entryName = scripts[0][1].replace(/^\//, '');
        const skip = new Set([entryName, ...preloads.map((m) => m[1].replace(/^\//, ''))]);
        const bundle = ctx.bundle || {};
        const closure = (file, seen = new Set()) => {
          if (seen.has(file) || skip.has(file) || !bundle[file]) return seen;
          seen.add(file);
          for (const dep of bundle[file].imports || []) closure(dep, seen);
          return seen;
        };
        const byName = (name) => Object.keys(bundle).find((f) => bundle[f].type === 'chunk' && bundle[f].name === name);
        // {f: files, r: [[regex, [file index...]], ...]}: file names once.
        const table = { f: [], r: [] };
        for (const r of JSON.parse(readFileSync(new URL('./src/pages/routes.json', import.meta.url), 'utf8'))) {
          const files = new Set();
          for (const c of r.chunks) {
            const f = byName(c);
            if (f) for (const x of closure(f)) files.add('/' + x);
          }
          table.r.push([r.re, [...files].map((x) => { let k = table.f.indexOf(x); if (k < 0) k = table.f.push(x) - 1; return k; })]);
        }
        const routeMeta = `<meta name="usam-routes" content='${JSON.stringify(table)}'>`;
        out = out.replace(/\s*<script src="\/boot\.js"><\/script>/, '');
        const charset = '<meta charset="UTF-8"/>';
        if (!out.includes(charset)) return html;
        return out.replace(charset, () => `${charset}${meta}${routeMeta}${fontMeta}<script src="/boot.js"></script>`);
      },
    },
  };
}
// After the build: .br and .gz copies of every compressible file in dist,
// served by server/static-compress.js. Only for real builds (not dev).
function precompress() {
  let outDir = 'dist';
  return {
    name: 'usam-precompress',
    apply: 'build',
    configResolved(c) {
      outDir = path.resolve(c.root, c.build.outDir);
    },
    closeBundle: {
      order: 'post',
      handler() {
        const r = precompressDir(outDir);
        console.log(`precompress: ${r.files} files, ${r.br} .br, ${r.gz} .gz`);
      },
    },
  };
}
function landingShell() {
  return {
    name: 'usam-landing-shell',
    transformIndexHtml(html) {
      return {
        html: html.replace('<div id="root"></div>', `<div id="root">${renderLandingShell()}</div>`),
        tags: [{ tag: 'script', attrs: { src: '/boot.js' }, injectTo: 'head' }],
      };
    },
  };
}

// VITE_SITE_PREVIEW selects the browser-local "hosted preview" build
// (localStorage emulation in src/preview-api.js). It is enabled either by
// an explicit env var (works on any OS/CI) or by building with `--mode preview`,
// which keeps `npm run build` cross-platform (the previous inline
// `VITE_SITE_PREVIEW=true vite build` only worked in POSIX shells).
export default defineConfig(({ mode }) => {
  const sitePreview =
    process.env.VITE_SITE_PREVIEW === 'true' || mode === 'preview';
  return {
    plugins: [landingShell(), deferAppScript(), precompress()],
    define: {
      'import.meta.env.VITE_SITE_PREVIEW': JSON.stringify(
        sitePreview ? 'true' : 'false',
      ),
    },
    server: { host: '0.0.0.0', proxy: { '/api': 'http://127.0.0.1:3001' } },
    preview: { allowedHosts: ['terminal.local'] },
    build: {
      outDir: 'dist',
      // Libraries change far less often than app code: shipping them as
      // separate long-cached chunks means a deploy only invalidates the
      // (smaller) app chunk for returning visitors.
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('lucide-react')) return 'icons';
            // GSAP is reached only through dynamic imports (landing Acts 2-3);
            // three and lottie-web are dynamic too (Full tier) and keep their own chunks.
            if (/[\\/]gsap[\\/]/.test(id)) return 'gsap';
            if (/[\\/](react|react-dom|scheduler|react-router|react-router-dom|cookie|set-cookie-parser)[\\/]/.test(id)) return 'react';
            return undefined;
          },
        },
      },
    },
  };
});
