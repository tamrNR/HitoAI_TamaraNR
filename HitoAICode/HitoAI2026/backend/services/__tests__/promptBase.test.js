// ===============================
// Prompt v13: base de 9 secciones + fichas por gráfico
// ===============================
import assert from 'node:assert';
import { createRequire } from 'node:module';
import { generarAnalisisDesdeDatos } from '../openai.service.js';

const require = createRequire(import.meta.url);
const PROMPT_BASE = require('../../prompts/base.js');
const fichaPara = require('../../prompts/fichas/index.js');

console.log('Ejecutando: prompt v13 (base 9 secciones + fichas)...\n');

async function capturarSistema({ chart, context, tipoGrafico }) {
  let system = null;
  const mock = {
    responses: {
      create: async (args) => {
        system = args.input.find(i => i.role === 'system').content;
        return { output_text: '{"analysis_text":"ok","recommendations":[],"alerts":[]}' };
      }
    }
  };
  await generarAnalisisDesdeDatos({ chart, context, tipoGrafico }, mock);
  return system;
}

const chartSimple = { x: { values: ['CD1'] }, series: [{ name: 'Alumno', values: [70] }] };

// ── Base: 9 secciones en orden ──────────────────────────────────────────────
const secciones = [
  'CIFRAS Y DATOS', 'CRITICIDAD', 'UMBRAL', 'PRIORIZACIÓN',
  'TEMPORALIDAD', 'SECUENCIA PEDAGÓGICA', 'RECOMENDACIONES', 'ALERTAS',
  'VALIDACIÓN DOCENTE'
];
let pos = -1;
for (const s of secciones) {
  const i = PROMPT_BASE.indexOf(s);
  assert.ok(i > pos, `sección ${s} debe existir y estar en orden`);
  pos = i;
}
assert.ok(PROMPT_BASE.startsWith(
  'Eres un asistente de apoyo a la decisión curricular.'
), 'primera línea del prompt base');
console.log('✅ Las 9 secciones presentes y en orden\n');

// ── Reglas clave por sección ────────────────────────────────────────────────
for (const frag of [
  '1. Usa únicamente cifras que estén en chart.series, chart.x o en chart.computed',
  'Escribe las cifras con coma decimal',
  '3. Si un dato es null o aparece en chart.computed.sinDatos',
  'Nunca calcules restas, diferencias ni brechas por tu cuenta',
  '9. chart.computed.criticidad, las etiquetas de cada brecha (critica, moderada, leve, sinBrecha) y chart.computed.resumenCriticidad las calcula el backend; nunca las decidas',
  '10. Si no hay umbral en los datos ni en context, no menciones ninguno',
  '11. analysis_text: máximo 140 palabras',
  'del más crítico al menos crítico (usa criticidad cuando exista)',
  '15. Si chart.computed.tendencias existe',
  'nunca calcules pendientes ni direcciones por tu cuenta',
  '16. En "Qué falló" y "Qué hacer primero" usa chart.computed.detalleCritico',
  'escribe una sola vez "sin detalle de contenidos"',
  'sin repetir "No disponible" por cada campo',
  'Si un ítem tiene pendiente=true, la acción recomendada es completar esa evaluación pendiente',
  '17. recommendations: entre 1 y 5',
  'máximo 80 palabras cada una',
  'Cuando una recomendación dependa de otra, ordénalas de menor a mayor orden del contenido (lo básico primero), manteniendo los ítems pendientes al inicio',
  '18. Elige las acciones SOLO de este catálogo',
  '19. La metodología sugerida se elige SOLO de este catálogo',
  '20. alerts: máximo 3',
  '21. No afirmes causas',
  '22. La metodología sugerida es una propuesta pedagógica general',
  '23. Las fichas de gráfico que siguen añaden enfoque analítico'
]) {
  assert.ok(PROMPT_BASE.includes(frag), `falta en base: ${frag.slice(0, 60)}`);
}
console.log('✅ Reglas de las 9 secciones presentes (criticidad backend, tendencias, orden pedagógico)\n');

// ── Few-shot conservado ─────────────────────────────────────────────────────
assert.ok(PROMPT_BASE.includes('Ejemplo de entrada:'));
assert.ok(PROMPT_BASE.includes('Ejemplo de salida:'));
assert.ok(PROMPT_BASE.includes('"detalleCritico"'), 'el ejemplo incluye detalleCritico');
assert.ok(PROMPT_BASE.includes('[Corto plazo] Completar evaluaciones pendientes'));
console.log('✅ Few-shot presente\n');

