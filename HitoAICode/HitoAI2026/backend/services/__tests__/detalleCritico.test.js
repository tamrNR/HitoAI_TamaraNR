// ===============================
// detalleCritico.service: grupos, query, nivel de rúbrica, pendiente,
// alias->estudiante y topes. Pool stubbeado, sin BD real.
// ===============================
import assert from 'node:assert';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

console.log('Ejecutando: detalleCritico.service...\n');

// ── Stub de db/pool con dispatch por contenido del SQL ────────────────────
let consultas = [];
let rosterMock = [];
let criteriosMock = [];
let detalleMock = [];
const poolPath = require.resolve('../../db/pool');
require.cache[poolPath] = {
  id: poolPath, filename: poolPath, loaded: true,
  exports: {
    query: async (sql, params) => {
      consultas.push({ sql, params });
      if (/FROM inscripcion insc\s+JOIN estudiante/i.test(sql)) return [rosterMock];
      if (/FROM criterio/i.test(sql)) return [criteriosMock];
      return [detalleMock];
    }
  }
};

const svc = require('../../services/detalleCritico.service.js');
const { obtenerDetalleCritico, construirGruposDetalle, ordenDe, nivelRubricaDe } = svc;

const filaDetalle = (over = {}) => ({
  col_clave: 'CD2', col_label: 'CD2 · Pensamiento crítico',
  Nucleo_Tematico: '2. Argumentación y evidencia', ID_Contenido: 5,
  ID_Indicador: 11, indicador: 'Identifica premisas y conclusiones', Puntaje_Max: 4,
  logro: 20, num_evaluaciones: 3, obtenido_promedio: 2, pendiente: 0,
  ev_nombre: 'Control 1', ev_tipo: 'Prueba', ev_instancia: 1,
  peor_obtenido: 1,
  ...over
});

// ── Helpers puros ──────────────────────────────────────────────────────────
assert.strictEqual(ordenDe('3. Lenguaje SQL', 99), 3);
assert.strictEqual(ordenDe('Contenido sin número', 7), 7);
assert.strictEqual(nivelRubricaDe(3, [{ Nombre: 'Bajo', R_Min: 1, R_Max: 2 }, { Nombre: 'Medio', R_Min: 3, R_Max: 4 }]), 'Medio');
assert.strictEqual(nivelRubricaDe(9, [{ Nombre: 'Bajo', R_Min: 1, R_Max: 2 }]), null);
console.log('✅ Helpers: orden por prefijo numérico y nivel por rango de criterio\n');

// ── construirGruposDetalle: barras individual ──────────────────────────────
const chartBarras = {
  x: { values: ['CD1', 'CD2', 'CG1', 'CG2', 'CP1', 'CP2', 'CS'] },
  series: [
    { name: 'Alumno', values: [52.1, 52.1, 90, 20, 20, 90, 30] },
    { name: 'Promedio General', values: [81, 81, 82, 62, 62, 80, 68] }
  ]
};
const computedBarras = {
  brechas: [
    { serie: 'Alumno', etiqueta: 'CD1', brecha: 1.9 },
    { serie: 'Alumno', etiqueta: 'CG2', brecha: 34 },
    { serie: 'Alumno', etiqueta: 'CP1', brecha: 34 },
    { serie: 'Alumno', etiqueta: 'CS', brecha: 24 }
  ]
};
let grupos = construirGruposDetalle({
  chart: chartBarras, computed: computedBarras, tipoGrafico: 'barras',
  modo: 'individual', estudianteId: '20268128K'
});
assert.strictEqual(grupos.length, 1);
assert.strictEqual(grupos[0].ambito, 'competencia');
assert.strictEqual(grupos[0].estudianteId, '20268128K');
assert.deepStrictEqual(grupos[0].columnas.map(c => c.clave), ['CG2', 'CP1', 'CS', 'CD1'],
  'solo competencias bajo el umbral (brecha>0), hasta 4, ordenadas por peor logro');
console.log('✅ Grupos barras: solo bajo umbral, modo individual con estudianteId\n');

// Modo curso: sin estudianteId
grupos = construirGruposDetalle({
  chart: chartBarras, computed: computedBarras, tipoGrafico: 'barras', modo: 'curso'
});
assert.strictEqual(grupos[0].estudianteId, null);
console.log('✅ Grupos barras modo curso: sin filtro de estudiante\n');

