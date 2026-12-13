// ===============================
// Métricas heatmap para IA: casos críticos, conteo por columna y columnas débiles
// ===============================
import assert from 'node:assert';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { computeMetrics } = require('../metrics.service.js');
const { sanitizarChart } = require('../../utils/sanitizarChart.js');

console.log('Ejecutando: métricas heatmap (casos críticos, bajo umbral, columnas débiles)...\n');

const conDatos = (logro) => ({ estado: 'con_datos', logro });
const sinDatos = { estado: 'sin_evaluar', logro: null };

// 12 alumnos para probar el tope de 10 casos críticos
const alumnos = Array.from({ length: 12 }, (_, i) => ({
  label: `Estudiante ${i + 1}`,
  tipo: 'alumno',
  valores: {
    CD1: conDatos(90 - i),        // Estudiante 1..12: 89..78 (todos sobre umbral 60)
    CD2: conDatos(50 - i % 3),    // varios bajo 60
    CD3: i === 0 ? sinDatos : conDatos(40 + i), // Estudiante 1 sin datos en CD3
    CD4: conDatos(30 + i)         // todos bajo 60
  }
}));

const chartHeatmap = {
  chartTitle: 'Mapa de Calor',
  extra: {
    vista: 'competencias',
    items: {
      competencias: ['CD1', 'CD2', 'CD3', 'CD4'],
      filas: [
        {
          label: 'TIS800', tipo: 'asignatura',
          valores: {
            CD1: conDatos(70), CD2: conDatos(45), CD3: conDatos(55), CD4: conDatos(65)
          }
        },
        ...alumnos
      ]
    }
  }
};

// ── Con umbral ──────────────────────────────────────────────────────────────
const m = computeMetrics({ chart: chartHeatmap, tipoGrafico: 'heatmap', umbral: 60 });

// (a) casosCriticos: solo alumnos, solo con_datos, solo logro < umbral, orden asc, máx 10
assert.ok(Array.isArray(m.casosCriticos), 'debe existir casosCriticos');
assert.ok(m.casosCriticos.length <= 10, 'máximo 10 casos críticos');
for (const c of m.casosCriticos) {
  assert.ok(c.logro < 60, `logro ${c.logro} debe ser < umbral`);
  assert.ok(c.estudiante.startsWith('Estudiante '), `etiqueta debe ser alias: ${c.estudiante}`);
  assert.ok(!/Ana|Luis|Pérez|Soto/i.test(c.estudiante), 'nunca nombres reales');
}
const logros = m.casosCriticos.map(c => c.logro);
assert.deepStrictEqual(logros, [...logros].sort((a, b) => a - b), 'ordenados por menor logro');
assert.ok(m.casosCriticos.every(c => c.estudiante !== 'TIS800'), 'la fila asignatura no es caso crítico');
assert.ok(m.casosCriticos.every(c => !(c.estudiante === 'Estudiante 1' && c.columna === 'CD3')),
  'celdas sin_evaluar no cuentan');
console.log(`✅ casosCriticos: ${m.casosCriticos.length} casos, alias "Estudiante N", ordenados\n`);

// (b) bajoUmbralPorColumna: una entrada por columna, cuenta solo alumnos con_datos < umbral
assert.ok(Array.isArray(m.bajoUmbralPorColumna));
assert.strictEqual(m.bajoUmbralPorColumna.length, 4);
const porCol = Object.fromEntries(m.bajoUmbralPorColumna.map(c => [c.columna, c.cantidad]));
assert.strictEqual(porCol.CD1, 0, 'CD1: todos los alumnos >= 60');
assert.strictEqual(porCol.CD4, 12, 'CD4: los 12 alumnos bajo 60');
assert.strictEqual(porCol.CD3, 11, 'CD3: Estudiante 1 sin datos, resto bajo 60 (40+i < 60 para i<=11? 40+11=51 <60 sí)');
console.log(`✅ bajoUmbralPorColumna: ${JSON.stringify(porCol)}\n`);

// (c) columnasMasDebiles: top 3 de la fila asignatura, ordenadas por logro asc
assert.ok(Array.isArray(m.columnasMasDebiles));
assert.strictEqual(m.columnasMasDebiles.length, 3);
assert.deepStrictEqual(m.columnasMasDebiles.map(c => c.columna), ['CD2', 'CD3', 'CD4']);
assert.deepStrictEqual(m.columnasMasDebiles.map(c => c.logro), [45, 55, 65]);
console.log('✅ columnasMasDebiles: CD2(45), CD3(55), CD4(65)\n');

// ── Sin umbral: no se calcula nada de esto ──────────────────────────────────
const mSin = computeMetrics({ chart: chartHeatmap, tipoGrafico: 'heatmap' });
for (const k of ['casosCriticos', 'bajoUmbralPorColumna', 'columnasMasDebiles']) {
  assert.ok(!(k in mSin), `sin umbral no debe existir ${k}`);
}
const mUmbralNull = computeMetrics({ chart: chartHeatmap, tipoGrafico: 'heatmap', umbral: null });
assert.ok(!('casosCriticos' in mUmbralNull), 'umbral null tampoco calcula');
console.log('✅ Sin umbral: ninguna métrica de casos críticos se calcula\n');

// ── Con nombres reales: sanitizarChart anonimiza antes de metrics ──────────
const chartConNombres = JSON.parse(JSON.stringify(chartHeatmap));
chartConNombres.extra.items.filas = chartConNombres.extra.items.filas.map((f, i) =>
  f.tipo === 'alumno' ? { ...f, label: `Nombre Real ${i}` } : f);
const san = sanitizarChart(chartConNombres, 'heatmap');
const mSan = computeMetrics({ chart: san, tipoGrafico: 'heatmap', umbral: 60 });
const texto = JSON.stringify(mSan.casosCriticos);
assert.ok(!texto.includes('Nombre Real'), 'casosCriticos no debe filtrar nombres reales');
assert.ok(mSan.casosCriticos.every(c => /^Estudiante \d+$/.test(c.estudiante)));
console.log('✅ Tras sanitizarChart: casosCriticos usa solo alias "Estudiante N"\n');

console.log('MÉTRICAS HEATMAP APROBADAS: casos críticos con alias, conteo por columna y columnas débiles; nada sin umbral.');
