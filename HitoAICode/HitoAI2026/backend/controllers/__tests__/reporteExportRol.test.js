// ===============================
// POST /api/reporte/exportar: context.rol viene del JWT en cada item del batch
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

// Stub de db/pool para contenidosCriticos.service
const poolPath = require.resolve('../../db/pool');
require.cache[poolPath] = {
  id: poolPath, filename: poolPath, loaded: true,
  exports: {
    query: async () => [[
      { competencia: 'CD1 · Pensamiento crítico', contenido: 'Núcleo X', indicador: 'Identifica premisas', logro: 40 }
    ]]
  }
};

const openai = require('../../services/openai.service.js');
let itemsEnviados = null;
openai.generarResumenCriticoBatch = async (items) => {
  itemsEnviados = items;
  return items.map(i => ({ id: i.id, critico: 'crítico de prueba', solucion: 'solución de prueba' }));
};

const repo = require('../../services/aiAnalisis.repository.js');
let insertParams = null;
repo.findByHash = async () => null;
repo.insertAnalisis = async (params) => { insertParams = params; return { id: 1 }; };

const { generarReporteAnalitica } = require('../reporteExport.controller.js');

console.log('Ejecutando: rol del contexto en exportación PDF...\n');

const req = {
  body: {
    charts: [
      {
        id: 'chart_tramos',
        tipoGrafico: 'tramos',
        chart: {
          chartTitle: 'Competencias del Perfil de Egreso',
          x: { labels: ['CD1'] },
          series: [
            { name: 'Satisfactorio %', data: [50] },
            { name: 'Suficiente %', data: [30] },
            { name: 'Deficiente %', data: [20] }
          ],
          extra: { filas: [], modoCurso: true }
        },
        context: {
          asignatura: 'TIS800',
          rol: 'Administrador',   // el cliente intenta suplantar el rol
          alumno: '__CURSO__',
          cohorte: '2024'
        }
      }
    ],
    meta: {}
  },
  user: { id: 9, rol: 'Jefe de Carrera', carreraId: 2, facultadId: null }
};

let respondido = false;
const res = {
  status: (code) => ({ json: (body) => { respondido = true; return body; } }),
  json: (body) => { respondido = true; return body; },
  setHeader: () => {},
  send: () => { respondido = true; }
};

await generarReporteAnalitica(req, res);

assert.ok(itemsEnviados, 'debió llamar al batch de OpenAI');
assert.strictEqual(itemsEnviados.length, 1);
const ctx = itemsEnviados[0].context;
assert.strictEqual(ctx.rol, 'Jefe de Carrera', 'rol debe venir de req.user, no del body');
assert.strictEqual(ctx.modo, 'curso', "alumno '__CURSO__' => modo curso en export");
assert.ok(!('alumno' in ctx), 'clave alumno eliminada');
assert.strictEqual(insertParams?.promptVersion, 'export_v2', 'promptVersion cache debe ser export_v2');
assert.strictEqual(insertParams?.resultadoJson?.critico, 'crítico de prueba');

// contenidosCriticos solo en el chart privado (OpenAI/caché), sanitizado
const cc = itemsEnviados[0].chart?.computed?.contenidosCriticos;
assert.ok(Array.isArray(cc) && cc.length === 1, 'chart privado debe llevar computed.contenidosCriticos');
assert.deepStrictEqual(Object.keys(cc[0]).sort(), ['competencia', 'contenido', 'indicador', 'logro']);
assert.ok(!JSON.stringify(cc).includes('20268128K'), 'sin datos de estudiante en computed');
console.log('✅ /exportar: context.rol = "Jefe de Carrera" desde el JWT; modo curso con __CURSO__; contenidosCriticos solo en chart privado; promptVersion export_v2\n');

console.log('ROL EN EXPORT APROBADO: cada item del batch lleva el rol autenticado y modo curso correcto.');
