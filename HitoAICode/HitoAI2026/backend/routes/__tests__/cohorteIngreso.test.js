// Tests del cambio "Cohorte = estudiante.Anio_Ingreso" (rama cohorte-ingreso)
// - Stub de db/connection y db/pool con datos fijos, sin tocar la BD real.
// - Auth real: JWT firmado con jwt.sign + auth.middleware.
// Cubre:
//   GET /inscripciones/alumnos-curso -> filtra por e.Anio_Ingreso (cohorte),
//     devuelve i.Anio/i.Semestre reales y dedup por inscripción más reciente.
//   GET /analitica/cohortes        -> años de Anio_Ingreso de inscritos activos.
//   GET /analitica/alumnos         -> mismo criterio de cohorte + dedup.
//   GET /graficos/heatmap-curso-ra -> Tamara (insc 2022, ingreso 2021) aparece
//     como fila con cohorte 2021 + semestre 3.

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-cohorte';

const assert = require('assert');
const express = require('express');
const jwt = require('jsonwebtoken');
const request = require('supertest');

const connectionPath = require.resolve('../../db/connection');
const poolPath = require.resolve('../../db/pool');

// ---------------- Fixtures ----------------
// Tamara: ingresó 2021, inscripción en ISW300 es de 2022, semestre 3.
const ASIGNATURA = { ID_Asignatura: 'ISW300', carrera_ID_Carrera: 1, usuario_ID_Usuario: 'PROF1', facultad_ID_Facultad: 10 };

const ALUMNO_TAMARA = {
  idInscripcion: 9, anio: 2022, semestre: 3,
  idEstudiante: '111111111', nombre: 'Tamara', apellido: 'NR'
};
// Repetidor: dos inscripciones activas (2022 y 2023); el stub devuelve la fila
// que el SQL ya deduplicó (la más reciente). La dedup en sí se verifica
// estructuralmente sobre el SQL emitido.
const ALUMNO_REPETIDOR = {
  idInscripcion: 15, anio: 2023, semestre: 3,
  idEstudiante: '222222222', nombre: 'Repetidor', apellido: 'Test'
};
const ALUMNOS_CURSO = [ALUMNO_TAMARA, ALUMNO_REPETIDOR];

const COHORTES = [{ id: 2021, nombre: 2021 }, { id: 2022, nombre: 2022 }];
const ALUMNOS_FILTRO = [{ id: '111111111', nombre: 'Tamara NR' }];

const RAS = [{ id: 1, nombre: 'RA1 - Pensamiento computacional', competencias: 'C1 · Comp1' }];
const COBERTURA = [{ ra: 1 }];
const ALUMNOS_HEATMAP = [{ id: '111111111', nombre: 'Tamara', apellido: 'NR' }];
const LOGROS_ALUMNO = [{ estudiante: '111111111', ra: 1, logro: 72 }];
const LOGROS_CURSO = [{ ra: 1, logro: 72 }];

const SQL_LOG = { connection: [], pool: [] };

function dispatchConnection(sql, params) {
  SQL_LOG.connection.push({ sql, params: params || [] });
  if (/FROM asignatura a\s+JOIN carrera/i.test(sql)) {
    return ASIGNATURA.ID_Asignatura === params[0] ? [ASIGNATURA] : [];
  }
  if (/FROM inscripcion i\s+JOIN estudiante/i.test(sql)) return ALUMNOS_CURSO;
  if (/FROM ra\s+LEFT JOIN/i.test(sql)) return RAS;
  if (/FROM indicador ind\s+JOIN contenido/i.test(sql)) return COBERTURA;
  if (/FROM inscripcion insc\s+JOIN estudiante/i.test(sql)) return ALUMNOS_HEATMAP;
  if (/FROM aplicacion ap/i.test(sql)) {
    return /GROUP BY\s+insc\.estudiante_ID_Estudiante/i.test(sql) ? LOGROS_ALUMNO : LOGROS_CURSO;
  }
  return [];
}

