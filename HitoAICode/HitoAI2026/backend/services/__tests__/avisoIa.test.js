// ===============================
// Aviso fijo de IA presente en frontend (an-especifico) y en el PDF exportado
// ===============================
import assert from 'node:assert';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const AVISO = 'Sugerencias generadas por IA; el docente debe validarlas antes de aplicarlas.';

const htmlEspecifico = fs.readFileSync(
  path.resolve(__dirname, '..', '..', '..', 'src', 'app', 'modules', 'analitica',
    'components', 'an-especifico', 'an-especifico.component.html'), 'utf8');
assert.ok(htmlEspecifico.includes(AVISO), 'an-especifico debe mostrar el aviso fijo de IA');
console.log('✅ Aviso presente en an-especifico.component.html');

const ctrlExport = fs.readFileSync(
  path.resolve(__dirname, '..', '..', 'controllers', 'reporteExport.controller.js'), 'utf8');
assert.ok(ctrlExport.includes(AVISO), 'el HTML del PDF debe incluir el aviso en el pie');
assert.ok(ctrlExport.includes('class="aviso-ia"') || ctrlExport.includes('.aviso-ia'),
  'el aviso del PDF debe tener estilo propio (aviso-ia)');
console.log('✅ Aviso presente en el pie del análisis del PDF');

console.log('AVISO IA APROBADO: aviso fijo y discreto en frontend y PDF.');
