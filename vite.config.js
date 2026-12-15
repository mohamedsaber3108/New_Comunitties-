import { defineConfig } from 'vite';
import { renderLandingShell } from './scripts/landing-shell.mjs';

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
        // Preload the default (Arabic) hero fonts, so the first paint already
        // uses them and the React swap paints nothing bigger.
        const fonts = Object.keys(ctx.bundle || {}).filter((f) => /tajawal-arabic-(400|800)-.*\.woff2$/.test(f));
        const fontLinks = fonts.map((f) => `<link rel="preload" href="/${f}" as="font" type="font/woff2" crossorigin>`).join('');
        // boot.js goes first in <head> (after the charset), with the app
        // meta tags before it: it must run before the stylesheet, so other
        // pages start the app at once, in parallel with the CSS.
        out = out.replace(/\s*<script src="\/boot\.js"><\/script>/, '');
        const charset = '<meta charset="UTF-8"/>';
        if (!out.includes(charset)) return html;
        out = out.replace(charset, `${charset}${meta}<script src="/boot.js"></script>`);
        return out.replace('</title>', `</title>${fontLinks}`);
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
    plugins: [landingShell(), deferAppScript()],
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
            if (/[\\/](react|react-dom|scheduler|react-router|react-router-dom|cookie|set-cookie-parser)[\\/]/.test(id)) return 'react';
            return undefined;
          },
        },
      },
    },
  };
});
