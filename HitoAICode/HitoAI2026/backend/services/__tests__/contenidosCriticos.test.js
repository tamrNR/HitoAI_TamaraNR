// ===============================
// contenidosCriticos.service: query, forma de salida y helpers puros
// ===============================
import assert from 'node:assert';
import { createRequire } from 'node:module';
import { buildFiltrosHash } from '../../utils/hash.util.js';

const require = createRequire(import.meta.url);

console.log('Ejecutando: contenidosCriticos.service...\n');

// ── Stub de db/pool ANTES de requerir el servicio ──────────────────────────
let ultimaQuery = null;
let filasMock = [];
const poolPath = require.resolve('../../db/pool');
require.cache[poolPath] = {
  id: poolPath, filename: poolPath, loaded: true,
  exports: {
    query: async (sql, params) => { ultimaQuery = { sql, params }; return [filasMock]; }
  }
};

const svc = require('../../services/contenidosCriticos.service.js');
const { obtenerContenidosCriticos, competenciasMasDebilesDeChart, codigoCompetencia } = svc;

// ── Sin competencias o sin asignatura: no consulta ─────────────────────────
ultimaQuery = null;
assert.deepStrictEqual(await obtenerContenidosCriticos({ asignaturaId: 'TIS800', competencias: [] }), []);
assert.deepStrictEqual(await obtenerContenidosCriticos({ asignaturaId: null, competencias: ['CG2'] }), []);
assert.strictEqual(ultimaQuery, null, 'no debe consultar sin competencias/asignatura');
console.log('✅ Sin competencias o sin asignatura: retorna [] sin consultar\n');

// ── Query: ROW_NUMBER top-2 por competencia, filtros parametrizados ────────
filasMock = [
  { competencia: 'CG2 · Pensamiento crítico', contenido: 'Núcleo A', indicador: 'Ind 1', logro: 20, rn: 1 },
  { competencia: 'CG2 · Pensamiento crítico', contenido: 'Núcleo B', indicador: 'Ind 2', logro: 33, rn: 2 }
];
const out = await obtenerContenidosCriticos({
  asignaturaId: 'BD15', anio: 2025, semestre: 8,
  competencias: ['CG2', 'CP1', 'CS'], estudianteId: '20260042K'
});
assert.ok(ultimaQuery.sql.includes('ROW_NUMBER()'), 'debe usar ROW_NUMBER()');
assert.ok(ultimaQuery.sql.includes('PARTITION BY c.ID_Competencia'), 'debe particionar por competencia');
assert.ok(ultimaQuery.sql.includes('rn <= 2'), 'máximo 2 por competencia');
assert.ok(ultimaQuery.sql.includes('Puntaje_Max > 0'), 'misma regla que las vistas');
assert.ok(!ultimaQuery.sql.includes('Apellido') && !/e\.Nombre|estudiante\.Nombre/.test(ultimaQuery.sql),
  'el SELECT no trae columnas de estudiante');
// params: asignatura, comps..., anio, semestre, estudianteId (orden de construcción)
assert.deepStrictEqual(ultimaQuery.params, ['BD15', 'CG2', 'CP1', 'CS', 2025, 8, '20260042K']);
assert.strictEqual(out.length, 2);
assert.deepStrictEqual(Object.keys(out[0]).sort(), ['competencia', 'contenido', 'indicador', 'logro']);
assert.ok(!('idEstudiante' in out[0]) && !('nombre' in out[0]), 'sin columnas de estudiante');
console.log('✅ Query top-2 por competencia con ROW_NUMBER y filtros correctos\n');

// ── Sin anio/semestre ni estudiante: filtros omitidos ─────────────────────
ultimaQuery = null;
await obtenerContenidosCriticos({ asignaturaId: 'BD15', competencias: ['CG2'] });
assert.deepStrictEqual(ultimaQuery.params, ['BD15', 'CG2']);
assert.ok(!ultimaQuery.sql.includes('estudiante_ID_Estudiante = ?'), 'sin filtro de estudiante');
console.log('✅ Filtros anio/semestre/estudiante opcionales\n');

// ── Descripción recortada a 150 chars ─────────────────────────────────────
filasMock = [{ competencia: 'CG2', contenido: 'N', indicador: 'x'.repeat(300), logro: 10 }];
const outLargo = await obtenerContenidosCriticos({ asignaturaId: 'BD15', competencias: ['CG2'] });
assert.strictEqual(outLargo[0].indicador.length, 150, 'indicador recortado a 150');
console.log('✅ Descripción de indicador recortada a 150 caracteres\n');

// ── Sin filas: [] ──────────────────────────────────────────────────────────
filasMock = [];
assert.deepStrictEqual(await obtenerContenidosCriticos({ asignaturaId: 'BD15', competencias: ['CG2'] }), []);
console.log('✅ Sin datos: retorna []\n');

// ── Helpers puros ──────────────────────────────────────────────────────────
assert.strictEqual(codigoCompetencia('CG2 · Pensamiento crítico'), 'CG2');
assert.strictEqual(codigoCompetencia('RA3'), 'RA3');

const chartBarras = {
  x: { values: ['CD1', 'CD2', 'CG1', 'CG2', 'CP1', 'CP2', 'CS'] },
  series: [
    { name: 'Alumno', values: [52, 52, 90, 20, 20, 90, 30] },
    { name: 'Promedio General', values: [80, 80, 82, 62, 62, 80, 68] }
  ]
};
assert.deepStrictEqual(competenciasMasDebilesDeChart(chartBarras), ['CG2', 'CP1', 'CS']);

// Serie '% Alumnos que cumplen umbral' no debe elegirse
const chartCumple = {
  x: { values: ['CD1', 'CD2'] },
  series: [
    { name: '% Alumnos que cumplen umbral', values: [90, 10] },
    { name: 'Promedio General', values: [80, 40] }
  ]
};
assert.deepStrictEqual(competenciasMasDebilesDeChart(chartCumple), ['CD2', 'CD1']);

// Heatmap usa columnasMasDebiles
const chartHm = { computed: { columnasMasDebiles: [{ columna: 'CG2 · X', logro: 55 }, { columna: 'CP1', logro: 58 }] } };
assert.deepStrictEqual(competenciasMasDebilesDeChart(chartHm), ['CG2', 'CP1']);

// Vista RA: no aplica
assert.deepStrictEqual(competenciasMasDebilesDeChart({ extra: { vista: 'ra' }, x: { values: ['RA3'] }, series: [{ values: [20] }] }), []);
console.log('✅ Helpers: extracción de códigos, top-3, heatmap y exclusión de vista RA\n');

// ── El hash cambia cuando cambia contenidosCriticos ───────────────────────
const base = { tipoGrafico: 'barras', context: { umbral: 60 }, chart: { x: { values: ['CD1'] }, series: [{ name: 'A', values: [50] }], computed: {} } };
const sinCc = buildFiltrosHash(base);
const conCc = buildFiltrosHash({
  ...base,
  chart: { ...base.chart, computed: { contenidosCriticos: [{ competencia: 'CD1', contenido: 'N', indicador: 'I', logro: 40 }] } }
});
assert.notStrictEqual(sinCc, conCc, 'contenidosCriticos debe cambiar el filtrosHash');
console.log('✅ filtrosHash cambia al incluir computed.contenidosCriticos\n');

console.log('CONTENIDOS CRITICOS APROBADO.');
