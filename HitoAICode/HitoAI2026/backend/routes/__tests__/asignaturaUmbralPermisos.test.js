// Test de permisos: PUT /api/asignatura/actualizar-umbral/:id
// - Comité Curricular -> 403 (nuevo ROLES_UMBRAL sin comité)
// - Jefe de Carrera y Administrador -> 200
// - PUT /actualizar/:id sigue permitiendo a Comité (ROLES_GESTION intacto)
// Stub de db/connection; auth real con JWT.

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-umbral';

const assert = require('assert');
const express = require('express');
const jwt = require('jsonwebtoken');
const request = require('supertest');

const connectionPath = require.resolve('../../db/connection');
const ASIGNATURA = { ID_Asignatura: 'ASG1', carrera_ID_Carrera: 1, usuario_ID_Usuario: 'PROF1', facultad_ID_Facultad: 10 };

require.cache[connectionPath] = {
  id: connectionPath, filename: connectionPath, loaded: true,
  exports: {
    query: (sql, params, cb) => {
      if (typeof params === 'function') { cb = params; params = []; }
      setImmediate(() => {
        if (/FROM asignatura a\s+JOIN carrera/i.test(sql)) {
          return cb(null, params[0] === 'ASG1' ? [ASIGNATURA] : []);
        }
        // UPDATE asignatura SET Umbral / actualización genérica -> ok
        return cb(null, { affectedRows: 1 });
      });
    },
    promise: () => ({
      query: (sql, params) => Promise.resolve(
        /FROM asignatura a\s+JOIN carrera/i.test(sql)
          ? [params[0] === 'ASG1' ? [ASIGNATURA] : []]
          : [[]]
      )
    })
  }
};

const router = require('../../routes/asignatura.routes');
const app = express();
app.use(express.json());
app.use('/api/asignatura', router);

const SECRET = process.env.JWT_SECRET;
const token = (p) => 'Bearer ' + jwt.sign(p, SECRET);
const COMITE = token({ sub: 'C1', nombre: 'Comite', rol: 'Comité Curricular', carreraId: 1, facultadId: 10 });
const JEFE = token({ sub: 'J1', nombre: 'Jefe', rol: 'Jefe de Carrera', carreraId: 1, facultadId: 10 });
const ADMIN = token({ sub: 'A1', nombre: 'Admin', rol: 'Administrador', carreraId: null, facultadId: null });

let passed = 0;
async function check(nombre, fn) {
  try { await fn(); passed++; console.log(`  ✅ ${nombre}`); }
  catch (e) { console.error(`  ❌ ${nombre}:`, e.message); process.exitCode = 1; }
}

(async () => {
  console.log('\n== permisos actualizar-umbral ==');

  let res;
  await check('Comité -> 403 en PUT /actualizar-umbral/ASG1', async () => {
    res = await request(app)
      .put('/api/asignatura/actualizar-umbral/ASG1')
      .set('Authorization', COMITE)
      .send({ Umbral: 65 });
    assert.strictEqual(res.status, 403);
    assert.ok(/No autorizado/i.test(res.body.error || res.body.message || ''));
  });

  await check('Jefe de Carrera -> 200 en PUT /actualizar-umbral/ASG1', async () => {
    res = await request(app)
      .put('/api/asignatura/actualizar-umbral/ASG1')
      .set('Authorization', JEFE)
      .send({ Umbral: 65 });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.message, 'Umbral actualizado');
  });

  await check('Administrador -> 200 en PUT /actualizar-umbral/ASG1', async () => {
    res = await request(app)
      .put('/api/asignatura/actualizar-umbral/ASG1')
      .set('Authorization', ADMIN)
      .send({ Umbral: 70 });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.message, 'Umbral actualizado');
  });

  await check('Comité -> PUT /actualizar/:id sigue permitido (ROLES_GESTION intacto)', async () => {
    res = await request(app)
      .put('/api/asignatura/actualizar/ASG1')
      .set('Authorization', COMITE)
      .send({ ID_Asignatura: 'ASG1', Nombre: 'Asignatura Uno', usuario_ID_Usuario: 'PROF1' });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.message, 'Asignatura actualizada');
  });

  await check('Comité -> GET /umbral/:id sigue siendo lectura permitida', async () => {
    res = await request(app)
      .get('/api/asignatura/umbral/ASG1')
      .set('Authorization', COMITE);
    assert.strictEqual(res.status, 200);
  });

  console.log(`\n${passed}/5 checks OK`);
})();
