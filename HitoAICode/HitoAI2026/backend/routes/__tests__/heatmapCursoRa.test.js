// Tests de GET /api/graficos/heatmap-curso-ra
// - Stub de db/connection (callback + promise) con datos fijos, sin tocar la BD real.
// - Auth real: JWT firmado con jwt.sign + auth.middleware + scopeAsignatura
//   (la query de scope se resuelve contra el stub de connection).
// Cubre: calculo por RA, RA multi-competencia, sin_evaluar/no_aplica,
// Obtenido=0 incluido en el promedio, ausencia de ID_Estudiante/RUT en la
// respuesta, anonimización previa a OpenAI (sanitizarChart) y scope por rol.

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-heatmap-ra';

const assert = require('assert');
const express = require('express');
const jwt = require('jsonwebtoken');
const request = require('supertest');

const connectionPath = require.resolve('../../db/connection');

// ---------------- Fixtures ----------------
const ASIGNATURAS = {
  TIS800: { ID_Asignatura: 'TIS800', carrera_ID_Carrera: 1, usuario_ID_Usuario: 'PROF1', facultad_ID_Facultad: 10 },
  OTRA99: { ID_Asignatura: 'OTRA99', carrera_ID_Carrera: 2, usuario_ID_Usuario: 'PROF2', facultad_ID_Facultad: 20 }
};

const RAS = [
  { id: 1, nombre: 'RA1 - Pensamiento computacional', competencias: 'C1 · Comp1 | C2 · Comp2' },
  { id: 2, nombre: 'RA2 - Trabajo en equipo', competencias: 'C1 · Comp1' },
  { id: 3, nombre: 'RA3 - Sin cobertura', competencias: null }
];
const COBERTURA = [{ ra: 1 }, { ra: 2 }]; // RA 3 no tiene indicadores en la asignatura
const ALUMNOS = [
  { id: '20268128K', nombre: 'Ana', apellido: 'Perez' },
  { id: '20111222K', nombre: 'Luis', apellido: 'Soto' }
];
const LOGROS = [
  { estudiante: '20268128K', ra: 1, logro: 80 },
  { estudiante: '20268128K', ra: 2, logro: 50 },
  { estudiante: '20111222K', ra: 1, logro: 0 } // Obtenido=0 cuenta como 0 -> con_datos
];
// Logro de la asignatura por RA: AVG pooled sobre TODAS las aplicacion
// (cada medicion cuenta una vez). RA1 = 55 difiere del promedio simple
// de alumnos ((80+0)/2 = 40) porque el alumno con mas aplicaciones pesa mas.
const CURSO_LOGROS = [
  { ra: 1, logro: 55 },
  { ra: 2, logro: 50 }
];

const SQL_LOG = [];

function dispatch(sql, params) {
  SQL_LOG.push(sql);
  if (/FROM asignatura a\s+JOIN carrera/i.test(sql)) {
    return ASIGNATURAS[params[0]] ? [ASIGNATURAS[params[0]]] : [];
  }
  if (/FROM ra\s+LEFT JOIN/i.test(sql)) return RAS;
  if (/FROM indicador ind\s+JOIN contenido/i.test(sql)) return COBERTURA;
  if (/FROM inscripcion insc\s+JOIN estudiante/i.test(sql)) return ALUMNOS;
  if (/FROM aplicacion ap/i.test(sql)) {
    return /GROUP BY\s+insc\.estudiante_ID_Estudiante/i.test(sql) ? LOGROS : CURSO_LOGROS;
  }
  return [];
}

require.cache[connectionPath] = {
  id: connectionPath, filename: connectionPath, loaded: true,
  exports: {
    query: (sql, params, cb) => {
      if (typeof params === 'function') { cb = params; params = []; }
      setImmediate(() => cb(null, dispatch(sql, params || [])));
    },
    promise: () => ({
      query: (sql, params) => Promise.resolve([dispatch(sql, params || [])])
    })
  }
};

const router = require('../../routes/graficos.routes');
const { sanitizarChart } = require('../../utils/sanitizarChart');

const app = express();
app.use('/api/graficos', router);

