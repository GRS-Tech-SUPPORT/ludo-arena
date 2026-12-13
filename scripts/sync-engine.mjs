// Copie le moteur partagé vers les Edge Functions (même code côté client et serveur).
import { cpSync, rmSync } from 'node:fs';
const dest = 'supabase/functions/_shared/engine';
rmSync(dest, { recursive: true, force: true });
cpSync('src/engine', dest, { recursive: true });
console.log('Moteur synchronisé →', dest);
