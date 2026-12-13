// ===============================
// Tendencias por serie en lineas/evolucion (|delta|<=2 => estable)
// ===============================
const assert = require('assert');
const { computeMetrics } = require('../metrics.service');

console.log('Ejecutando: tendencias en gráficos de períodos...\n');

const m = computeMetrics({
  chart: {
    x: { values: ['S1', 'S2', 'S3', 'S4'] },
    series: [
      { name: 'CD1', values: [80, 78, 60, 90] },   // mejora +10, mayor caída en S3 (-18)
      { name: 'CD2', values: [70, 71, 69, 70] },   // estable (|delta|<=2)
      { name: 'CD3', values: [85, 75, 70, 60] }    // empeora -25
    ]
  },
  tipoGrafico: 'lineas',
  umbral: 75
});
assert.ok(Array.isArray(m.tendencias), 'lineas debe emitir tendencias');
assert.strictEqual(m.tendencias.length, 3);

const cd1 = m.tendencias.find(t => t.serie === 'CD1');
assert.strictEqual(cd1.primerValor, 80);
assert.strictEqual(cd1.ultimoValor, 90);
assert.strictEqual(cd1.delta, 10);
assert.strictEqual(cd1.tendencia, 'mejora');
assert.deepStrictEqual(cd1.mayorCaida, { periodo: 'S3', delta: -18 }, 'caída 78->60 en S3 (mayor que 60->90? no, solo negativas)');

const cd2 = m.tendencias.find(t => t.serie === 'CD2');
assert.strictEqual(cd2.delta, 0);
assert.strictEqual(cd2.tendencia, 'estable');
assert.deepStrictEqual(cd2.mayorCaida, { periodo: 'S3', delta: -2 },
  'caída menor entre períodos consecutivos (71->69)');

const cd3 = m.tendencias.find(t => t.serie === 'CD3');
assert.strictEqual(cd3.delta, -25);
assert.strictEqual(cd3.tendencia, 'empeora');
assert.deepStrictEqual(cd3.mayorCaida, { periodo: 'S2', delta: -10 });
console.log('✅ mejora/estable/empeora y mayorCaida por serie\n');

// Nulls ignorados; serie con <2 datos no se reporta
const m2 = computeMetrics({
  chart: {
    x: { values: ['E1', 'E2', 'E3'] },
    series: [
      { name: 'CD1', values: [null, 50, 80] },
      { name: 'CD2', values: [null, 40, null] }   // solo 1 dato => omitida
    ]
  },
  tipoGrafico: 'evolucion',
  umbral: 60
});
assert.strictEqual(m2.tendencias.length, 1);
assert.strictEqual(m2.tendencias[0].serie, 'CD1');
assert.strictEqual(m2.tendencias[0].primerValor, 50);
assert.strictEqual(m2.tendencias[0].ultimoValor, 80);
assert.strictEqual(m2.tendencias[0].tendencia, 'mejora');
console.log('✅ Nulls ignorados; <2 datos => serie omitida\n');

// Borde del epsilon: delta exactamente 2 => estable; -2 => estable; 2.1 => mejora
const m3 = computeMetrics({
  chart: {
    x: { values: ['P1', 'P2'] },
    series: [
      { name: 'A', values: [50, 52] },   // delta +2 => estable
      { name: 'B', values: [50, 52.1] }, // delta +2.1 => mejora
      { name: 'C', values: [50, 48] }    // delta -2 => estable
    ]
  },
  tipoGrafico: 'lineas',
  umbral: 40
});
const porSerie = Object.fromEntries(m3.tendencias.map(t => [t.serie, t.tendencia]));
assert.strictEqual(porSerie.A, 'estable');
assert.strictEqual(porSerie.B, 'mejora');
assert.strictEqual(porSerie.C, 'estable');
console.log('✅ Borde |delta|=2: estable; >2: mejora/empeora\n');

// Otros tipos no emiten tendencias
const mx = computeMetrics({
  chart: { x: { values: ['CD1'] }, series: [{ name: 'Alumno', values: [70] }] },
  tipoGrafico: 'barras', umbral: 60
});
assert.ok(!('tendencias' in mx), 'barras no emite tendencias');
console.log('✅ Solo lineas/evolucion emiten tendencias\n');

console.log('TENDENCIAS APROBADAS: dirección, delta y mayorCaida deterministas.');
