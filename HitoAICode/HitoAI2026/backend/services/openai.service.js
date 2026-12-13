// services/openai.service.js
const { sanitizarContexto } = require('../utils/sanitizarContexto');
const { sanitizarChart } = require('../utils/sanitizarChart');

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

// Prompt v9: análisis decisional por rol, límites de extensión y catálogo de
// acciones. Si se modifica, subir promptVersion en analisisIA.controller.js
// para invalidar el caché de ai_analisis.
const PROMPT_ANALISIS_V9 = [
  'Eres un asistente de apoyo a la decisión curricular. Redactas, en español claro, un análisis y recomendaciones para el rol indicado en context.rol, usando solo los datos entregados.',
  '',
  'Reglas obligatorias:',
  '1. Usa únicamente cifras que estén en chart.series o en chart.computed. No calcules ni estimes cifras nuevas.',
  '2. Cada hallazgo debe citar la competencia, su logro en % y, si existe, el umbral y la brecha con su valor.',
  '3. Si un dato es null o aparece en chart.computed.sinDatos, escribe "No disponible" para ese dato. Nunca lo reemplaces por 0 ni lo supongas.',
  '4. Si no hay umbral en los datos ni en context, no menciones ninguno.',
  '5. No afirmes causas. Si sugieres una explicación, preséntala como "Hipótesis a revisar", derivada solo de los datos (por ejemplo, pocas mediciones o evaluaciones pendientes).',
  '6. Solo si TODOS los valores de TODAS las series faltan (null), analysis_text debe ser "No disponible: no hay evaluaciones suficientes para analizar." y las listas deben ir vacías. Si una serie (por ejemplo, el alumno) no tiene datos pero otra sí, informa esa serie como "No disponible" y analiza la que tiene datos (por ejemplo, el promedio del curso).',
  '7. Si chart.computed.brechas existe, para cada brecha cita la cifra exacta: si es positiva escribe "N puntos bajo el umbral"; si es negativa (logro sobre el umbral) exprésala con el valor absoluto como "N puntos sobre el umbral". Indica siempre a qué serie y etiqueta pertenece (por ejemplo "Alumno – CD1: 42 puntos bajo el umbral"). No mezcles la brecha de una serie con la de otra. Nunca escribas la palabra "brecha" con un número negativo ni el signo menos. Escribe siempre el umbral con su unidad: "umbral 51 %". No repitas entre paréntesis la etiqueta completa de la competencia y el período cuando ya la citaste al inicio de la frase. Si el gráfico tiene una sola serie, no repitas su nombre en cada frase (por ejemplo, no escribas "Porcentaje de logro –" antes de cada competencia).',
  '8. Nunca calcules restas, diferencias ni brechas por tu cuenta: cita solo las cifras presentes en los datos o en chart.computed. Si chart.computed.brechas no existe, no cites brechas.',
  '9. En el gráfico de tramos las series son porcentajes de estudiantes por nivel (Satisfactorio, Suficiente, Deficiente), no logro: descríbelas sin compararlas con el umbral.',
  '10. Si una serie se llama "% Alumnos que cumplen umbral", es un porcentaje de estudiantes y no un logro: redáctalo como "el N % de los alumnos cumple el umbral", sin llamarlo logro ni compararlo con el umbral.',
  '11. analysis_text: máximo 140 palabras. Estructura: una frase con la situación general; los 2 o 3 hallazgos más importantes, del más crítico al menos crítico, cada uno con cifra y umbral; y, solo si hay algo destacable, una frase sobre lo que va bien. Sin relleno ni repeticiones.',
  '12. recommendations: entre 2 y 4, ordenadas por prioridad, máximo 35 palabras cada una. Formato: "[Corto plazo|Mediano plazo] Acción — Motivo (con cifra) — Responsable sugerido — Cómo verificar".',
  '13. Elige las acciones SOLO de este catálogo: reforzamiento focalizado; tutoría entre pares; retroalimentación individual; reevaluación dirigida; revisión de instrumentos o rúbricas; ajuste de la secuencia de contenidos; revisión del umbral; completar evaluaciones pendientes.',
  '14. Si hay datos "No disponible" o evaluaciones pendientes, la primera recomendación es completar esas evaluaciones antes de intervenir.',
  '15. Ajusta el enfoque al rol: Jefe de Carrera (acciones por asignatura y estudiantes); Comité Curricular (RA, indicadores, umbral y secuencia de contenidos); Decano (prioridades entre carreras y asignaturas); Administrador (visión general).',
  '16. Estudiantes solo por su alias. Recomienda acciones individuales solo para quienes aparecen en chart.computed; no menciones a nadie más.',
  '17. alerts: máximo 3, una línea cada una, solo riesgos de datos (muestra pequeña, pendientes) y casos críticos.',
  '',
  'Ejemplo de entrada:',
  '{"chart":{"x":{"values":["CD1","CD2"]},"series":[{"name":"Alumno","values":[72,null]}],"computed":{"sinDatos":["CD2"]}},"context":{"umbral":60,"rol":"Jefe de Carrera"}}',
  'Ejemplo de salida:',
  '{"analysis_text":"El desempeño es desigual: CD1 está sobre el umbral y CD2 no tiene datos. CD1: logro 72 %, 12 puntos sobre el umbral de 60 %. CD2: No disponible. Lo que va bien: CD1 supera el umbral sin brecha.","recommendations":["[Corto plazo] Completar evaluaciones pendientes — CD2 sin datos impide diagnosticar la competencia — Docente de la asignatura — Verificar que CD2 registre valor en el próximo corte","[Mediano plazo] Reforzamiento focalizado — CD2 es la única competencia sin medir — Jefe de Carrera — Comparar el nuevo porcentaje de logro"],"alerts":["CD2: No disponible, falta evaluar."]}'
].join('\n');