function dispatchPool(sql, params) {
  SQL_LOG.pool.push({ sql, params: params || [] });
  if (/FROM estudiante e\s+JOIN inscripcion/i.test(sql)) return COHORTES;
  if (/FROM inscripcion i\s+JOIN estudiante/i.test(sql)) return ALUMNOS_FILTRO;
  return [];
}

require.cache[connectionPath] = {
  id: connectionPath, filename: connectionPath, loaded: true,
  exports: {
    query: (sql, params, cb) => {
      if (typeof params === 'function') { cb = params; params = []; }
      setImmediate(() => cb(null, dispatchConnection(sql, params || [])));
    },
    promise: () => ({
      query: (sql, params) => Promise.resolve([dispatchConnection(sql, params || [])])
    })
  }
};

require.cache[poolPath] = {
  id: poolPath, filename: poolPath, loaded: true,
  exports: {
    query: (sql, params) => Promise.resolve([dispatchPool(sql, params || [])]),
    getConnection: async () => ({ query: async () => [[]], beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release: () => {} })
  }
};

const inscripcionRouter = require('../../routes/inscripcion.routes');
const graficosRouter = require('../../routes/graficos.routes');
const analiticaFiltrosRouter = require('../../routes/analitica-filtros.routes');

const app = express();
app.use('/api/inscripciones', inscripcionRouter);
app.use('/api/graficos', graficosRouter);
app.use('/api/analitica-filtros', analiticaFiltrosRouter);

const SECRET = process.env.JWT_SECRET;
const token = (p) => 'Bearer ' + jwt.sign(p, SECRET);
const ADMIN = token({ sub: 'A1', nombre: 'Admin', rol: 'Administrador', carreraId: null, facultadId: null });

let passed = 0;
async function check(nombre, fn) {
  try { await fn(); passed++; console.log(`  ✅ ${nombre}`); }
  catch (e) { console.error(`  ❌ ${nombre}:`, e.message); process.exitCode = 1; }
}

