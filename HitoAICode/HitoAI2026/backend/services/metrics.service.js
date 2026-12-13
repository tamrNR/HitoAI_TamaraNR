// null / undefined / '' = dato faltante (NO es 0). Number(null) daría 0, por eso se descarta antes.
function toNum(v) {
  return (v === null || v === undefined || v === '') ? NaN : Number(v);
}

function safeAvg(arr = []) {
  const nums = (Array.isArray(arr) ? arr : []).map(toNum).filter(n => !Number.isNaN(n));
  if (!nums.length) return 0;
  return +(nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(2);
}

function seriesStats(series = []) {
  const vals = (Array.isArray(series) ? series : []).map(toNum).filter(n => !Number.isNaN(n));
  if (!vals.length) return { avg: 0, min: 0, max: 0 };
  const avg = +(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  return { avg, min, max };
}

function computeMetricsForXY(chart) {
  const xVals = Array.isArray(chart?.x?.values) ? chart.x.values : [];
  const series = Array.isArray(chart?.series) ? chart.series : [];

  const perSeries = series.map(s => ({
    name: s?.name || 'Serie',
    unit: s?.unit || '',
    stats: seriesStats(s?.values)
  }));

  let comparisons = undefined;
  if (series.length >= 2) {
    // Suponemos Alumno vs Promedio si hay 2 series
    const a = series[0]?.values || [];
    const b = series[1]?.values || [];
    const len = Math.min(a.length, b.length);
    const diffs = [];
    const gaps = [];
    for (let i = 0; i < len; i++) {
      const av = toNum(a[i]);
      const bv = toNum(b[i]);
      if (!Number.isNaN(av) && !Number.isNaN(bv)) {
        const d = +(av - bv).toFixed(2);
        diffs.push(d);
        gaps.push({ etiqueta: xVals[i], gap: d });
      }
    }
    const gapPromedio = safeAvg(diffs);
    const topNegativos = gaps
      .filter(g => typeof g.gap === 'number' && g.gap < 0)
      .sort((g1, g2) => g1.gap - g2.gap) // más negativo primero
      .slice(0, 3);
    comparisons = { gapPromedio, topGapsNegativos: topNegativos };
  }

  // Etiquetas sin dato en NINGUNA serie (null/undefined/''): la IA debe decir "No disponible"
  const sinDatos = xVals.filter((_, i) =>
    series.length > 0 && series.every(s => {
      const v = Array.isArray(s?.values) ? s.values[i] : undefined;
      return v === null || v === undefined || v === '';
    })
  );

  const out = { perSeries, comparisons };
  if (sinDatos.length) out.sinDatos = sinDatos;
  return out;
}

// Burbujas: agrega desde chart.summary (reporte) o extra.* cuando existan;
// y siempre calcula promedioLogro/min/max desde la serie "Logro" del payload
// de /analisis/ia (ignorando null). Sin fuente => las claves no existen.
function computeMetricsForBubbles(chart) {
  const extra = chart?.summary || chart?.extra || {};
  const resumen = Array.isArray(extra?.resumenPorCompetencia) ? extra.resumenPorCompetencia : null;
  const topBrechas = Array.isArray(extra?.topBrechas) ? extra.topBrechas : null;
  const out = {};

  if (topBrechas) {
    out.top3Brechas = [...topBrechas]
      .sort((a, b) => (Number(b?.brecha) || 0) - (Number(a?.brecha) || 0))
      .slice(0, 3);
  }
  if (extra?.totalEvaluaciones != null) {
    out.totalEvaluaciones = Number(extra.totalEvaluaciones) || 0;
  }
  if (resumen) {
    out.promedioLogro = safeAvg(resumen.map(r => Number(r?.logroPromedio)));
  }

  const series = Array.isArray(chart?.series) ? chart.series : [];
  const sLogro = series.find(s =>
    /logro/i.test(String(s?.name || '')) && !/distancia/i.test(String(s?.name || '')));
  if (sLogro) {
    const vals = (Array.isArray(sLogro.values) ? sLogro.values : (Array.isArray(sLogro.data) ? sLogro.data : []))
      .map(toNum).filter(n => !Number.isNaN(n));
    if (vals.length) {
      out.promedioLogro = +(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2);
      out.minLogro = Math.min(...vals);
      out.maxLogro = Math.max(...vals);
    }
  }
  return out;
}

// Brecha determinista vs umbral para los gráficos comparables con él.
// Cubiertos: radar, barras, lineas, evolucion (eje X = competencia/semestre/evaluación)
// y burbujas (eje de logro = serie "Logro"). Excluidos: heatmap (eje = personas)
// y tramos (series = distribución por tramo, no % de logro).
const TIPOS_CON_BRECHAS = new Set(['radar', 'barras', 'lineas', 'evolucion', 'burbujas', 'heatmap']);
// Barras modo curso envía '% Alumnos que cumplen umbral' (% de alumnos, no logro):
// solo estas series generan brecha vs umbral.
const SERIES_LOGRO_BARRAS = new Set(['alumno', 'promedio general', 'promedio']);
const MAX_BRECHAS_PERIODO = 120;

// Criticidad determinista por brecha (la IA nunca la decide):
//   critica   >= 20 puntos bajo el umbral
//   moderada  10 a < 20
//   leve      < 10
//   sinBrecha brecha <= 0 (logro sobre el umbral)
// Sin umbral no hay brechas => no hay criticidad.
function nivelCriticidad(brecha) {
  const b = Number(brecha);
  if (!Number.isFinite(b) || b <= 0) return 'sinBrecha';
  if (b >= 20) return 'critica';
  if (b >= 10) return 'moderada';
  return 'leve';
}

function resumenCriticidad(brechas = []) {
  const r = { critica: 0, moderada: 0, leve: 0, sinBrecha: 0 };
  for (const b of brechas) {
    const n = nivelCriticidad(b?.brecha);
    if (n in r) r[n] += 1;
  }
  return r;
}

function calcularBrechas(chart, tipoGrafico, umbral) {
  const u = toNum(umbral);
  if (Number.isNaN(u) || !TIPOS_CON_BRECHAS.has(tipoGrafico)) return [];
  const xVals = Array.isArray(chart?.x?.values) ? chart.x.values
    : (Array.isArray(chart?.x?.labels) ? chart.x.labels : []);
  const series = Array.isArray(chart?.series) ? chart.series : [];
  const esPeriodo = tipoGrafico === 'lineas' || tipoGrafico === 'evolucion';
  const out = [];

  const pushSerie = (s) => {
    const values = Array.isArray(s?.values) ? s.values
      : (Array.isArray(s?.data) ? s.data : []);
    const nombre = s?.name || 'Serie';
    xVals.forEach((etiqueta, i) => {
      const logro = toNum(values[i]);
      if (Number.isNaN(logro)) return;
      const brecha = +(u - logro).toFixed(1);
      out.push({
        serie: nombre,
        etiqueta: esPeriodo ? `${nombre} – ${etiqueta}` : etiqueta,
        brecha,
        criticidad: nivelCriticidad(brecha)
      });
    });
  };

  if (tipoGrafico === 'burbujas') {
    const sLogro = series.find(s =>
      /logro/i.test(String(s?.name || '')) && !/distancia/i.test(String(s?.name || '')));
    if (sLogro) pushSerie(sLogro);
    return out;
  }

  const seriesLogro = tipoGrafico === 'barras'
    ? series.filter(s => SERIES_LOGRO_BARRAS.has(String(s?.name || '').trim().toLowerCase()))
    : series;
  seriesLogro.forEach(pushSerie);
  if (esPeriodo) {
    out.sort((a, b) => b.brecha - a.brecha);
    return out.slice(0, MAX_BRECHAS_PERIODO);
  }
  return out;
}

// Heatmap: métricas deterministas para la IA, calculadas sobre las filas YA
// sanitizadas (etiquetas "Estudiante N", nunca nombres reales).
// Fuente: chart.extra.items = { competencias: string[], filas: [{ label, tipo, valores }] }
// Solo se calcula si hay umbral válido; sin umbral no se emite ninguna de estas claves.
const MAX_CASOS_CRITICOS = 10;
const MAX_COLUMNAS_DEBILES = 3;
const MAX_PATRONES_CURSO = 5;
const MAX_PATRONES_INDIVIDUAL = 10;
// Problema de curso: >= 50% de los alumnos con datos bajo el umbral Y >= 3.
const PATRON_CURSO_PCT = 0.5;
const PATRON_CURSO_MIN = 3;

function celdaConDatos(fila, columna) {
  const celda = fila?.valores?.[columna];
  if (!celda || celda.estado !== 'con_datos') return NaN;
  return toNum(celda.logro);
}

function calcularMetricasHeatmap(chart, umbral) {
  const out = {};
  const u = toNum(umbral);
  if (Number.isNaN(u)) return out;

  const extra = chart?.extra && typeof chart.extra === 'object' ? chart.extra : {};
  const items = extra.items && typeof extra.items === 'object' ? extra.items : null;
  const filas = Array.isArray(items?.filas) ? items.filas : null;
  const columnas = Array.isArray(items?.competencias) && items.competencias.length
    ? items.competencias
    : (Array.isArray(chart?.x?.values) ? chart.x.values : []);
  if (!filas || !columnas.length) return out;

  const filasAlumno = filas.filter(f => String(f?.tipo).toLowerCase() === 'alumno');

  // (a) Casos críticos: alumno × columna con logro bajo el umbral, peor primero
  const casos = [];
  for (const f of filasAlumno) {
    for (const col of columnas) {
      const logro = celdaConDatos(f, col);
      if (!Number.isNaN(logro) && logro < u) {
        casos.push({ estudiante: f.label, columna: col, logro });
      }
    }
  }
  casos.sort((a, b) => a.logro - b.logro);
  out.casosCriticos = casos.slice(0, MAX_CASOS_CRITICOS);

  // (b) Por columna: cuántos alumnos quedan bajo el umbral
  const conDatosPorColumna = new Map();
  const bajoPorColumna = new Map();
  for (const col of columnas) {
    let conDatos = 0;
    let bajo = 0;
    for (const f of filasAlumno) {
      const logro = celdaConDatos(f, col);
      if (Number.isNaN(logro)) continue;
      conDatos += 1;
      if (logro < u) bajo += 1;
    }
    conDatosPorColumna.set(col, conDatos);
    bajoPorColumna.set(col, bajo);
  }
  out.bajoUmbralPorColumna = columnas.map(col => ({
    columna: col,
    cantidad: bajoPorColumna.get(col)
  }));

  // (b2) Patrones: problema de curso (muchos alumnos en una columna) vs
  // problema individual (un alumno en varias columnas).
  const columnasProblemaCurso = columnas.filter(col => {
    const conDatos = conDatosPorColumna.get(col) || 0;
    const bajo = bajoPorColumna.get(col) || 0;
    return bajo >= PATRON_CURSO_MIN && conDatos > 0 && bajo / conDatos >= PATRON_CURSO_PCT;
  }).slice(0, MAX_PATRONES_CURSO);
  const celdasPorAlumno = new Map();
  for (const c of casos) {
    celdasPorAlumno.set(c.estudiante, (celdasPorAlumno.get(c.estudiante) || 0) + 1);
  }
  const estudiantesProblemaGeneral = [...celdasPorAlumno.entries()]
    .filter(([, n]) => n >= 2)
    .map(([alias]) => alias)
    .slice(0, MAX_PATRONES_INDIVIDUAL);
  out.patronesHeatmap = {
    columnasProblemaCurso,
    estudiantesProblemaGeneral
  };

  // (c) Las columnas más débiles según la fila de la asignatura
  const filaAsignatura = filas.find(f => String(f?.tipo).toLowerCase() === 'asignatura');
  if (filaAsignatura) {
    const debiles = columnas
      .map(col => {
        const logro = celdaConDatos(filaAsignatura, col);
        return Number.isNaN(logro) ? null : { columna: col, logro };
      })
      .filter(Boolean)
      .sort((a, b) => a.logro - b.logro)
      .slice(0, MAX_COLUMNAS_DEBILES);
    if (debiles.length) out.columnasMasDebiles = debiles;
  }

  return out;
}

// Tendencias por serie para gráficos de períodos (lineas/evolucion).
// X = períodos, cada serie = competencia. Ignora null/''; necesita >= 2 datos.
// tendencia: delta total > +2 mejora, < -2 empeora, resto estable.
// mayorCaida: mayor diferencia negativa entre períodos consecutivos con datos.
const TENDENCIA_EPSILON = 2;

function calcularTendencias(chart) {
  const xVals = Array.isArray(chart?.x?.values) ? chart.x.values
    : (Array.isArray(chart?.x?.labels) ? chart.x.labels : []);
  const series = Array.isArray(chart?.series) ? chart.series : [];
  const out = [];

  for (const s of series) {
    const values = Array.isArray(s?.values) ? s.values
      : (Array.isArray(s?.data) ? s.data : []);
    const puntos = [];
    xVals.forEach((periodo, i) => {
      const v = toNum(values[i]);
      if (!Number.isNaN(v)) puntos.push({ periodo, valor: v });
    });
    if (puntos.length < 2) continue;

    const primerValor = puntos[0].valor;
    const ultimoValor = puntos[puntos.length - 1].valor;
    const delta = +(ultimoValor - primerValor).toFixed(1);
    const tendencia = delta > TENDENCIA_EPSILON ? 'mejora'
      : delta < -TENDENCIA_EPSILON ? 'empeora' : 'estable';

    let mayorCaida = null;
    for (let i = 1; i < puntos.length; i++) {
      const d = +(puntos[i].valor - puntos[i - 1].valor).toFixed(1);
      if (d < 0 && (!mayorCaida || d < mayorCaida.delta)) {
        mayorCaida = { periodo: puntos[i].periodo, delta: d };
      }
    }

    out.push({
      serie: s?.name || 'Serie',
      primerValor,
      ultimoValor,
      delta,
      tendencia,
      ...(mayorCaida ? { mayorCaida } : {})
    });
  }
  return out;
}

// Etiquetas del eje X sin dato en NINGUNA serie (null/undefined/'')
function calcularSinDatos(chart) {
  const xVals = Array.isArray(chart?.x?.values) ? chart.x.values
    : (Array.isArray(chart?.x?.labels) ? chart.x.labels : []);
  const series = Array.isArray(chart?.series) ? chart.series : [];
  return xVals.filter((_, i) =>
    series.length > 0 && series.every(s => {
      const vals = Array.isArray(s?.values) ? s.values : (Array.isArray(s?.data) ? s.data : []);
      const v = vals[i];
      return v === null || v === undefined || v === '';
    }));
}

function computeMetrics({ chart, tipoGrafico, umbral }) {
  try {
    if (!chart || !tipoGrafico) return {};
    const conResumenCriticidad = (metrics) => {
      if (Array.isArray(metrics.brechas) && metrics.brechas.length) {
        metrics.resumenCriticidad = resumenCriticidad(metrics.brechas);
      }
      return metrics;
    };
    if (tipoGrafico === 'radar' || tipoGrafico === 'barras') {
      const metrics = computeMetricsForXY(chart);
      metrics.brechas = calcularBrechas(chart, tipoGrafico, umbral);
      return conResumenCriticidad(metrics);
    }
    if (tipoGrafico === 'burbujas') {
      const metrics = computeMetricsForBubbles(chart);
      metrics.brechas = calcularBrechas(chart, tipoGrafico, umbral);
      const sd = calcularSinDatos(chart);
      if (sd.length) metrics.sinDatos = sd;
      return conResumenCriticidad(metrics);
    }
    if (tipoGrafico === 'heatmap') {
      const out = { brechas: calcularBrechas(chart, tipoGrafico, umbral) };
      const sd = calcularSinDatos(chart);
      if (sd.length) out.sinDatos = sd;
      return conResumenCriticidad({ ...out, ...calcularMetricasHeatmap(chart, umbral) });
    }
    if (tipoGrafico === 'lineas' || tipoGrafico === 'evolucion') {
      const out = { brechas: calcularBrechas(chart, tipoGrafico, umbral) };
      const sd = calcularSinDatos(chart);
      if (sd.length) out.sinDatos = sd;
      const tendencias = calcularTendencias(chart);
      if (tendencias.length) out.tendencias = tendencias;
      return conResumenCriticidad(out);
    }
    return {};
  } catch (e) {
    console.error('[metrics.service] Error computeMetrics:', e?.message || e);
    return {};
  }
}

module.exports = { computeMetrics };