const SECRET = process.env.JWT_SECRET;
const token = (p) => 'Bearer ' + jwt.sign(p, SECRET);
const TOKENS = {
  admin:    token({ sub: 'A1', nombre: 'Admin', rol: 'Administrador', carreraId: null, facultadId: null }),
  decanoOk: token({ sub: 'D1', nombre: 'Decano10', rol: 'Decano', carreraId: null, facultadId: 10 }),
  decanoX:  token({ sub: 'D2', nombre: 'Decano20', rol: 'Decano', carreraId: null, facultadId: 20 }),
  jefeOk:   token({ sub: 'J1', nombre: 'Jefe1', rol: 'Jefe de Carrera', carreraId: 1, facultadId: null }),
  jefeX:    token({ sub: 'J2', nombre: 'Jefe2', rol: 'Jefe de Carrera', carreraId: 2, facultadId: null }),
  comiteX:  token({ sub: 'C1', nombre: 'Comite2', rol: 'Comité Curricular', carreraId: 2, facultadId: null })
};

const Q = { asignatura: 'TIS800', anio: 2025, semestre: 8 };
const get = (t) => request(app).get('/api/graficos/heatmap-curso-ra').query(Q).set('Authorization', t);

let passed = 0;
async function check(nombre, fn) {
  try { await fn(); passed++; console.log(`  ✅ ${nombre}`); }
  catch (e) { console.error(`  ❌ ${nombre}:`, e.message); process.exitCode = 1; }
}

