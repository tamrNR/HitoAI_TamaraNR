// ===============================
// Criticidad determinista: bordes 10/20, sinBrecha y resumenCriticidad
// ===============================
const assert = require('assert');
const { computeMetrics } = require('../metrics.service');

console.log('Ejecutando: criticidad por brecha (bordes 10 y 20)...\n');

const chart = (valores) => ({
  x: { values: valores.map((_, i) => `CD${i + 1}`) },
  series: [{ name: 'Alumno', values: valores }]
});
// umbral 100 => brecha = 100 - logro
// brecha = umbral - logro; para probar bordes usamos umbral 100 y logros:
// brecha 20 => logro 80; brecha 19.9 => 80.1; brecha 10 => 90; brecha 9.9 => 90.1; brecha 0/-5 => 100/105
const m = computeMetrics({
  chart: chart([80, 80.1, 90, 90.1, 100, 105]),
  tipoGrafico: 'barras',
  umbral: 100
});
assert.deepStrictEqual(m.brechas.map(b => b.criticidad), [
  'critica',   // brecha 20  (>= 20)
  'moderada',  // brecha 19.9 (10 a <20)
  'moderada',  // brecha 10  (>= 10)
  'leve',      // brecha 9.9  (< 10)
  'sinBrecha', // brecha 0
  'sinBrecha'  // brecha -5
]);
console.log('✅ Bordes: 20=critica, 19.9=moderada, 10=moderada, 9.9=leve, 0/-5=sinBrecha\n');

// resumenCriticidad cuenta todas las brechas
assert.deepStrictEqual(m.resumenCriticidad, { critica: 1, moderada: 2, leve: 1, sinBrecha: 2 });
console.log('✅ resumenCriticidad: {critica:1, moderada:2, leve:1, sinBrecha:2}\n');

// Sin umbral => sin brechas ni criticidad
const sin = computeMetrics({ chart: chart([50]), tipoGrafico: 'barras' });
assert.ok(!sin.brechas?.length, 'sin umbral no hay brechas');
assert.ok(!('resumenCriticidad' in sin), 'sin umbral no hay resumenCriticidad');
console.log('✅ Sin umbral: sin criticidad\n');

// radar también etiqueta criticidad
const mr = computeMetrics({
  chart: { x: { values: ['CD1', 'CD2'] }, series: [{ name: 'Alumno', values: [60, 95] }] },
  tipoGrafico: 'radar', umbral: 80
});
assert.deepStrictEqual(mr.brechas.map(b => b.criticidad), ['critica', 'sinBrecha']);
assert.deepStrictEqual(mr.resumenCriticidad, { critica: 1, moderada: 0, leve: 0, sinBrecha: 1 });
console.log('✅ radar: criticidad por brecha + resumen\n');

console.log('CRITICIDAD APROBADA: escala backend, bordes exactos, sin inventar niveles.');
