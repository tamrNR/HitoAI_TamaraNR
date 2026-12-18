// ===============================
// Prompt export_v5 (resumen PDF): critico + solucion + interpretacion por gráfico
// ===============================
import assert from 'node:assert';
import { createRequire } from 'node:module';
import { generarResumenCriticoBatch } from '../openai.service.js';

console.log('Ejecutando: prompt export_v5 del resumen crítico...\n');

let system = null;
let user = null;
let schema = null;
const mock = {
  responses: {
    create: async (args) => {
      system = args.input.find(i => i.role === 'system').content;
      user = args.input.find(i => i.role === 'user').content;
      schema = args.text?.format?.schema;
      return {
        output_text: '{"items":[{"id":"c1","critico":"x","solucion":"y","interpretacion":"z"}]}',
        usage: { input_tokens: 100, output_tokens: 50 }
      };
    }
  }
};

const items = [
  {
    id: 'chart_barras',
    tipoGrafico: 'barras',
    chart: { chartTitle: 'Barras: Alumno vs Promedio', x: { values: ['CD1'] }, series: [{ name: 'Alumno', values: [70] }] },
    context: { asignatura: 'TIS800', umbral: 60, rol: 'Jefe de Carrera' }
  },
  {
    id: 'chart_heatmap',
    tipoGrafico: 'heatmap',
    chart: { chartTitle: 'Mapa de Calor', extra: { vista: 'competencias', items: { competencias: ['CD1'], filas: [] } } },
    context: { asignatura: 'TIS800', umbral: 60, rol: 'Jefe de Carrera' }
  }
];

const out = await generarResumenCriticoBatch(items, mock);
assert.strictEqual(out.items.length, 1);
assert.strictEqual(out.items[0].interpretacion, 'z');
assert.ok(!('resumenGeneral' in out), 'sin resumen_general en el retorno');
assert.deepStrictEqual(out.usage, { input_tokens: 100, output_tokens: 50 });
assert.ok(system, 'debió capturar el system prompt');

// Schema: solo items con interpretacion (sin resumen_general)
assert.ok(schema, 'debió capturar el json_schema');
assert.ok(!('resumen_general' in schema.properties), 'schema sin resumen_general');
assert.ok('interpretacion' in schema.properties.items.items.properties, 'schema con interpretacion');
assert.deepStrictEqual(schema.required, ['items'], 'solo items requerido');

// Reglas del prompt export_v5 (normalizar NFC por diferencias de composición Unicode)
const systemNfc = String(system || '').normalize('NFC');
const has = (s) => systemNfc.includes(String(s).normalize('NFC'));
assert.ok(!has('resumen_general'), 'prompt ya no menciona resumen_general');
assert.ok(has('interpretacion'), 'prompt menciona interpretacion');
assert.ok(has('~50-60 palabras'), 'límite de interpretacion');
assert.ok(has('máximo 1 frase y unas 25 palabras'), 'critico/solucion siguen acotados');
assert.ok(has('"critico": la competencia, RA o caso más débil según chart.computed.criticidad'));
assert.ok(has('chart.computed.tendencias'), 'solucion puede citar tendencia en períodos');
assert.ok(has('Usa SOLO los datos entregados'));
assert.ok(has('no inventes cifras'));
assert.ok(has('No disponible: sin evaluaciones suficientes'));
assert.ok(has('coma decimal'), 'regla de coma decimal');
assert.ok(has('tipoGrafico') && has('ficha'), 'prompt explica tipoGrafico/ficha');

// Catálogo de acciones
for (const accion of [
  'reforzamiento focalizado', 'tutoría entre pares', 'retroalimentación individual',
  'reevaluación dirigida', 'revisión de instrumentos o rúbricas',
  'ajuste de la secuencia de contenidos', 'revisión del umbral', 'completar evaluaciones pendientes'
]) {
  assert.ok(has(accion), `catálogo debe incluir: ${accion}`);
}

// El payload user lleva por item: id, tipoGrafico, titulo, ficha, chart y context
const payload = JSON.parse(user);
assert.strictEqual(payload.items.length, 2);
const b = payload.items[0];
assert.strictEqual(b.id, 'chart_barras');
assert.strictEqual(b.tipoGrafico, 'barras');
assert.strictEqual(b.titulo, 'Barras: Alumno vs Promedio');
assert.ok(has(b.ficha) || b.ficha.includes('Barras'), 'barras lleva su ficha corta');
assert.strictEqual(b.context.rol, 'Jefe de Carrera');
const h = payload.items[1];
assert.strictEqual(h.tipoGrafico, 'heatmap');
assert.ok(h.ficha.includes('Mapa de calor'), 'heatmap lleva su ficha corta');

console.log('✅ export_v5: critico/solucion/interpretacion por gráfico, fichas por tipo y usage verificados\n');
console.log('PROMPT EXPORT_V5 APROBADO.');