(async () => {
  console.log('\n== heatmap-curso-ra: cálculo y estructura ==');

  let body;
  await check('admin -> 200 con estructura esperada', async () => {
    const res = await get(TOKENS.admin);
    assert.strictEqual(res.status, 200);
    body = res.body;
    assert.strictEqual(body.vista, 'ra');
    assert.strictEqual(body.asignatura, 'TIS800');
    assert.deepStrictEqual(body.competencias, ['1', '2', '3']);
    assert.strictEqual(body.columnas.length, 3);
    assert.strictEqual(body.filas.length, 3); // 1 asignatura + 2 alumnos
    assert.strictEqual(body.filas[0].tipo, 'asignatura');
    assert.strictEqual(body.filas[1].tipo, 'alumno');
    assert.strictEqual(body.filas[2].tipo, 'alumno');
  });

  await check('RA vinculado a varias competencias aparece una sola vez con sus competencias', async () => {
    const ra1 = body.columnas.find(c => c.id === 1);
    assert.ok(ra1, 'columna RA1 existe');
    assert.deepStrictEqual(ra1.competencias, ['C1 · Comp1', 'C2 · Comp2']);
    // RA2 solo una competencia
    const ra2 = body.columnas.find(c => c.id === 2);
    assert.deepStrictEqual(ra2.competencias, ['C1 · Comp1']);
  });

  await check('fila asignatura = promedio ponderado pooled por RA (no promedio de alumnos)', async () => {
    const filaAsig = body.filas[0];
    // RA1: pooled = 55 (ponderado; el promedio simple de alumnos seria 40)
    // RA2: solo hay mediciones de Ana -> 50 ; RA3: sin cobertura -> no_aplica
    assert.deepStrictEqual(filaAsig.valores['1'], { estado: 'con_datos', logro: 55 });
    assert.deepStrictEqual(filaAsig.valores['2'], { estado: 'con_datos', logro: 50 });
    assert.deepStrictEqual(filaAsig.valores['3'], { estado: 'no_aplica', logro: null });
  });

  await check('ponderado difiere del promedio simple cuando un alumno tiene mas aplicaciones', async () => {
    const filaAsig = body.filas[0];
    const promedioSimpleRa1 = (80 + 0) / 2; // media de las celdas de alumno
    assert.notStrictEqual(filaAsig.valores['1'].logro, promedioSimpleRa1);
    assert.strictEqual(filaAsig.valores['1'].logro, 55);
  });

  await check('alumno con datos: con_datos con su logro', async () => {
    const ana = body.filas[1]; // orden: apellido Perez antes que Soto
    assert.strictEqual(ana.label, 'Perez Ana');
    assert.deepStrictEqual(ana.valores['1'], { estado: 'con_datos', logro: 80 });
    assert.deepStrictEqual(ana.valores['2'], { estado: 'con_datos', logro: 50 });
    assert.deepStrictEqual(ana.valores['3'], { estado: 'no_aplica', logro: null });
  });

  await check('sin_evaluar cuando no hay aplicacion; Obtenido=0 cuenta como con_datos logro 0', async () => {
    const luis = body.filas[2];
    assert.strictEqual(luis.label, 'Soto Luis');
    assert.deepStrictEqual(luis.valores['1'], { estado: 'con_datos', logro: 0 });
    assert.deepStrictEqual(luis.valores['2'], { estado: 'sin_evaluar', logro: null });
    assert.deepStrictEqual(luis.valores['3'], { estado: 'no_aplica', logro: null });
  });

  await check('cohorte = Anio_Ingreso: alumnos y logros filtran por año de ingreso, no insc.Anio', async () => {
    const relevantes = SQL_LOG.filter(s => /inscripcion|estudiante|aplicacion/i.test(s));
    assert.ok(relevantes.length >= 3, 'debieron ejecutarse consultas de alumnos y logros');
    assert.ok(relevantes.some(s => /Anio_Ingreso/.test(s)), 'alguna query debe filtrar por Anio_Ingreso');
    assert.ok(!relevantes.some(s => /insc\.Anio\s*=\s*\?/.test(s)), 'ninguna query debe filtrar por insc.Anio');
    // Estado = 'Activo' en las consultas de inscripcion
    const conInscripcion = relevantes.filter(s => /inscripcion/i.test(s));
    assert.ok(conInscripcion.every(s => /Estado\s*=\s*'Activo'/.test(s)), 'toda consulta con inscripcion exige Estado Activo');
  });

  await check('la respuesta no expone ID_Estudiante ni RUT', async () => {
    const json = JSON.stringify(body);
    assert.ok(!json.includes('20268128K'), 'no debe incluir ID_Estudiante/RUT');
    assert.ok(!json.includes('20111222K'), 'no debe incluir ID_Estudiante/RUT');
  });

  await check('sanitizarChart anonimiza las filas de alumno del payload heatmap', async () => {
    // Replica del payload que arma an-especifico.generarAnalisisIA para heatmap
    const competencias = body.competencias;
    const resumen = body.filas.map((f) => {
      const vals = competencias.map((c) => f.valores?.[c]).filter((v) => v?.estado === 'con_datos');
      const promedio = vals.length ? vals.reduce((s, v) => s + Number(v.logro), 0) / vals.length : 0;
      return { label: f.label, tipo: f.tipo, logroPromedio: Math.round(promedio * 10) / 10 };
    });
    const chart = {
      x: { values: resumen.map((r) => r.label) },
      series: [{ name: 'Logro Promedio (%)', unit: '%', values: resumen.map((r) => r.logroPromedio) }],
      extra: { resumen }
    };
    const s = sanitizarChart(chart, 'heatmap');
    const labels = s.extra.resumen.map((r) => r.label);
    assert.deepStrictEqual(labels, ['TIS800', 'Estudiante 1', 'Estudiante 2']);
    assert.ok(!JSON.stringify(s).includes('Perez'), 'sin nombres reales hacia OpenAI');
    assert.ok(!JSON.stringify(s).includes('20268128K'), 'sin RUT hacia OpenAI');
  });

  console.log('\n== heatmap-curso-ra: scope por rol ==');

  await check('Decano de la misma facultad -> 200', async () => {
    const res = await get(TOKENS.decanoOk);
    assert.strictEqual(res.status, 200);
  });

  await check('Decano de otra facultad -> 403', async () => {
    const res = await get(TOKENS.decanoX);
    assert.strictEqual(res.status, 403);
  });

  await check('Jefe de carrera propia -> 200', async () => {
    const res = await get(TOKENS.jefeOk);
    assert.strictEqual(res.status, 200);
  });

  await check('Jefe de otra carrera -> 403', async () => {
    const res = await get(TOKENS.jefeX);
    assert.strictEqual(res.status, 403);
  });

  await check('Comité de otra carrera -> 403', async () => {
    const res = await get(TOKENS.comiteX);
    assert.strictEqual(res.status, 403);
  });

  await check('sin token -> 401', async () => {
    const res = await request(app).get('/api/graficos/heatmap-curso-ra').query(Q);
    assert.strictEqual(res.status, 401);
  });

  await check('faltan parámetros -> 400', async () => {
    const res = await request(app).get('/api/graficos/heatmap-curso-ra')
      .query({ asignatura: 'TIS800' }).set('Authorization', TOKENS.admin);
    assert.strictEqual(res.status, 400);
  });

  console.log(`\n== heatmapCursoRa.test.js: ${passed} checks OK ==\n`);
})();