(async () => {
  console.log('\n== cohorte-ingreso: alumnos-curso ==');

  let res;
  await check('GET /inscripciones/alumnos-curso?asignatura=ISW300&anio=2021 -> Tamara aparece', async () => {
    res = await request(app)
      .get('/api/inscripciones/alumnos-curso')
      .query({ asignatura: 'ISW300', anio: 2021 })
      .set('Authorization', ADMIN);
    assert.strictEqual(res.status, 200);
    const tamara = res.body.find(a => a.idEstudiante === '111111111');
    assert.ok(tamara, 'Tamara debe aparecer con cohorte 2021');
    // Se devuelven el año y semestre REALES de la inscripción (2022, 3)
    assert.strictEqual(tamara.anio, 2022);
    assert.strictEqual(tamara.semestre, 3);
  });

  await check('alumnos-curso filtra por e.Anio_Ingreso y deduplica por inscripción más reciente', async () => {
    const q = SQL_LOG.connection.filter(e => /FROM inscripcion i\s+JOIN estudiante/i.test(e.sql)).pop();
    assert.ok(q, 'se ejecutó la consulta de alumnos-curso');
    assert.ok(/e\.Anio_Ingreso\s*=\s*\?/.test(q.sql), 'debe filtrar por Anio_Ingreso');
    assert.ok(!/i\.Anio\s*=\s*\?/.test(q.sql), 'no debe filtrar por i.Anio');
    assert.ok(/NOT EXISTS[\s\S]*i2\.Anio > i\.Anio/.test(q.sql), 'debe deduplicar por inscripción más reciente');
    assert.ok(/i\.Estado = 'Activo'/.test(q.sql), 'debe exigir Estado Activo');
    assert.strictEqual(q.params[0], 'ISW300');
    assert.strictEqual(q.params[1], '2021'); // cohorte = año de ingreso
  });

  await check('alumnos-curso sin anio -> devuelve todos los alumnos deduplicados', async () => {
    res = await request(app)
      .get('/api/inscripciones/alumnos-curso')
      .query({ asignatura: 'ISW300' })
      .set('Authorization', ADMIN);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.length, 2);
    const rep = res.body.find(a => a.idEstudiante === '222222222');
    assert.strictEqual(rep.anio, 2023, 'devuelve la inscripción más reciente (2023)');
  });

  console.log('\n== cohorte-ingreso: /analitica/cohortes y /analitica/alumnos ==');

  await check('GET /analitica/cohortes -> 200 con años de ingreso', async () => {
    res = await request(app).get('/api/analitica-filtros/cohortes').set('Authorization', ADMIN);
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.body, COHORTES);
    const q = SQL_LOG.pool.filter(e => /FROM estudiante/.test(e.sql)).pop();
    assert.ok(q, 'se ejecutó la consulta de cohortes');
    assert.ok(/e\.Anio_Ingreso/.test(q.sql), 'cohortes = Anio_Ingreso');
    assert.ok(/i\.Estado = 'Activo'/.test(q.sql), 'solo inscritos activos');
  });

  await check('GET /analitica/alumnos -> Tamara con cohorte 2021 + dedup', async () => {
    res = await request(app)
      .get('/api/analitica-filtros/alumnos')
      .query({ asignatura: 'ISW300', cohorte: 2021 })
      .set('Authorization', ADMIN);
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.body, ALUMNOS_FILTRO);
    const q = SQL_LOG.pool.filter(e => /FROM inscripcion i\s+JOIN estudiante/i.test(e.sql)).pop();
    assert.ok(q, 'se ejecutó la consulta de alumnos');
    assert.ok(/e\.Anio_Ingreso\s*=\s*\?/.test(q.sql), 'filtra por Anio_Ingreso');
    assert.ok(/NOT EXISTS[\s\S]*i2\.Anio > i\.Anio/.test(q.sql), 'dedup por inscripción más reciente');
    assert.ok(/i\.Estado = 'Activo'/.test(q.sql), 'Estado Activo');
  });

  console.log('\n== cohorte-ingreso: heatmap-curso-ra ==');

  await check('Tamara (insc 2022, ingreso 2021) aparece con cohorte 2021 + semestre 3', async () => {
    res = await request(app)
      .get('/api/graficos/heatmap-curso-ra')
      .query({ asignatura: 'ISW300', anio: 2021, semestre: 3 })
      .set('Authorization', ADMIN);
    assert.strictEqual(res.status, 200);
    const tamara = res.body.filas.find(f => f.label === 'NR Tamara');
    assert.ok(tamara, 'fila de Tamara presente');
    assert.strictEqual(tamara.tipo, 'alumno');
    assert.deepStrictEqual(tamara.valores['1'], { estado: 'con_datos', logro: 72 });
  });

  await check('heatmap-curso-ra: alumnos y logros filtran por Anio_Ingreso', async () => {
    // Solo las consultas del heatmap (alias insc / FROM aplicacion)
    const qs = SQL_LOG.connection.filter(e =>
      /FROM inscripcion insc|FROM aplicacion ap/i.test(e.sql));
    assert.ok(qs.length >= 3, 'consultas de alumnos y logros ejecutadas');
    assert.ok(qs.every(e => /Anio_Ingreso/.test(e.sql)), 'todas usan Anio_Ingreso');
    assert.ok(!qs.some(e => /insc\.Anio\s*=\s*\?/.test(e.sql)), 'ninguna usa insc.Anio');
    assert.ok(qs.every(e => /insc\.Estado\s*=\s*'Activo'/.test(e.sql)), 'Estado Activo');
  });

  console.log(`\n== cohorteIngreso.test.js: ${passed} checks OK ==\n`);
})();