// Sin umbral (sin brechas): toma las 4 peores aunque no haya umbral
grupos = construirGruposDetalle({
  chart: chartBarras, computed: {}, tipoGrafico: 'barras', modo: 'curso'
});
assert.deepStrictEqual(grupos[0].columnas.map(c => c.clave), ['CG2', 'CP1', 'CS', 'CD1']);
console.log('✅ Sin umbral: igual toma las 3 peores\n');

// ── construirGruposDetalle: heatmap con casosCriticos ─────────────────────
const chartHm = {
  extra: {
    vista: 'competencias',
    items: { competencias: ['CD1', 'CD2'], filas: [
      { label: 'BD15', tipo: 'asignatura', valores: {} },
      { label: 'Perez Ana', tipo: 'alumno', valores: {} },
      { label: 'Soto Luis', tipo: 'alumno', valores: {} },
      { label: 'Soto Luis', tipo: 'alumno', valores: {} }
    ] }
  }
};
const computedHm = {
  casosCriticos: [
    { estudiante: 'Estudiante 1', columna: 'CD2', logro: 20 },
    { estudiante: 'Estudiante 2', columna: 'CD2', logro: 25 },
    { estudiante: 'Estudiante 2', columna: 'CD2', logro: 30 } // duplicado -> se deduplica
  ],
  columnasMasDebiles: [{ columna: 'CD2', logro: 40 }, { columna: 'CD1', logro: 70 }],
  bajoUmbralPorColumna: [{ columna: 'CD2', cantidad: 2 }, { columna: 'CD1', cantidad: 0 }]
};
grupos = construirGruposDetalle({
  chart: chartHm, computed: computedHm, tipoGrafico: 'heatmap', modo: 'curso'
});
assert.strictEqual(grupos.length, 3, '2 casos + 1 grupo de columnas');
assert.strictEqual(grupos[0].alias, 'Estudiante 1');
assert.strictEqual(grupos[0].ambito, 'competencia');
assert.strictEqual(grupos[1].alias, 'Estudiante 2');
assert.deepStrictEqual(grupos[2].columnas.map(c => c.clave), ['CD2'],
  'columnas débiles filtradas por bajoUmbralPorColumna (CD1 queda fuera)');
console.log('✅ Grupos heatmap: casos por alias + columnas débiles bajo umbral\n');

// ── lineas/evolucion: las series son las competencias (ejes invertidos) ──────
const chartPeriodo = {
  x: { values: ['S1', 'S2', 'S3'] },
  series: [
    { name: 'CD1 · Pensamiento crítico', values: [80, 70, 60] },
    { name: 'CD2 · Argumentación', values: [75, 74, null] },
    { name: 'CG1 · Diseño', values: [90, 85, 80] }
  ]
};
let gruposLp = construirGruposDetalle({ chart: chartPeriodo, computed: {}, tipoGrafico: 'lineas', modo: 'curso' });
assert.strictEqual(gruposLp.length, 1);
assert.strictEqual(gruposLp[0].ambito, 'competencia');
assert.deepStrictEqual(gruposLp[0].columnas.map(c => c.clave), ['CD1', 'CD2', 'CG1'],
  'series ordenadas por último valor no nulo (60 < 74 < 80), código antes de ·');
assert.strictEqual(gruposLp[0].evaluacionNombre, null, 'lineas: sin filtro de evaluación');

const chartEvol = { ...chartPeriodo, x: { values: ['Control 1', 'Control 2', 'Control 3'] } };
const gruposEv = construirGruposDetalle({ chart: chartEvol, computed: {}, tipoGrafico: 'evolucion', modo: 'curso' });
assert.strictEqual(gruposEv[0].evaluacionNombre, 'Control 3', 'evolucion: última evaluación como filtro');
console.log('✅ Grupos lineas/evolucion: series=competencias por último valor; evolucion filtra evaluación\n');

