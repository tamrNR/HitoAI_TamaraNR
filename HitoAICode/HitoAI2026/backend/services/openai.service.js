// services/openai.service.js
const { sanitizarContexto } = require('../utils/sanitizarContexto');
const { sanitizarChart } = require('../utils/sanitizarChart');
const PROMPT_BASE = require('../prompts/base');
const fichaPara = require('../prompts/fichas');

// Límites explícitos de la llamada a OpenAI.
// - timeout: 120 s por llamada (el SDK no tiene uno corto por defecto y una
//   respuesta de razonamiento + JSON puede tardar; acota el peor caso).
// - max_output_tokens: los modelos de razonamiento (gpt-5.x/gpt-6.x) cuentan
//   los tokens de razonamiento dentro de este tope. Con reasoning.effort 'low'
//   el razonamiento es breve y la salida JSON típica es < ~1.500 tokens
//   (análisis) o < ~3.000 (batch de ~7 gráficos), por lo que 4.000 / 8.000
//   dejan más del doble de holgura sin habilitar salidas desbocadas.
// - reasoning.effort 'low': las tareas son de formato/extracción sobre datos
//   ya calculados; no requieren razonamiento profundo.
const OPENAI_TIMEOUT_MS = 120_000;
const MAX_OUTPUT_TOKENS_ANALISIS = 4000;
const MAX_OUTPUT_TOKENS_BATCH = 8000;
const MODELO_POR_DEFECTO = 'gpt-6.1-terra';

function paramsRazonamiento(model) {
  return /^gpt-[56]/.test(String(model)) ? { reasoning: { effort: 'low' } } : {};
}

// Prompt base (9 secciones) en prompts/base.js + ficha por tipo en
// prompts/fichas/. Ensamblado con PROMPT_BASE + fichaPara(tipoGrafico, chart).
// promptVersion: v13 en controllers/analisisIA.controller.js.
async function generarAnalisisDesdeDatos({ chart, context, tipoGrafico }, clientOverride = null) {
  const { default: OpenAI } = await import('openai');

  const client = clientOverride || new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
    timeout: OPENAI_TIMEOUT_MS
  });

  const model = process.env.OPENAI_MODEL || MODELO_POR_DEFECTO;

  try {
    const resp = await client.responses.create({
      model,
      max_output_tokens: MAX_OUTPUT_TOKENS_ANALISIS,
      ...paramsRazonamiento(model),
      input: [
        {
          role: 'system',
          content:
            PROMPT_BASE + fichaPara(tipoGrafico, chart)
        },
        { role: 'user', content: JSON.stringify({ chart: sanitizarChart(chart), context: sanitizarContexto(context || {}) }) }
      ],
      text: {
        format: {
          type: 'json_schema',
          name: 'teacher_chart_analysis',
          strict: true,
          schema: {
            type: 'object',
            additionalProperties: false,
            properties: {
              analysis_text: { type: 'string' },
              recommendations: { type: 'array', items: { type: 'string' } },
              alerts: { type: 'array', items: { type: 'string' } }
            },
            required: ['analysis_text', 'recommendations', 'alerts']
          }
        }
      }
    });

    const raw = resp?.output_text || '';
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return {
        analysis_text: raw || 'No se pudo generar un análisis válido.',
        recommendations: [],
        alerts: []
      };
    }

    return {
      analysis_text: parsed?.analysis_text ?? '',
      recommendations: Array.isArray(parsed?.recommendations) ? parsed.recommendations : [],
      alerts: Array.isArray(parsed?.alerts) ? parsed.alerts : []
    };
  } catch (error) {
    console.error('[OpenAI Service] Error:', error?.status, error?.message);
    console.error(error?.error || error);
    return {
      analysis_text: 'Ocurrió un error al generar el análisis con IA.',
      recommendations: [],
      alerts: []
    };
  }
}

// Prompt export_v3: resumen crítico para el PDF. Extensión acotada
// (1 frase, ~25 palabras por campo) y acciones del mismo catálogo que el
// análisis en pantalla. Usa chart.computed.criticidad para elegir el hallazgo
// y chart.computed.tendencias en gráficos de períodos. Si se modifica, subir
// promptVersion en reporteExport.controller.js para invalidar ai_analisis.
const PROMPT_RESUMEN_CRITICO_V2 =
  'Eres un asistente que entrega, por cada gráfico, dos campos breves en español: máximo 1 frase y unas 25 palabras por campo. ' +
  '"critico": la competencia, RA o caso más débil según chart.computed.criticidad (o la mayor brecha bajo el umbral si no existe), con su cifra y el umbral si existe. ' +
  '"solucion": una acción concreta del catálogo (reforzamiento focalizado; tutoría entre pares; retroalimentación individual; reevaluación dirigida; revisión de instrumentos o rúbricas; ajuste de la secuencia de contenidos; revisión del umbral; completar evaluaciones pendientes), vinculada al hallazgo y dirigida al rol de context.rol; en gráficos de períodos (líneas, evolución) puedes citar la tendencia de chart.computed.tendencias. ' +
  'Usa SOLO los datos entregados: no inventes cifras ni escribas causas como si fueran hechos. Los objetos chart incluyen métricas en chart.computed. ' +
  'Si todos los datos están sin información, "critico" debe decir "No disponible: sin evaluaciones suficientes" y "solucion" "Completar las evaluaciones pendientes".';

async function generarResumenCriticoBatch(items, clientOverride = null) {
  const { default: OpenAI } = await import('openai');

  const client = clientOverride || new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
    timeout: OPENAI_TIMEOUT_MS
  });

  const model = process.env.OPENAI_MODEL || MODELO_POR_DEFECTO;

  const payload = items.map(({ id, chart, context }) => ({ id, chart: sanitizarChart(chart), context: sanitizarContexto(context || {}) }));

  try {
    const resp = await client.responses.create({
      model,
      max_output_tokens: MAX_OUTPUT_TOKENS_BATCH,
      ...paramsRazonamiento(model),
      input: [
        {
          role: 'system',
          content:
            PROMPT_RESUMEN_CRITICO_V2
        },
        { role: 'user', content: JSON.stringify({ items: payload }) }
      ],
      text: {
        format: {
          type: 'json_schema',
          name: 'resumen_critico_batch',
          strict: true,
          schema: {
            type: 'object',
            additionalProperties: false,
            properties: {
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  properties: {
                    id: { type: 'string' },
                    critico: { type: 'string' },
                    solucion: { type: 'string' }
                  },
                  required: ['id', 'critico', 'solucion']
                }
              }
            },
            required: ['items']
          }
        }
      }
    });

    const raw = resp?.output_text || '{}';
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed?.items) ? parsed.items : [];
    } catch {
      return [];
    }
  } catch (error) {
    console.error('[OpenAI Service] Error (resumen crítico batch):', error?.status, error?.message);
    console.error(error?.error || error);
    return [];
  }
}

module.exports = { generarAnalisisDesdeDatos, generarResumenCriticoBatch };
