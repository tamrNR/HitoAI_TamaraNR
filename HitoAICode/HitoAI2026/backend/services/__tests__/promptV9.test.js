// ===============================
// Prompt v9: nuevas reglas, instrucciones por tipo de gráfico y few-shot
// ===============================
import assert from 'node:assert';
import { createRequire } from 'node:module';
import { generarAnalisisDesdeDatos } from '../openai.service.js';

const require = createRequire(import.meta.url);

console.log('Ejecutando: prompt v9 (reglas, por tipo, ejemplo)...\n');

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

// ── Estructura base y reglas conservadas ────────────────────────────────────
const sistema = await capturarSistema({ chart: chartSimple, context: { umbral: 60, rol: 'Jefe de Carrera' }, tipoGrafico: 'barras' });

assert.ok(sistema.startsWith(
  'Eres un asistente de apoyo a la decisión curricular. Redactas, en español claro, un análisis y recomendaciones para el rol indicado en context.rol, usando solo los datos entregados.'
), 'primera línea del prompt v9');

for (const regla of [
  '1. Usa únicamente cifras que estén en chart.series o en chart.computed',
  '2. Cada hallazgo debe citar la competencia, su logro en %',
  '3. Si un dato es null o aparece en chart.computed.sinDatos',
  '4. Si no hay umbral en los datos ni en context, no menciones ninguno',
  '6. Solo si TODOS los valores de TODAS las series faltan',
  '7. Si chart.computed.brechas existe',
  '8. Nunca calcules restas, diferencias ni brechas por tu cuenta',
  '9. En el gráfico de tramos las series son porcentajes de estudiantes por nivel',
  '10. Si una serie se llama "% Alumnos que cumplen umbral"'
]) {
  assert.ok(sistema.includes(regla), `debe conservar: ${regla.slice(0, 50)}`);
}
console.log('✅ Reglas 1,2,3,4,6,7,8,9,10 conservadas tal cual\n');

// ── Regla 5 reemplazada ─────────────────────────────────────────────────────
assert.ok(sistema.includes('No afirmes causas. Si sugieres una explicación, preséntala como "Hipótesis a revisar"'));
assert.ok(!sistema.includes('No uses frases como "probablemente"'), 'la regla 5 antigua ya no está');
console.log('✅ Regla 5 nueva (Hipótesis a revisar) presente, antigua ausente\n');

// ── Reglas nuevas 11-17 ─────────────────────────────────────────────────────
for (const frag of [
  '11. analysis_text: máximo 140 palabras',
  'y, solo si hay algo destacable, una frase sobre lo que va bien',
  '12. recommendations: entre 2 y 4',
  '[Corto plazo|Mediano plazo] Acción — Motivo (con cifra) — Responsable sugerido — Cómo verificar',
  '13. Elige las acciones SOLO de este catálogo',
  'reevaluación dirigida',
  '14. Si hay datos "No disponible" o evaluaciones pendientes, la primera recomendación es completar esas evaluaciones',
  '15. Ajusta el enfoque al rol',
  'Comité Curricular (RA, indicadores, umbral y secuencia de contenidos)',
  '16. Estudiantes solo por su alias',
  '17. alerts: máximo 3, una línea cada una'
]) {
  assert.ok(sistema.includes(frag), `falta en prompt: ${frag.slice(0, 60)}`);
}
console.log('✅ Reglas 11-17 presentes\n');

// ── Ejemplo few-shot actualizado ────────────────────────────────────────────
assert.ok(sistema.includes('Ejemplo de entrada:'));
assert.ok(sistema.includes('Ejemplo de salida:'));
assert.ok(sistema.includes('"rol":"Jefe de Carrera"'), 'el ejemplo incluye rol');
assert.ok(sistema.includes('[Corto plazo] Completar evaluaciones pendientes'), 'la salida de ejemplo usa el formato nuevo');
console.log('✅ Ejemplo few-shot actualizado\n');

// ── Instrucciones por tipo de gráfico ───────────────────────────────────────
const casos = [
  ['radar', 'Tipo de gráfico: radar'],
  ['barras', 'Tipo de gráfico: barras'],
  ['burbujas', 'Tipo de gráfico: burbujas'],
  ['lineas', 'ejes vienen invertidos'],
  ['evolucion', 'ejes vienen invertidos'],
  ['tramos', 'porcentajes de estudiantes por nivel'],
  ['desconocido', null]
];
for (const [tipo, esperado] of casos) {
  const s = await capturarSistema({ chart: chartSimple, context: {}, tipoGrafico: tipo });
  if (esperado) {
    assert.ok(s.includes(esperado), `${tipo}: falta "${esperado}"`);
  } else {
    assert.ok(!s.includes('Instrucciones para este tipo de gráfico'), 'tipo desconocido: sin bloque extra');
  }
}
console.log('✅ Bloque por tipo presente para radar/barras/burbujas/lineas/evolucion/tramos; ausente si desconocido\n');

// Heatmap: menciona vista competencias vs RA
const hmComp = await capturarSistema({
  chart: { ...chartSimple, extra: { vista: 'competencias', items: { competencias: ['CD1'], filas: [] } } },
  context: {}, tipoGrafico: 'heatmap'
});
assert.ok(hmComp.includes('mapa de calor') && hmComp.includes('competencias'), 'heatmap vista competencias');
assert.ok(hmComp.includes('casosCriticos') && hmComp.includes('bajoUmbralPorColumna') && hmComp.includes('columnasMasDebiles'));
assert.ok(hmComp.includes('como máximo 3 estudiantes'), 'heatmap: máx 3 estudiantes');
assert.ok(hmComp.includes('No listes los promedios de todos los estudiantes'), 'heatmap: no listar promedios');
assert.ok(hmComp.includes('cuántos estudiantes están bajo el umbral en cada una'), 'heatmap: conteo por columna');
const hmRa = await capturarSistema({
  chart: { ...chartSimple, extra: { vista: 'ra', items: { competencias: ['RA1'], filas: [] } } },
  context: {}, tipoGrafico: 'heatmap'
});
assert.ok(hmRa.includes('resultados de aprendizaje (RA)'), 'heatmap vista RA');
console.log('✅ Heatmap: instrucciones usan computed y distinguen vista competencias/RA\n');

console.log('PROMPT V9 APROBADO: reglas nuevas, bloque por tipo y ejemplo actualizado.');