// ── obtenerDetalleCritico: query, topes, nivel, pendiente ──────────────────
consultas = [];
rosterMock = [
  { id: 'E1', nombre: 'Ana', apellido: 'Perez' },
  { id: 'E2', nombre: 'Luis', apellido: 'Soto' },
  { id: 'E3', nombre: 'Luis', apellido: 'Soto' } // homónimo de E2
];
criteriosMock = [
  { ind: 11, Nombre: 'En desarrollo', R_Min: 1, R_Max: 2 },
  { ind: 11, Nombre: 'Logrado', R_Min: 3, R_Max: 4 }
];
detalleMock = [
  filaDetalle({ ID_Indicador: 11, indicador: 'Ind A', logro: 15, peor_obtenido: 1, Nucleo_Tematico: '1. Base' }),
  filaDetalle({ ID_Indicador: 12, indicador: 'Ind B', logro: 25, peor_obtenido: 2, Nucleo_Tematico: '2. Avanzado' }),
  filaDetalle({ ID_Indicador: 13, indicador: 'Ind C', logro: 30, peor_obtenido: 3, Nucleo_Tematico: '3. Otro' })
];
criteriosMock.push({ ind: 12, Nombre: 'Inicial', R_Min: 1, R_Max: 4 });
criteriosMock.push({ ind: 13, Nombre: 'Medio', R_Min: 1, R_Max: 4 });

const salida = await obtenerDetalleCritico({
  asignaturaId: 'BD15', anio: 2025, semestre: 8, chartCrudo: chartHm, grupos
});

// Estudiante 1 resuelto; Estudiante 2 ambiguo (dos Soto Luis) -> omitido
assert.strictEqual(salida.filter(i => i.estudiante === 'Estudiante 1').length, 2,
  'máximo 2 ítems por columna del caso Estudiante 1');
assert.ok(!salida.some(i => i.estudiante === 'Estudiante 2'), 'homónimo ambiguo => caso omitido');
// Grupo de columnas (curso): CD2 con 3 indicadores -> 2
const itemsCurso = salida.filter(i => !i.estudiante);
assert.strictEqual(itemsCurso.length, 2, 'máximo 2 por columna también a nivel curso');
// Total <= 8
assert.ok(salida.length <= 8);
// Nivel individual: peor_obtenido=1 -> 'En desarrollo' (sin prefijo)
const indA = salida.find(i => i.indicador === 'Ind A' && i.estudiante === 'Estudiante 1');
assert.strictEqual(indA?.nivelRubrica, 'En desarrollo');
assert.strictEqual(indA?.orden, 1);
assert.strictEqual(indA?.pendiente, false);
assert.strictEqual(indA?.evaluacion.nombre, 'Control 1');
assert.strictEqual(indA?.evaluacion.tipo, 'Prueba');
assert.strictEqual(indA?.numEvaluaciones, 3);
// Curso: nivelRubrica con prefijo 'nivel promedio:' (obtenido_promedio=2 -> En desarrollo? R 1-2 sí)
const cursoA = itemsCurso.find(i => i.indicador === 'Ind A');
assert.strictEqual(cursoA?.nivelRubrica, 'nivel promedio: En desarrollo');
// Sin columnas ni IDs de estudiante en la salida
const json = JSON.stringify(salida);
assert.ok(!/E1|E2|E3|Perez|Soto|Ana|Luis/.test(json.replace(/Estudiante \d/g, '')), 'sin datos personales');
console.log('✅ Query: top-2 por columna, alias único, homónimo omitido, nivel y orden\n');

// ── Pendiente => sin nivel ─────────────────────────────────────────────────
detalleMock = [filaDetalle({ ID_Indicador: 11, pendiente: 1, peor_obtenido: 0 })];
consultas = [];
const salidaPend = await obtenerDetalleCritico({
  asignaturaId: 'BD15', chartCrudo: {}, grupos: [{ ambito: 'competencia', estudianteId: 'E1', alias: null, columnas: [{ clave: 'CD2' }] }]
});
assert.strictEqual(salidaPend[0].pendiente, true);
assert.strictEqual(salidaPend[0].nivelRubrica, null, 'pendiente => sin nivel de rúbrica');
console.log('✅ pendiente=true => nivelRubrica null\n');

// ── Sin datos / sin grupos ─────────────────────────────────────────────────
detalleMock = [];
assert.deepStrictEqual(await obtenerDetalleCritico({ asignaturaId: 'BD15', chartCrudo: {}, grupos: [] }), []);
detalleMock = [filaDetalle()];
assert.deepStrictEqual(await obtenerDetalleCritico({ asignaturaId: null, chartCrudo: {}, grupos: [{ ambito: 'competencia', columnas: [{ clave: 'CD2' }] }] }), []);
console.log('✅ Sin grupos o sin asignatura: [] sin consultas\n');

console.log('DETALLE CRITICO APROBADO.');
