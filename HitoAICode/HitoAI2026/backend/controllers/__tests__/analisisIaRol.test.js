// ===============================
// POST /api/analisis/ia: context.rol viene del JWT (req.user), nunca del cliente.
// Además: computed.contenidosCriticos llega a OpenAI sanitizado y el análisis
// continúa aunque la consulta de contenidos falle.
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

// Stub de db/pool para contenidosCriticos.service (pool.promise())
const poolPath = require.resolve('../../db/pool');
let poolParams = null;
let poolDebeFallar = false;
require.cache[poolPath] = {
  id: poolPath, filename: poolPath, loaded: true,
  exports: {
    query: async (sql, params) => {
      if (poolDebeFallar) throw new Error('DB no disponible (test)');
      poolParams = params;
      return [[
        { competencia: 'CD1 · Pensamiento crítico', contenido: 'Núcleo X', indicador: 'Identifica premisas', logro: 40 }
      ]];
    }
  }
};

// Parchear dependencias ANTES de requerir el controller (desestructura en carga)
const openai = require('../../services/openai.service.js');
let contextoEnviado = null;
let insertParams = null;
openai.generarAnalisisDesdeDatos = async ({ chart, context, tipoGrafico }) => {
  contextoEnviado = { chart, context, tipoGrafico };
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
      alumnoNombre: 'Ana Pérez',
      cohorte: '2020',
      semestre: '1'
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
assert.strictEqual(insertParams?.promptVersion, 'v11', 'promptVersion cache debe ser v11');
assert.strictEqual(insertParams?.model, process.env.OPENAI_MODEL || 'gpt-6.1-terra');

// contenidosCriticos llegó al chart de OpenAI, sanitizado y con el ID resuelto server-side
const cc = contextoEnviado.chart?.computed?.contenidosCriticos;
assert.ok(Array.isArray(cc) && cc.length === 1, 'computed.contenidosCriticos debe llegar a OpenAI');
assert.deepStrictEqual(Object.keys(cc[0]).sort(), ['competencia', 'contenido', 'indicador', 'logro']);
assert.ok(!('estudiante' in cc[0]) && !('id' in cc[0]), 'sin IDs ni datos de estudiante en computed');
assert.ok(poolParams.includes('20268128K'), 'el ID de estudiante se resolvió server-side para la query');
assert.ok(!JSON.stringify(cc).includes('20268128K'), 'el ID de estudiante NO viaja en computed');
console.log('✅ /ia: context.rol = "Decano" desde el JWT; contenidosCriticos sanitizado; promptVersion v11\n');

// Segundo caso: sin rol en JWT no se inventa uno
contextoEnviado = null;
await generarAnalisisIA({ ...req, user: { id: 8, rol: null, carreraId: null, facultadId: null } }, res);
assert.ok(contextoEnviado);
assert.ok(!('rol' in contextoEnviado.context) || contextoEnviado.context.rol == null, 'sin JWT.rol no se envía rol');
console.log('✅ /ia: sin rol en el token no se envía rol\n');

// Tercer caso: la consulta de contenidosCriticos falla -> el análisis continúa
poolDebeFallar = true;
respuesta = null;
await generarAnalisisIA(req, res);
assert.strictEqual(respuesta?.code, 200, 'debe responder 200 aunque contenidosCriticos falle');
assert.ok(contextoEnviado, 'debe llamar a OpenAI igualmente');
assert.ok(!contextoEnviado.chart?.computed?.contenidosCriticos, 'sin contenidosCriticos si la query falla');
poolDebeFallar = false;
console.log('✅ /ia: si contenidosCriticos falla, el análisis continúa sin él\n');

console.log('ROL EN /ia APROBADO: contexto con rol autenticado, contenidosCriticos sanitizado y tolerancia a fallos.');
