// ===============================
// patronesHeatmap: problema de curso (>=50% con datos Y >=3) vs individual (>=2 celdas)
// ===============================
const assert = require('assert');
const { computeMetrics } = require('../metrics.service');

console.log('Ejecutando: patronesHeatmap (curso vs individual)...\n');

const conDatos = (l) => ({ estado: 'con_datos', logro: l });
const mkAlumno = (n, valores) => ({ label: `Estudiante ${n}`, tipo: 'alumno', valores });

function heatmapCon(nAlumnos, valoresPorAlumno, valoresCurso = {}) {
  const cols = Object.keys(valoresCurso);
  return {
    chartTitle: 'Heatmap',
    extra: {
      vista: 'competencias',
      items: {
        competencias: cols,
        filas: [
          { label: 'CURSO', tipo: 'asignatura', valores: Object.fromEntries(cols.map(c => [c, conDatos(valoresCurso[c])])) },
          ...Array.from({ length: nAlumnos }, (_, i) => mkAlumno(i + 1, valoresPorAlumno(i)))
        ]
      }
    }
  };
}

// Caso A — 4 alumnos, todos con datos en CD1 y CD2.
// CD1: 3 bajo de 4 (75% >= 50% y >=3) => problema de curso
// CD2: 2 bajo de 4 (50% pero <3) => NO es problema de curso (borde inferior)
// CD3: 2 bajo de 4 con datos... ajustamos: CD3 2/4 bajo => no
// Estudiante 1 y 2 tienen 2 celdas bajo cada uno => problema individual
const alumnosA = (i) => ({
  CD1: conDatos(i < 3 ? 40 : 80),   // E1,E2,E3 bajo; E4 sobre
  CD2: conDatos(i < 2 ? 40 : 80),   // E1,E2 bajo (2 de 4 = 50% pero <3)
  CD3: conDatos(i < 2 ? 40 : 80)    // E1,E2 bajo => 2 celdas cada uno = individual
});
const chartA = heatmapCon(4, alumnosA, { CD1: 50, CD2: 60, CD3: 60 });
const mA = computeMetrics({ chart: chartA, tipoGrafico: 'heatmap', umbral: 60 });
assert.deepStrictEqual(mA.patronesHeatmap.columnasProblemaCurso, ['CD1'],
  'solo CD1 cumple >=50% Y >=3 (CD2 tiene 50% pero solo 2 alumnos)');
assert.deepStrictEqual(mA.patronesHeatmap.estudiantesProblemaGeneral.sort(), ['Estudiante 1', 'Estudiante 2'],
  'E1 y E2 tienen 2 celdas bajo el umbral (CD2 y CD3)');
console.log('✅ Borde: 2 de 4 (50%) con <3 alumnos NO es problema de curso; 3 de 4 sí\n');

// Caso B — exactamente 3 alumnos con datos, 2 bajo (66% y >=3?) -> 2 < 3 NO
// y 3 de 3 bajo => SÍ
const alumnosB = (i) => ({ CD1: conDatos(i < 2 ? 40 : 80) });
const mB1 = computeMetrics({ chart: heatmapCon(3, alumnosB, { CD1: 60 }), tipoGrafico: 'heatmap', umbral: 60 });
assert.deepStrictEqual(mB1.patronesHeatmap.columnasProblemaCurso, [],
  '2 de 3 bajo: 66% pero <3 alumnos => no clasifica');
const alumnosB2 = (i) => ({ CD1: conDatos(40) });
const mB2 = computeMetrics({ chart: heatmapCon(3, alumnosB2, { CD1: 40 }), tipoGrafico: 'heatmap', umbral: 60 });
assert.deepStrictEqual(mB2.patronesHeatmap.columnasProblemaCurso, ['CD1'],
  '3 de 3 bajo => problema de curso');
console.log('✅ Borde 3 alumnos: 2/3 no clasifica, 3/3 sí\n');

// Caso C — sin umbral => no hay patronesHeatmap
const mC = computeMetrics({ chart: chartA, tipoGrafico: 'heatmap' });
assert.ok(!('patronesHeatmap' in mC), 'sin umbral no hay patronesHeatmap');
console.log('✅ Sin umbral: sin patrones\n');

// Caso D — alumno con una sola celda bajo NO es problema individual
const alumnosD = (i) => ({ CD1: conDatos(i === 0 ? 40 : 80), CD2: conDatos(80) });
const mD = computeMetrics({ chart: heatmapCon(4, alumnosD, { CD1: 70, CD2: 80 }), tipoGrafico: 'heatmap', umbral: 60 });
assert.deepStrictEqual(mD.patronesHeatmap.estudiantesProblemaGeneral, [],
  '1 celda bajo no es problema individual');
console.log('✅ Individual requiere >=2 celdas bajo el umbral\n');

console.log('PATRONES HEATMAP APROBADOS: curso (>=50% y >=3) vs individual (>=2 celdas).');
