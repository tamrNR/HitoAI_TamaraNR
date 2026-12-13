// ===============================
// POST /api/analisis/ia: context.rol viene del JWT (req.user), nunca del cliente
// ===============================
import assert from 'node:assert';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY || 'test-key';

// Stub de db/connection: evita conexión real a MySQL (aiAnalisis.repository la instancia)
const connectionPath = require.resolve('../../db/connection');
require.cache[connectionPath] = {
  id: connectionPath, filename: connectionPath, loaded: true,
  exports: {
    promise: () => ({ query: async () => [[]] }),
    query: (sql, params, cb) => {
      if (typeof params === 'function') { cb = params; }
      setImmediate(() => cb(null, [[]]));
    }
  }
};

// Parchear dependencias ANTES de requerir el controller (desestructura en carga)
const openai = require('../../services/openai.service.js');
let contextoEnviado = null;
let insertParams = null;
openai.generarAnalisisDesdeDatos = async ({ chart, context, tipoGrafico }) => {
  contextoEnviado = { context, tipoGrafico };
  return { analysis_text: 'ok', recommendations: [], alerts: [] };
};

const repo = require('../../services/aiAnalisis.repository.js');
repo.findByHash = async () => null;          // cache miss
repo.insertAnalisis = async (params) => { insertParams = params; return { id: 42 }; };
repo.updateError = async () => ({ affectedRows: 0 });
repo.findById = async () => null;

const { generarAnalisisIA } = require('../analisisIA.controller.js');

console.log('Ejecutando: rol del contexto IA desde req.user...\n');

const req = {
  body: {
    tipoGrafico: 'barras',
    chart: {
      x: { values: ['CD1'] },
      series: [{ name: 'Alumno', values: [50] }]
    },
    context: {
      asignatura: 'TIS800',
      rol: 'Administrador',   // el cliente intenta suplantar el rol
      alumno: '20268128K',
      alumnoNombre: 'Ana Pérez'
    }
  },
  user: { id: 7, rol: 'Decano', carreraId: null, facultadId: 3 }
};

let respuesta = null;
const res = {
  status: (code) => ({ json: (body) => { respuesta = { code, body }; return body; } }),
  json: (body) => { respuesta = { code: 200, body }; return body; }
};

await generarAnalisisIA(req, res);

assert.ok(respuesta, 'debió responder');
assert.strictEqual(respuesta.code, 200, `status 200, recibido ${respuesta.code}: ${JSON.stringify(respuesta.body)}`);
assert.ok(contextoEnviado, 'debió llamar a OpenAI (cache miss)');
assert.strictEqual(contextoEnviado.tipoGrafico, 'barras', 'tipoGrafico se propaga al service');
assert.strictEqual(contextoEnviado.context.rol, 'Decano', 'rol debe venir de req.user, no del body');
assert.strictEqual(contextoEnviado.context.modo, 'individual', 'alumno real => modo individual');
assert.ok(!('alumno' in contextoEnviado.context), 'datos del alumno eliminados');
assert.ok(!('alumnoNombre' in contextoEnviado.context), 'nombre del alumno eliminado');
assert.strictEqual(insertParams?.promptVersion, 'v10', 'promptVersion cache debe ser v10');
assert.strictEqual(insertParams?.model, process.env.OPENAI_MODEL || 'gpt-6.1-terra');
console.log('✅ /ia: context.rol = "Decano" desde el JWT; rol del cliente ignorado; promptVersion v10\n');

// Segundo caso: sin rol en JWT no se inventa uno
contextoEnviado = null;
await generarAnalisisIA({ ...req, user: { id: 8, rol: null, carreraId: null, facultadId: null } }, res);
assert.ok(contextoEnviado);
assert.ok(!('rol' in contextoEnviado.context) || contextoEnviado.context.rol == null, 'sin JWT.rol no se envía rol');
console.log('✅ /ia: sin rol en el token no se envía rol\n');

console.log('ROL EN /ia APROBADO: el contexto a OpenAI lleva el rol autenticado.');