// ── Fichas: cada tipo devuelve texto y se concatena ─────────────────────────
const casos = [
  ['radar', 'Tipo de gráfico: radar', 'perfil parejo o desigual'.replace('perfil parejo o desigual', 'parejo')],
  ['barras', 'Tipo de gráfico: barras', 'bajo el curso y bajo el umbral'],
  ['burbujas', 'Tipo de gráfico: burbujas', 'pesoCurricular'],
  ['lineas', 'Tipo de gráfico: líneas', 'computed.tendencias'],
  ['evolucion', 'Tipo de gráfico: evolución por evaluación', 'computed.tendencias'],
  ['tramos', 'Tipo de gráfico: tramos', 'concentración en Deficiente']
];
for (const [tipo, cabecera, frag] of casos) {
  const ficha = fichaPara(tipo, chartSimple);
  assert.ok(ficha.includes(`Ficha de gráfico — ${tipo}`), `${tipo}: encabezado de ficha`);
  assert.ok(ficha.includes(cabecera), `${tipo}: ${cabecera}`);
  assert.ok(ficha.includes(frag), `${tipo}: falta "${frag}"`);
}
console.log('✅ Fichas radar/barras/burbujas/lineas/evolucion/tramos con su enfoque\n');

// Celdas vacías de períodos = "no medida", no pendiente (lineas y evolucion)
for (const t of ['lineas', 'evolucion']) {
  const f = fichaPara(t, chartSimple);
  assert.ok(f.includes('no medida'), `${t}: debe aclarar que vacío = no medida`);
  assert.ok(f.includes('no evaluación pendiente'), `${t}: vacío no es pendiente`);
  assert.ok(f.includes('pendiente=true'), `${t}: solo detalleCritico pendiente justifica completar`);
}
// Heatmap: solo columnas con estudiantes bajo el umbral; sin promedios ajenos
const hmTxt = fichaPara('heatmap', { extra: { vista: 'competencias', items: {} } });
assert.ok(hmTxt.includes('bajoUmbralPorColumna.cantidad > 0'), 'heatmap: columna débil requiere >=1 bajo umbral');
assert.ok(hmTxt.includes('no estén en casosCriticos'), 'heatmap: no listar promedios ajenos a casosCriticos');
console.log('✅ Fichas lineas/evolucion: vacío = no medida; heatmap: columnas con >=1 bajo umbral\n');

// Heatmap bifurca por vista
const hmComp = fichaPara('heatmap', { extra: { vista: 'competencias', items: {} } });
assert.ok(hmComp.includes('vista competencias') && hmComp.includes('problema de curso') && hmComp.includes('problema individual'));
const hmRa = fichaPara('heatmap', { extra: { vista: 'ra', items: {} } });
assert.ok(hmRa.includes('vista resultados de aprendizaje, RA') && hmRa.includes('ambito "ra"'));
console.log('✅ Ficha heatmap distingue vista competencias y RA\n');

// ── Ensamblado real vía generarAnalisisDesdeDatos ───────────────────────────
const sistema = await capturarSistema({ chart: chartSimple, context: { umbral: 60, rol: 'Jefe de Carrera' }, tipoGrafico: 'barras' });
assert.ok(sistema.includes('Ficha de gráfico — barras'), 'el system prompt incluye la ficha');
assert.ok(sistema.includes('prevalece sobre Cifras y datos'), 'barras: cláusula de precedencia por sección');
assert.ok(!sistema.includes('Instrucciones para este tipo de gráfico'), 'ya no usa el encabezado antiguo');
assert.ok(!sistema.includes('Reglas obligatorias'), 'ya no usa el formato antiguo de reglas');

const sinFicha = await capturarSistema({ chart: chartSimple, context: {}, tipoGrafico: 'desconocido' });
assert.ok(!sinFicha.includes('Ficha de gráfico'), 'tipo desconocido: sin ficha');
console.log('✅ Ensamblado: base + ficha por tipo; tipo desconocido sin ficha extra\n');

console.log('PROMPT V13 APROBADO: base de 9 secciones y fichas por gráfico.');
