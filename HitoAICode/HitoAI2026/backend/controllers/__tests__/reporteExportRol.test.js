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

// Stub de db/pool para detalleCritico.service
const poolPath = require.resolve('../../db/pool');
require.cache[poolPath] = {
  id: poolPath, filename: poolPath, loaded: true,
  exports: {
    query: async (sql) => {
      if (/FROM criterio/i.test(sql)) {
        return [[{ ind: 11, Nombre: 'En desarrollo', R_Min: 1, R_Max: 2 }, { ind: 11, Nombre: 'Logrado', R_Min: 3, R_Max: 4 }]];
      }
      return [[
        {
          col_clave: 'CD1', col_label: 'CD1 · Pensamiento crítico',
          Nucleo_Tematico: '1. Argumentación', ID_Contenido: 3, ID_Indicador: 11,
          indicador: 'Identifica premisas', Puntaje_Max: 4,
          logro: 40, num_evaluaciones: 2, obtenido_promedio: 2, pendiente: 0,
          ev_nombre: 'Control 1', ev_tipo: 'Prueba', ev_instancia: 1, peor_obtenido: 1
        }
      ]];
    }
  }
};

const openai = require('../../services/openai.service.js');
let itemsEnviados = null;
openai.generarResumenCriticoBatch = async (items) => {
  itemsEnviados = items;
  return {
    items: items.map(i => ({ id: i.id, critico: 'crítico de prueba', solucion: 'solución de prueba', interpretacion: 'interpretación de prueba' })),
    usage: { input_tokens: 10, output_tokens: 5 }
  };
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
        id: 'chart_barras',
        tipoGrafico: 'barras',
        chart: {
          chartTitle: 'Barras: Alumno vs Promedio',
          x: { labels: ['CD1'] },
          series: [
            { name: 'Promedio General', data: [50] }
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
assert.strictEqual(itemsEnviados[0].tipoGrafico, 'barras', 'batch item lleva tipoGrafico');
const ctx = itemsEnviados[0].context;
assert.strictEqual(ctx.rol, 'Jefe de Carrera', 'rol debe venir de req.user, no del body');
assert.strictEqual(ctx.modo, 'curso', "alumno '__CURSO__' => modo curso en export");
assert.ok(!('alumno' in ctx), 'clave alumno eliminada');
assert.strictEqual(insertParams?.promptVersion, 'export_v5', 'promptVersion cache debe ser export_v5');
assert.strictEqual(insertParams?.resultadoJson?.critico, 'crítico de prueba');
assert.strictEqual(insertParams?.resultadoJson?.interpretacion, 'interpretación de prueba');
assert.ok(!('resumenGeneral' in (insertParams?.resultadoJson || {})), 'sin resumenGeneral en resultado_json');

// detalleCritico solo en el chart privado (OpenAI/caché), sanitizado
const dc = itemsEnviados[0].chart?.computed?.detalleCritico;
assert.ok(Array.isArray(dc) && dc.length === 1, 'chart privado debe llevar computed.detalleCritico');
assert.ok(dc[0].evaluacion && 'nivelRubrica' in dc[0] && 'orden' in dc[0], 'detalle completo');
assert.ok(!JSON.stringify(dc).includes('20268128K'), 'sin datos de estudiante en computed');
console.log('✅ /exportar: context.rol = "Jefe de Carrera" desde el JWT; modo curso con __CURSO__; detalleCritico solo en chart privado; promptVersion export_v5\n');

console.log('ROL EN EXPORT APROBADO: cada item del batch lleva el rol autenticado y modo curso correcto.');
