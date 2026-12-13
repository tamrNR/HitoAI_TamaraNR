// controllers/analisisIA.controller.js
const { generarAnalisisDesdeDatos } = require('../services/openai.service');
const { computeMetrics } = require('../services/metrics.service');
const { obtenerDetalleCritico, construirGruposDetalle } = require('../services/detalleCritico.service');
const { buildFiltrosHash } = require('../utils/hash.util');
const { findByHash, findById, insertAnalisis, updateError } = require('../services/aiAnalisis.repository');
const { sanitizarContexto } = require('../utils/sanitizarContexto');
const { sanitizarChart } = require('../utils/sanitizarChart');
const { obtenerScopeAsignatura, usuarioPuedeVerAsignatura, normalize } = require('../middleware/auth.middleware');

async function generarAnalisisIA(req, res) {
  try {
    const { chart, context } = req.body || {};

    if (
      !chart ||
      typeof chart !== 'object' ||
      !chart.x ||
      !chart.series ||
      !Array.isArray(chart.series) ||
      chart.series.length === 0
    ) {
      return res.status(400).json({
        analysis_text: 'Payload inválido. Se requiere "chart" con "x" y "series" (al menos 1).',
        recommendations: [],
        alerts: []
      });
    }

    if (!process.env.OPENAI_API_KEY) {
      console.error('❌ Error IA: 500 Falta configuración OPENAI_API_KEY');
      return res.status(500).json({
        analysis_text: 'Ocurrió un error al generar el análisis con IA.',
        recommendations: [],
        alerts: []
      });
    }

    // Inferir tipo de gráfico si no viene explícito
    let tipoGrafico = String(req.body?.tipoGrafico || '').trim();
    if (!tipoGrafico) {
      if (chart?.summary || chart?.extra) tipoGrafico = 'burbujas';
      else if (Array.isArray(chart?.series) && chart.series.length >= 2) tipoGrafico = 'barras';
      else tipoGrafico = 'barras';
    }

    const promptVersion = 'v12';

    // Eliminar datos personales del alumno antes de hash, OpenAI y ai_analisis.
    // El rol sale del JWT (req.user), nunca del cliente.
    const contextConRol = { ...(context || {}) };
    delete contextConRol.rol;
    if (req.user?.rol) contextConRol.rol = req.user.rol;
    const contextSanitizado = sanitizarContexto(contextConRol);
    const chartSanitizado = sanitizarChart(chart, tipoGrafico);

    // Enriquecer con métricas
    const metrics = computeMetrics({ chart: chartSanitizado, tipoGrafico, umbral: context?.umbral });
    const chartEnriched = { ...chartSanitizado, computed: metrics };

    // Detalle crítico por indicador (evaluación, rúbrica, pendiente, orden).
    // Solo datos curriculares: nunca columnas de estudiante. Si falla, se sigue.
    try {
      const grupos = construirGruposDetalle({
        chart,
        computed: chartEnriched.computed,
        tipoGrafico,
        modo: contextSanitizado.modo,
        estudianteId: contextSanitizado.modo === 'individual' ? context?.alumno : null
      });
      const detalleCritico = await obtenerDetalleCritico({
        asignaturaId: context?.asignatura ?? context?.asignaturaId,
        anio: context?.anio ?? context?.cohorte ?? context?.year,
        semestre: context?.semestre ?? context?.sem,
        chartCrudo: chart,
        grupos
      });
      if (detalleCritico.length) {
        chartEnriched.computed = { ...(chartEnriched.computed || {}), detalleCritico };
      }
    } catch (e) {
      console.warn('[AnalisisIA] detalleCritico no disponible:', e?.message || e);
    }

    // Sin ningún dato evaluado: no se llama a OpenAI (ahorra costo y evita texto inventado)
    const etiquetas = Array.isArray(chartSanitizado?.x?.values) ? chartSanitizado.x.values : [];
    const sinDatos = Array.isArray(metrics?.sinDatos) ? metrics.sinDatos : [];
    if (etiquetas.length > 0 && sinDatos.length >= etiquetas.length) {
      return res.json({
        analysis_id: null,
        analysis_text: 'No disponible: no hay evaluaciones suficientes para analizar.',
        recommendations: [],
        alerts: []
      });
    }

    // Hash estable de filtros (incluye el ámbito del usuario para no compartir caché entre roles/alcances)
    const alcance = {
      rol: req.user?.rol || null,
      carreraId: req.user?.carreraId ?? null,
      facultadId: req.user?.facultadId ?? null
    };
    const filtrosHash = buildFiltrosHash({
      tipoGrafico,
      context: contextSanitizado,
      chart: chartEnriched,
      promptVersion,
      alcance
    });
    console.log('[AnalisisIA] hash:', filtrosHash);

    // Intentar caché
    let cacheHit = false;
    try {
      const cached = await findByHash(tipoGrafico, filtrosHash);
      if (cached && cached.status === 'ok' && cached.resultado_json != null) {
        const parsed = (typeof cached.resultado_json === 'string')
          ? (() => { try { return JSON.parse(cached.resultado_json); } catch { return null; } })()
          : cached.resultado_json;
        if (parsed) {
          // Invalidar caché si contiene error
          const isError = String(parsed.analysis_text || cached.analysis_text || '').includes('Ocurrió un error al generar el análisis con IA.');
          if (isError) {
            console.log('[AnalisisIA] ⚠️ cache hit pero contiene error - ignorando caché');
            cacheHit = false;
          } else {
            console.log('[AnalisisIA] ✅ cache hit');
            cacheHit = true;
            return res.json({
              analysis_id: cached.id,
              analysis_text: String(parsed.analysis_text || cached.analysis_text || ''),
              recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : [],
              alerts: Array.isArray(parsed.alerts) ? parsed.alerts : []
            });
          }
        }
      }
    } catch (e) {
      console.warn('[AnalisisIA] ⚠️ Error consultando caché:', e?.message || e);
    }

    // No hay caché => llamar OpenAI
    if (!cacheHit) {
      console.log('[AnalisisIA] ⛔ cache miss - llamando OpenAI');
    }
    const model = process.env.OPENAI_MODEL || 'gpt-6.1-terra';
    const result = await generarAnalisisDesdeDatos({ chart: chartEnriched, context: contextSanitizado, tipoGrafico });

    const normalized = {
      analysis_text: String(result?.analysis_text || ''),
      recommendations: Array.isArray(result?.recommendations) ? result.recommendations : [],
      alerts: Array.isArray(result?.alerts) ? result.alerts : []
    };

    // Guardar resultado
    let insertedId = null;
    try {
      const ins = await insertAnalisis({
        tipoGrafico,
        filtrosHash,
        contextJson: contextSanitizado,
        chartJson: chartEnriched,
        resultadoJson: normalized,
        analysisText: normalized.analysis_text,
        model,
        promptVersion,
        createdBy: req.user?.id || 'system'
      });
      insertedId = ins?.id || null;
    } catch (e) {
      console.error('[AnalisisIA] ❌ No se pudo insertar en ai_analisis:', e?.message || e, '| code:', e?.code || 'N/A');
    }

    return res.json({
      analysis_id: insertedId,
      ...normalized
    });
  } catch (err) {
    console.error('❌ Error IA:', err?.status, err?.message);
    console.error(err?.error || err);

    // Persistir error
    try {
      const body = req.body || {};
      const contextConRolErr = { ...(body.context || {}) };
      delete contextConRolErr.rol;
      if (req.user?.rol) contextConRolErr.rol = req.user.rol;
      const context = sanitizarContexto(contextConRolErr);
      let tipoGrafico = String(body?.tipoGrafico || '').trim();
      if (!tipoGrafico) {
        const chart = body.chart || {};
        if (chart?.summary || chart?.extra) tipoGrafico = 'burbujas';
        else if (Array.isArray(chart?.series) && chart.series.length >= 2) tipoGrafico = 'barras';
        else tipoGrafico = 'barras';
      }
      const promptVersion = 'v12';
      const chart = sanitizarChart(body.chart || {}, tipoGrafico);
      const metrics = computeMetrics({ chart, tipoGrafico, umbral: context.umbral });
      const chartEnriched = { ...chart, computed: metrics };
      const alcanceErr = {
        rol: req.user?.rol || null,
        carreraId: req.user?.carreraId ?? null,
        facultadId: req.user?.facultadId ?? null
      };
      const filtrosHash = buildFiltrosHash({ tipoGrafico, context, chart: chartEnriched, promptVersion, alcance: alcanceErr });
      await updateError({
        tipoGrafico,
        filtrosHash,
        model: process.env.OPENAI_MODEL || 'gpt-6.1-terra',
        promptVersion,
        errorMessage: err?.message || String(err),
        contextJson: context,
        chartJson: chartEnriched,
        createdBy: req.user?.id || 'system'
      });
    } catch (e) {
      console.warn('[AnalisisIA] ⚠️ No se pudo registrar error en ai_analisis:', e?.message || e);
    }

    return res.status(500).json({
      analysis_text: 'Ocurrió un error al generar el análisis con IA.',
      recommendations: [],
      alerts: []
    });
  }
}

