// GitHub Pages : 404.html = index.html pour que les routes ouvertes directement (et le retour OAuth) fonctionnent.
import { copyFileSync, writeFileSync } from 'node:fs';
copyFileSync('dist/index.html', 'dist/404.html');
writeFileSync('dist/.nojekyll', '');
console.log('404.html et .nojekyll générés');
