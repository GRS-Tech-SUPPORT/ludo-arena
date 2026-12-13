// Construit la démo jouable autonome (un seul fichier HTML, logo intégré) : dist-demo/index.html
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const res = await build({ entryPoints: ['demo/main.ts'], bundle: true, minify: true, format: 'iife', target: 'es2020', write: false });
const js = res.outputFiles[0].text;
const logo = `data:image/png;base64,${readFileSync('public/logo-grs.png').toString('base64')}`;
const html = readFileSync('demo/index.html', 'utf8')
  .replace('<script>/*__LOGO__*/</script>', `<script>const LOGO=${JSON.stringify(logo)};</script>`)
  .replace('<script>/*__APP__*/</script>', () => `<script>${js.replace(/<\/script/gi, '<\\/script')}</script>`)
  .replace('</title>', '</title>\n<link rel="icon" href="' + logo + '" />');
mkdirSync('dist-demo', { recursive: true });
writeFileSync('dist-demo/index.html', html);
console.log(`dist-demo/index.html — ${(html.length / 1024).toFixed(0)} Ko`);