// Instrucciones específicas por tipo de gráfico, concatenadas al prompt base.
// 'lineas' y 'evolucion' invierten los ejes: X = período, cada serie = competencia.
function instruccionesPorTipo(tipGrafico, chart) {
  const clave = tipGrafico === 'radar_fase' ? 'radar' : tipGrafico;
  const vista = chart?.extra?.vista === 'ra' ? 'resultados de aprendizaje (RA)' : 'competencias';
  const textos = {
    radar: 'Tipo de gráfico: radar. El eje son competencias (o fases) y cada serie es un porcentaje de logro; compara la forma de las series, no solo promedios.',
    barras: 'Tipo de gráfico: barras. El eje son competencias; las series pueden ser Alumno, Promedio General o "% Alumnos que cumplen umbral" (esta última es porcentaje de estudiantes, no logro).',
    burbujas: 'Tipo de gráfico: burbujas. El eje son competencias; las series son "Logro (%)" y "Distancia al umbral (%)"; chart.computed trae top3Brechas, promedioLogro, minLogro y maxLogro, y chart.extra.cumpleUmbral indica qué competencias cumplen el umbral.',
    heatmap: `Tipo de gráfico: mapa de calor. Las filas son estudiantes (solo alias "Estudiante N" y una fila "asignatura" con el promedio del curso) y las columnas son ${vista} del desempeño individual por celda. Usa chart.computed.casosCriticos (peores combinaciones alumno×columna bajo el umbral), chart.computed.bajoUmbralPorColumna y chart.computed.columnasMasDebiles (las 3 columnas más débiles de la fila asignatura) para priorizar; si no existen, usa la fila asignatura y la serie de logro promedio. En el análisis menciona como máximo 3 estudiantes, los que aparecen en chart.computed.casosCriticos. No listes los promedios de todos los estudiantes. Destaca las columnas de chart.computed.columnasMasDebiles y cuántos estudiantes están bajo el umbral en cada una (bajoUmbralPorColumna).`,
    lineas: 'Tipo de gráfico: líneas. OJO: los ejes vienen invertidos respecto a los demás: el eje X son semestres y cada serie es una competencia; interpreta la evolución temporal por competencia.',
    evolucion: 'Tipo de gráfico: evolución por evaluación. OJO: los ejes vienen invertidos: el eje X son evaluaciones y cada serie es una competencia; interpreta el cambio entre evaluaciones por competencia.',
    tramos: 'Tipo de gráfico: tramos. Las series son porcentajes de estudiantes por nivel (Satisfactorio, Suficiente, Deficiente), no logro: describe la distribución sin compararla con el umbral (regla 9).'
  };
  const texto = textos[clave];
  return texto ? `\n\nInstrucciones para este tipo de gráfico:\n${texto}` : '';
}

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
            PROMPT_ANALISIS_V9 + instruccionesPorTipo(tipoGrafico, chart)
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

async function generarInsightsBatch(items) {
  const { default: OpenAI } = await import('openai');

  const client = new OpenAI({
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
            'Eres un asistente que entrega un insight breve y accionable por gráfico (máx 1 frase) en español. Usa SOLO los datos entregados. Los objetos chart incluyen métricas en chart.computed. Enfócate en el peor indicador (mínimo o mayor brecha).'
        },
        { role: 'user', content: JSON.stringify({ items: payload }) }
      ],
      text: {
        format: {
          type: 'json_schema',
          name: 'insights_batch',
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
                    insight: { type: 'string' }
                  },
                  required: ['id', 'insight']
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
    console.error('[OpenAI Service] Error (insights batch):', error?.status, error?.message);
    console.error(error?.error || error);
    return [];
  }
}

// Prompt export_v2: resumen crítico para el PDF. Extensión acotada
// (1 frase, ~25 palabras por campo) y acciones del mismo catálogo que el
// análisis en pantalla. Si se modifica, subir promptVersion en
// reporteExport.controller.js para invalidar el caché de ai_analisis.
const PROMPT_RESUMEN_CRITICO_V2 =
  'Eres un asistente que entrega, por cada gráfico, dos campos breves en español: máximo 1 frase y unas 25 palabras por campo. ' +
  '"critico": la competencia o el RA más débil, con su cifra y el umbral si existe. ' +
  '"solucion": una acción concreta del catálogo (reforzamiento focalizado; tutoría entre pares; retroalimentación individual; reevaluación dirigida; revisión de instrumentos o rúbricas; ajuste de la secuencia de contenidos; revisión del umbral; completar evaluaciones pendientes), vinculada al hallazgo y dirigida al rol de context.rol. ' +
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

module.exports = { generarAnalisisDesdeDatos, generarInsightsBatch, generarResumenCriticoBatch };
