// Tests de utils/heatmapPayload.js: recorte del payload heatmap para OpenAI
import assert from 'node:assert';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { recortarHeatmapParaOpenAI, MAX_FILAS_ALUMNO } = require('../heatmapPayload.js');

console.log('Ejecutando: recorte de payload heatmap para OpenAI...\n');

const celda = (logro) => ({ estado: logro === null ? 'sin_evaluar' : 'con_datos', logro });

function makeChart(nAlumnos) {
  const filas = [
    { label: 'TIS800', tipo: 'asignatura', valores: { CD1: celda(55), CD2: celda(40) } }
  ];
  for (let i = 1; i <= nAlumnos; i++) {
    filas.push({
      label: `Estudiante ${i}`, tipo: 'alumno',
      valores: { CD1: celda(90 - i * 5), CD2: celda(30) }
    });
  }
  return {
    chartTitle: 'Mapa de Calor',
    x: { values: filas.map(f => f.label) },
    series: [{ name: 'Logro Promedio (%)', values: filas.map(() => 50) }],
    extra: {
      items: { competencias: ['CD1', 'CD2'], filas },
      resumen: filas.map(f => ({ label: f.label, tipo: f.tipo, logroPromedio: 50 }))
    }
  };
}

// Caso 1: con casosCriticos -> solo asignatura + alumnos críticos (máx 5)
{
  const chart = makeChart(12);
  const computed = { casosCriticos: [
    { estudiante: 'Estudiante 3', columna: 'CD1', logro: 75 },
    { estudiante: 'Estudiante 7', columna: 'CD2', logro: 30 },
    { estudiante: 'Estudiante 9', columna: 'CD1', logro: 45 }
  ] };
  const { chart: out, bytesAntes, bytesDespues } = recortarHeatmapParaOpenAI(chart, computed);
  const filas = out.extra.items.filas;
  assert.strictEqual(filas.length, 4, 'asignatura + 3 alumnos críticos');
  assert.strictEqual(filas[0].tipo, 'asignatura', 'fila de curso primero');
  const labels = filas.map(f => f.label);
  assert.ok(labels.includes('Estudiante 3') && labels.includes('Estudiante 7') && labels.includes('Estudiante 9'));
  assert.ok(!labels.includes('Estudiante 1'), 'alumno sin caso crítico fuera');
  assert.ok(bytesDespues < bytesAntes, 'el payload se reduce');
  // resumen filtrado por las mismas etiquetas
  assert.deepStrictEqual(out.extra.resumen.map(r => r.label).sort(), labels.slice().sort());
  console.log(`✅ con casosCriticos: ${bytesAntes} -> ${bytesDespues} bytes, ${filas.length} filas`);
}

// Caso 2: sin casosCriticos -> asignatura + top N por peor promedio
{
  const chart = makeChart(10);
  // Estudiante 10 tiene peor promedio (CD1=40, CD2=30 -> 35); Estudiante 1 el mejor
  const { chart: out } = recortarHeatmapParaOpenAI(chart, { casosCriticos: [] });
  const filas = out.extra.items.filas;
  assert.strictEqual(filas.length, 1 + MAX_FILAS_ALUMNO, 'asignatura + top N alumnos');
  assert.strictEqual(filas[0].tipo, 'asignatura');
  const labels = filas.map(f => f.label);
  assert.ok(labels.includes('Estudiante 10'), 'incluye al de peor promedio');
  assert.ok(!labels.includes('Estudiante 1'), 'excluye al de mejor promedio si hay N mejores... ');
  console.log(`✅ sin casosCriticos: ${filas.length} filas (asignatura + ${MAX_FILAS_ALUMNO} peores)`);
}

// Caso 3: chart sin items.filas -> devuelve igual
{
  const chart = { extra: { items: {} } };
  const { chart: out } = recortarHeatmapParaOpenAI(chart, {});
  assert.strictEqual(out, chart);
  console.log('✅ sin filas: devuelve el chart intacto');
}

// Caso 4: casosCriticos con más alumnos que el máximo -> cap
{
  const chart = makeChart(10);
  const computed = { casosCriticos: Array.from({ length: 8 }, (_, i) => ({
    estudiante: `Estudiante ${i + 1}`, columna: 'CD1', logro: 50 - i
  })) };
  const { chart: out } = recortarHeatmapParaOpenAI(chart, computed);
  const alumnos = out.extra.items.filas.filter(f => f.tipo === 'alumno');
  assert.strictEqual(alumnos.length, MAX_FILAS_ALUMNO, `máximo ${MAX_FILAS_ALUMNO} alumnos`);
  console.log(`✅ cap: ${alumnos.length} alumnos con 8 casos críticos`);
}

console.log('\nHEATMAP PAYLOAD APROBADO: recorte por casos críticos verificado.');
