// ===============================
// Prompt export_v3 (resumen crítico PDF): reglas y formato
// ===============================
import assert from 'node:assert';
import { createRequire } from 'node:module';
import { generarResumenCriticoBatch } from '../openai.service.js';

console.log('Ejecutando: prompt export_v3 del resumen crítico...\n');

let system = null;
let user = null;
const mock = {
  responses: {
    create: async (args) => {
      system = args.input.find(i => i.role === 'system').content;
      user = args.input.find(i => i.role === 'user').content;
      return { output_text: '{"items":[{"id":"c1","critico":"x","solucion":"y"}]}' };
    }
  }
};

const items = [{
  id: 'chart_barras',
  chart: { x: { values: ['CD1'] }, series: [{ name: 'Alumno', values: [70] }] },
  context: { asignatura: 'TIS800', umbral: 60, rol: 'Jefe de Carrera' }
}];

const out = await generarResumenCriticoBatch(items, mock);
assert.deepStrictEqual(out, [{ id: 'c1', critico: 'x', solucion: 'y' }]);
assert.ok(system, 'debió capturar el system prompt');

// Extensión acotada
assert.ok(system.includes('máximo 1 frase y unas 25 palabras por campo'), 'límite de extensión');

// Contenido de los campos (export_v3: criticidad y tendencias)
assert.ok(system.includes('"critico": la competencia, RA o caso más débil según chart.computed.criticidad'));
assert.ok(system.includes('o la mayor brecha bajo el umbral si no existe'));
assert.ok(system.includes('"solucion": una acción concreta del catálogo'));
assert.ok(system.includes('chart.computed.tendencias'), 'solucion puede citar tendencia en períodos');
assert.ok(system.includes('gráficos de períodos (líneas, evolución)'));

// Catálogo de acciones
for (const accion of [
  'reforzamiento focalizado', 'tutoría entre pares', 'retroalimentación individual',
  'reevaluación dirigida', 'revisión de instrumentos o rúbricas',
  'ajuste de la secuencia de contenidos', 'revisión del umbral', 'completar evaluaciones pendientes'
]) {
  assert.ok(system.includes(accion), `catálogo debe incluir: ${accion}`);
}

// Reglas de honestidad y fallback sin datos
assert.ok(system.includes('Usa SOLO los datos entregados'));
assert.ok(system.includes('no inventes cifras'));
assert.ok(system.includes('No disponible: sin evaluaciones suficientes'));
assert.ok(system.includes('Completar las evaluaciones pendientes'));
assert.ok(system.includes('dirigida al rol de context.rol'), 'solucion dirigida al rol');

// El prompt export_v2 ya no está
assert.ok(!system.includes('la competencia o el RA más débil, con su cifra'), 'export_v2 reemplazado');

// El payload user lleva items con chart y context sanitizados
const payload = JSON.parse(user);
assert.strictEqual(payload.items.length, 1);
assert.strictEqual(payload.items[0].id, 'chart_barras');
assert.strictEqual(payload.items[0].context.rol, 'Jefe de Carrera');
assert.strictEqual(payload.items[0].context.modo, 'curso');

console.log('✅ export_v3: campos, criticidad, tendencias, catálogo, honestidad y fallback sin datos presentes\n');
console.log('PROMPT EXPORT_V3 APROBADO.');