async function obtenerAnalisisPorId(req, res) {
  try {
    const id = Number(req.params.id);
    if (!id || Number.isNaN(id)) {
      return res.status(400).json({ error: 'Parámetro id inválido' });
    }
    const row = await findById(id);
    if (!row) return res.status(404).json({ error: 'No encontrado' });

    // Scope: el análisis solo es legible si su asignatura pertenece al ámbito del usuario
    if (normalize(req.user?.rol) !== 'administrador') {
      let ctx = row.context_json;
      if (typeof ctx === 'string') { try { ctx = JSON.parse(ctx); } catch { ctx = null; } }
      const asignaturaId = ctx?.asignatura ?? ctx?.asignaturaId ?? null;
      if (!asignaturaId) {
        return res.status(403).json({ error: 'No autorizado: no se pudo verificar el ámbito del análisis' });
      }
      const asignatura = await obtenerScopeAsignatura(asignaturaId);
      if (!asignatura || !usuarioPuedeVerAsignatura(req.user, asignatura)) {
        return res.status(403).json({ error: 'No autorizado: el análisis no pertenece a tu ámbito' });
      }
    }

    const parseMaybe = (v) => {
      if (v == null) return null;
      if (typeof v === 'object') return v;
      try { return JSON.parse(v); } catch { return v; }
    };

    const payload = {
      id: row.id,
      tipo_grafico: row.tipo_grafico,
      filtros_hash: row.filtros_hash,
      status: row.status,
      context_json: parseMaybe(row.context_json),
      chart_json: parseMaybe(row.chart_json),
      resultado_json: parseMaybe(row.resultado_json),
      analysis_text: row.analysis_text || '',
      model: row.model,
      prompt_version: row.prompt_version,
      error_message: row.error_message || null,
      created_by: row.created_by,
      created_at: row.created_at,
      updated_at: row.updated_at
    };
    return res.json(payload);
  } catch (e) {
    console.error('❌ Error obtenerAnalisisPorId:', e?.message || e);
    return res.status(500).json({ error: 'Error al obtener análisis' });
  }
}

module.exports = {
  generarAnalisisIA,
  obtenerAnalisisPorId
};
