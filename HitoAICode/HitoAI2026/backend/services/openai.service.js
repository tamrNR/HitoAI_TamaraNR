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
    console.log('[OpenAI] usage análisis:', JSON.stringify(resp?.usage || {}));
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

// Prompt export_v5: resumen por gráfico para el PDF. Cada item lleva su
// tipoGrafico y una ficha corta para que el modelo sepa qué gráfico es.
// Salida: por gráfico {critico, solucion, interpretacion}. Usa
// chart.computed.criticidad para elegir el hallazgo, chart.computed.tendencias
// en períodos y computed.casosCriticos/patronesHeatmap en heatmap.
// Si se modifica, subir promptVersion en reporteExport.controller.js
// para invalidar ai_analisis.
const PROMPT_RESUMEN_CRITICO_V4 =
  'Eres un asistente que entrega un resumen de un informe con varios gráficos de analítica curricular, en español. ' +
  'Devuelves "items": un objeto por gráfico con tres campos. ' +
  '"critico": la competencia, RA o caso más débil según chart.computed.criticidad (o la mayor brecha bajo el umbral si no existe), con su cifra y el umbral si existe; máximo 1 frase y unas 25 palabras. ' +
  '"solucion": una acción concreta del catálogo (reforzamiento focalizado; tutoría entre pares; retroalimentación individual; reevaluación dirigida; revisión de instrumentos o rúbricas; ajuste de la secuencia de contenidos; revisión del umbral; completar evaluaciones pendientes), vinculada al hallazgo y dirigida al rol de context.rol; en gráficos de períodos (líneas, evolución) puedes citar la tendencia de chart.computed.tendencias; máximo 1 frase y unas 25 palabras. ' +
  '"interpretacion": un párrafo de ~50-60 palabras propio de cada gráfico que explique qué muestra ese gráfico para esta asignatura o alumno y qué se debe observar, usando solo cifras presentes en chart, chart.x, chart.series o chart.computed (especialmente brechas, tendencias, casosCriticos, patronesHeatmap y resumenCriticidad según el tipoGrafico); debe ser distinta de las interpretaciones de los demás gráficos y mencionar el tipo de gráfico. ' +
  'Cada item incluye "tipoGrafico" y "ficha" con el enfoque de ese gráfico: respétalos. En tramos las series son porcentajes de estudiantes por nivel, no logro: no los compares con el umbral. ' +
  'Usa SOLO los datos entregados: no inventes cifras, no calcules restas ni diferencias, escribe las cifras con coma decimal y no afirmes causas como si fueran hechos (usa "hipótesis a revisar" si sugieres una explicación). Los objetos chart incluyen métricas en chart.computed. ' +
  'Si todos los datos de un gráfico están sin información, "critico" debe decir "No disponible: sin evaluaciones suficientes", "solucion" "Completar las evaluaciones pendientes" e "interpretacion" debe indicar que no hay datos suficientes para interpretar ese gráfico.';

// Ficha corta por tipoGrafico para el batch del PDF (el modelo no recibe las
// fichas completas de prompts/fichas porque están redactadas para el análisis
// en pantalla (analysis_text/recommendations), no para este resumen).
const FICHAS_RESUMEN = {
  radar: 'Radar: el eje son competencias y cada serie es un % de logro; interpreta el perfil (parejo o desigual) y las brechas vs umbral de chart.computed.brechas.',
  radar_fase: 'Radar por fases: igual que radar pero el eje son fases del perfil de egreso.',
  barras: 'Barras: compara Alumno vs Promedio General por competencia; "% Alumnos que cumplen umbral" es % de estudiantes, no logro. Usa computed.comparisons y brechas.',
  burbujas: 'Burbujas: eje = competencias; series "Logro (%)" y "Distancia al umbral (%)". Usa computed.top3Brechas, promedioLogro, minLogro, maxLogro, extra.cumpleUmbral y extra.pesoCurricular.',
  heatmap: 'Mapa de calor: filas = estudiantes (alias "Estudiante N") y fila "asignatura" con el promedio del curso; columnas = competencias o RA. Usa computed.casosCriticos, bajoUmbralPorColumna, columnasMasDebiles y patronesHeatmap; distingue problema de curso de problema individual.',
  lineas: 'Líneas: ejes invertidos, el eje X son semestres y cada serie es una competencia. Usa computed.tendencias (dirección y delta por competencia) y mayorCaida; una celda vacía es "no medida", no pendiente.',
  evolucion: 'Evolución por evaluación: ejes invertidos, el eje X son evaluaciones y cada serie es una competencia. Usa computed.tendencias y mayorCaida; una celda vacía es "no medida", no pendiente.',
  tramos: 'Tramos: las series son % de estudiantes por nivel (Satisfactorio, Suficiente, Deficiente), no logro ni umbral; describe la distribución.'
};

async function generarResumenCriticoBatch(items, clientOverride = null) {
  const { default: OpenAI } = await import('openai');

  const client = clientOverride || new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
    timeout: OPENAI_TIMEOUT_MS
  });

  const model = process.env.OPENAI_MODEL || MODELO_POR_DEFECTO;

  const payload = items.map(({ id, tipoGrafico, chart, context }) => ({
    id,
    tipoGrafico: String(tipoGrafico || ''),
    titulo: chart?.chartTitle || '',
    ficha: FICHAS_RESUMEN[String(tipoGrafico)] || '',
    chart: sanitizarChart(chart),
    context: sanitizarContexto(context || {})
  }));

  try {
    const resp = await client.responses.create({
      model,
      max_output_tokens: MAX_OUTPUT_TOKENS_BATCH,
      ...paramsRazonamiento(model),
      input: [
        {
          role: 'system',
          content:
            PROMPT_RESUMEN_CRITICO_V4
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
                    solucion: { type: 'string' },
                    interpretacion: { type: 'string' }
                  },
                  required: ['id', 'critico', 'solucion', 'interpretacion']
                }
              }
            },
            required: ['items']
          }
        }
      }
    });

    const usage = resp?.usage || null;
    if (usage) console.log('[OpenAI] usage batch:', JSON.stringify(usage));

    const raw = resp?.output_text || '{}';
    try {
      const parsed = JSON.parse(raw);
      return {
        items: Array.isArray(parsed?.items) ? parsed.items : [],
        usage
      };
    } catch {
      return { items: [], usage };
    }
  } catch (error) {
    console.error('[OpenAI Service] Error (resumen crítico batch):', error?.status, error?.message);
    console.error(error?.error || error);
    return { items: [], usage: null };
  }
}

module.exports = { generarAnalisisDesdeDatos, generarResumenCriticoBatch };
