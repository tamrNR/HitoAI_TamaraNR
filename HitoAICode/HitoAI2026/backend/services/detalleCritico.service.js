// services/detalleCritico.service.js
// chart.computed.detalleCritico: detalle por indicador de los contenidos más
// débiles (competencias, vista RA del heatmap, alumno individual y casos
// críticos del heatmap), con evaluación de peor resultado, nivel de rúbrica,
// pendiente y orden de secuencia.
//
// Privacidad: el SELECT nunca devuelve columnas de estudiante. El ID de
// estudiante solo se usa como parámetro del WHERE; el alias "Estudiante N" se
// resuelve a ID server-side (por Apellido+Nombre normalizado dentro de los
// inscritos de la asignatura) y jamás sale del servidor.
//
// Cadena: aplicacion -> indicador -> contenido (Nucleo_Tematico) ->
//   competencia: indicador.ra_ID_RA -> ra_competencia -> competencia
//   ra:          indicador.ra_ID_RA -> ra (directo)
// aplicacion.evaluacion_ID_Evaluacion -> evaluacion (Nombre/Tipo/N_Instancia)
// indicador.ID_Indicador -> criterio (Nombre/R_Min/R_Max) para el nivel.

const pool = require('../db/pool');

const MAX_POR_COLUMNA = 2;
const MAX_TOTAL = 8;
const MAX_COLUMNAS_DEBILES = 4;
const MAX_CASOS_ALUMNO = 3;
const MAX_DESCRIPCION = 150;

// ── Helpers puros ──────────────────────────────────────────────────────────

function toNumLocal(v) {
  return (v === null || v === undefined || v === '') ? NaN : Number(v);
}

function normTexto(s) {
  return String(s || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '') // combining diacritical marks
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

function codigoCompetencia(etiqueta) {
  return String(etiqueta || '').split('·')[0].trim();
}

// Orden de secuencia: prefijo numérico de Nucleo_Tematico ("3. Lenguaje SQL"),
// si no, ID_Contenido (orden de carga curricular).
function ordenDe(nucleoTematico, idContenido) {
  const m = String(nucleoTematico || '').match(/^\s*(\d+)/);
  return m ? Number(m[1]) : (Number(idContenido) || 0);
}

// Series representativa del desempeño (nunca '% Alumnos que cumplen umbral').
function serieDesempeno(chart) {
  const series = Array.isArray(chart?.series) ? chart.series : [];
  return (
    series.find(s => /alumno|logro/i.test(String(s?.name || ''))) ||
    series.find(s => /promedio/i.test(String(s?.name || ''))) ||
    series.find(s => !/cumplen/i.test(String(s?.name || ''))) ||
    series[0]
  );
}

// Competencias/columnas con menor logro del gráfico -> claves para la query.
// - heatmap: computed.columnasMasDebiles (clave = código competencia o id RA)
// - resto: x.values/labels vs serie de desempeño -> código antes de '·'
// Devuelve [{ clave, ambito }] SIN duplicar y en orden de debilidad.
function columnasDebilesDeChart(chart, computed, tipoGrafico) {
  const vista = chart?.extra?.vista;
  const ambito = vista === 'ra' ? 'ra' : 'competencia';
  const cols = computed?.columnasMasDebiles;
  if (Array.isArray(cols) && cols.length) {
    let debiles = cols.map(c => ({
      clave: ambito === 'ra' ? Number(c?.columna) : codigoCompetencia(c?.columna),
      ambito
    })).filter(c => ambito === 'ra'
      ? (c.clave && !Number.isNaN(c.clave))
      : !!c.clave);
    // Si hay umbral, descartar columnas donde NADIE está bajo él.
    const bajo = Array.isArray(computed?.bajoUmbralPorColumna) ? computed.bajoUmbralPorColumna : null;
    if (bajo) {
      const conBajos = new Set(bajo.filter(b => Number(b?.cantidad) > 0).map(b => String(b?.columna)));
      debiles = debiles.filter(d => {
        // columnasMasDebiles.c.columna puede ser código ('CD2') o clave RA ('3')
        return conBajos.has(String(d.clave)) || conBajos.has(codigoCompetencia(d.clave));
      });
    }
    return debiles.slice(0, MAX_COLUMNAS_DEBILES);
  }
  if (tipoGrafico === 'heatmap' || vista || tipoGrafico === 'tramos') return [];

  // lineas/evolucion: ejes invertidos — X = períodos, cada SERIE es una
  // competencia. Las debilidades se ranking por el último valor no nulo.
  if (tipoGrafico === 'lineas' || tipoGrafico === 'evolucion') {
    const pares = (Array.isArray(chart?.series) ? chart.series : [])
      .map(s => {
        const values = Array.isArray(s?.values) ? s.values
          : (Array.isArray(s?.data) ? s.data : []);
        const nums = values.map(toNumLocal).filter(n => !Number.isNaN(n));
        return { clave: codigoCompetencia(s?.name), logro: nums.length ? nums[nums.length - 1] : NaN };
      })
      .filter(p => p.clave && Number.isFinite(p.logro));
    pares.sort((a, b) => a.logro - b.logro);
    return pares.slice(0, MAX_COLUMNAS_DEBILES).map(p => ({ clave: p.clave, ambito: 'competencia' }));
  }

  const labels = Array.isArray(chart?.x?.values) ? chart.x.values
    : (Array.isArray(chart?.x?.labels) ? chart.x.labels : []);
  const values = Array.isArray(serieDesempeno(chart)?.values) ? serieDesempeno(chart).values
    : (Array.isArray(serieDesempeno(chart)?.data) ? serieDesempeno(chart).data : []);

  // Con umbral (computed.brechas), solo competencias bajo él (brecha > 0).
  let bajoUmbral = null;
  if (Array.isArray(computed?.brechas) && computed.brechas.length) {
    bajoUmbral = new Set(
      computed.brechas.filter(b => Number(b?.brecha) > 0).map(b => String(b?.etiqueta))
    );
  }
  const pares = labels
    .map((l, i) => ({ clave: codigoCompetencia(l), etiqueta: String(l), logro: Number(values[i]) }))
    .filter(p => p.clave && Number.isFinite(p.logro))
    .filter(p => !bajoUmbral || bajoUmbral.has(p.etiqueta));
  pares.sort((a, b) => a.logro - b.logro);
  return pares.slice(0, MAX_COLUMNAS_DEBILES).map(p => ({ clave: p.clave, ambito: 'competencia' }));
}

/**
 * Construye los grupos de consulta para detalleCritico (función pura).
 * @param {object} p
 * @param {object} p.chart            chart CRUDO (con labels reales, para alias)
 * @param {object} p.computed         chart.computed ya calculado (métricas)
 * @param {string} p.tipoGrafico
 * @param {string} [p.modo]           'individual' | 'curso'
 * @param {string|number} [p.estudianteId] ID_Estudiante (modo individual)
 * @returns {Array<{ambito, estudianteId, alias, columnas:[{clave}]}>}
 */
function construirGruposDetalle({ chart, computed, tipoGrafico, modo, estudianteId }) {
  const grupos = [];
  const esHeatmap = tipoGrafico === 'heatmap';
  const vista = chart?.extra?.vista;

  // Heatmap: primero los casos críticos por estudiante (alias), luego las
  // columnas débiles a nivel curso si queda presupuesto.
  if (esHeatmap) {
    const ambitoCol = vista === 'ra' ? 'ra' : 'competencia';
    const vistos = new Set();
    const casos = (Array.isArray(computed?.casosCriticos) ? computed.casosCriticos : [])
      .filter(c => {
        const k = `${c?.estudiante}|${c?.columna}`;
        if (vistos.has(k)) return false;
        vistos.add(k);
        return true;
      })
      .slice(0, MAX_CASOS_ALUMNO);

    for (const caso of casos) {
      const clave = ambitoCol === 'ra' ? Number(caso?.columna) : codigoCompetencia(caso?.columna);
      const claveValida = ambitoCol === 'ra' ? (clave && !Number.isNaN(clave)) : !!clave;
      if (!claveValida) continue;
      grupos.push({
        ambito: ambitoCol,
        estudianteId: null,          // se resuelve por alias en la query
        alias: caso.estudiante,
        columnas: [{ clave }]
      });
    }

    const cols = columnasDebilesDeChart(chart, computed, tipoGrafico).slice(0, MAX_COLUMNAS_DEBILES);
    if (cols.length) {
      grupos.push({
        ambito: cols[0].ambito,
        estudianteId: modo === 'individual' && estudianteId ? estudianteId : null,
        alias: null,
        columnas: cols.map(c => ({ clave: c.clave }))
      });
    }
    return grupos;
  }

  const cols = columnasDebilesDeChart(chart, computed, tipoGrafico);
  if (!cols.length) return grupos;
  // En evolucion el eje X son nombres de evaluación: se usa la última como
  // filtro preferente de indicadores (con fallback a todas las evaluaciones).
  const xVals = Array.isArray(chart?.x?.values) ? chart.x.values
    : (Array.isArray(chart?.x?.labels) ? chart.x.labels : []);
  const evaluacionNombre = tipoGrafico === 'evolucion' && xVals.length
    ? String(xVals[xVals.length - 1]) : null;
  grupos.push({
    ambito: cols[0].ambito,
    estudianteId: modo === 'individual' && estudianteId ? estudianteId : null,
    alias: null,
    evaluacionNombre,
    columnas: cols.map(c => ({ clave: c.clave }))
  });
  return grupos;
}

// ── Consultas ──────────────────────────────────────────────────────────────

// Filas 'alumno' del chart crudo en el mismo orden en que sanitizarChart los
// aliasó como "Estudiante N".
function filasAlumnoDeChart(chart) {
  const extra = chart?.extra && typeof chart.extra === 'object' ? chart.extra : {};
  const filas = Array.isArray(extra.items?.filas) ? extra.items.filas
    : (Array.isArray(extra.resumen) ? extra.resumen : []);
  return filas.filter(f => String(f?.tipo).toLowerCase() === 'alumno');
}

// alias 'Estudiante N' -> label 'Apellido Nombre' del chart crudo.
function labelDeAlias(chart, alias) {
  const m = String(alias || '').match(/(\d+)/);
  if (!m) return null;
  const fila = filasAlumnoDeChart(chart)[Number(m[1]) - 1];
  return fila?.label ? String(fila.label) : null;
}

// Resuelve alias -> estudiante_ID_Estudiante por Apellido+Nombre normalizado,
// dentro de los inscritos activos de la asignatura. Coincidencia única o se
// omite el caso (homónimos => ambiguo). Nunca devuelve nombres ni IDs a OpenAI.
async function resolverIdsPorAlias(chart, aliases, asignaturaId) {
  const mapa = new Map(); // alias -> id | null
  const pendientes = [...new Set((aliases || []).filter(Boolean))];
  if (!pendientes.length || !asignaturaId) return mapa;

  const labels = new Map(); // alias -> label normalizado
  for (const a of pendientes) {
    const label = labelDeAlias(chart, a);
    labels.set(a, label ? normTexto(label) : null);
  }
  if (![...labels.values()].some(Boolean)) return mapa;

  const [rows] = await pool.query(
    `SELECT insc.estudiante_ID_Estudiante AS id, e.Nombre AS nombre, e.Apellido AS apellido
     FROM inscripcion insc
     JOIN estudiante e ON e.ID_Estudiante = insc.estudiante_ID_Estudiante
     WHERE insc.asignatura_ID_Asignatura = ? AND insc.Estado = 'Activo'`,
    [asignaturaId]
  );

  const porNombre = new Map(); // norm 'apellido nombre' -> Set<id>
  for (const r of rows || []) {
    const k = normTexto(`${r.apellido} ${r.nombre}`);
    if (!porNombre.has(k)) porNombre.set(k, new Set());
    porNombre.get(k).add(String(r.id));
  }

  for (const [alias, labelNorm] of labels) {
    if (!labelNorm) { mapa.set(alias, null); continue; }
    const ids = porNombre.get(labelNorm);
    mapa.set(alias, ids && ids.size === 1 ? [...ids][0] : null);
  }
  return mapa;
}

function sqlDetalle(ambito, nClaves, conAnio, conSemestre, conEstudiante, conEvaluacion) {
  const colExpr = ambito === 'ra' ? 'ra.ID_RA' : 'c.ID_Competencia';
  const colLabel = ambito === 'ra' ? 'ra.Nombre' : "CONCAT(c.ID_Competencia, ' · ', TRIM(c.Nombre))";
  const joinCol = ambito === 'ra'
    ? 'JOIN ra ON ra.ID_RA = ind.ra_ID_RA'
    : `JOIN ra_competencia rc ON rc.ra_ID_RA = ind.ra_ID_RA
       JOIN competencia c ON c.ID_Competencia = rc.competencia_ID_Competencia`;

  const placeholders = Array(nClaves).fill('?').join(', ');
  const filtros = [
    'cont.asignatura_ID_Asignatura = ?',
    `${colExpr} IN (${placeholders})`,
    'ind.Puntaje_Max > 0'
  ];
  if (conAnio) filtros.push('insc.Anio = ?');
  if (conSemestre) filtros.push('insc.Semestre = ?');
  if (conEstudiante) filtros.push('insc.estudiante_ID_Estudiante = ?');
  if (conEvaluacion) filtros.push('evf.Nombre = ?');
  const joinEvaluacion = conEvaluacion
    ? 'JOIN evaluacion evf ON evf.ID_Evaluacion = ap.evaluacion_ID_Evaluacion'
    : '';

  return `
    WITH base AS (
      SELECT ${colExpr} AS col_clave,
             ${colLabel} AS col_label,
             cont.ID_Contenido, cont.Nucleo_Tematico,
             ind.ID_Indicador,
             LEFT(ind.Descripcion, ${MAX_DESCRIPCION}) AS indicador,
             ind.Puntaje_Max,
             ap.evaluacion_ID_Evaluacion AS ev,
             ap.Obtenido,
             ap.Obtenido / ind.Puntaje_Max * 100 AS pct
      FROM aplicacion ap
      JOIN inscripcion insc ON insc.ID_Inscripcion = ap.inscripcion_ID_Inscripcion
      JOIN indicador   ind  ON ind.ID_Indicador   = ap.indicador_ID_Indicador
      JOIN contenido   cont ON cont.ID_Contenido  = ind.contenido_ID_Contenido
      ${joinCol}
      ${joinEvaluacion}
      WHERE ${filtros.join('\n        AND ')}
    ),
    por_eval AS (
      SELECT col_clave, col_label, ID_Contenido, Nucleo_Tematico, ID_Indicador,
             indicador, Puntaje_Max, ev,
             AVG(pct) AS pct_eval,
             AVG(Obtenido) AS obtenido_eval,
             MAX(CASE WHEN Obtenido > 0 THEN 1 ELSE 0 END) AS evaluada,
             MAX(CASE WHEN Obtenido = 0 THEN 1 ELSE 0 END) AS con_ceros
      FROM base
      GROUP BY col_clave, col_label, ID_Contenido, Nucleo_Tematico,
               ID_Indicador, indicador, Puntaje_Max, ev
    ),
    peor AS (
      SELECT pe.*,
             ev.Nombre AS ev_nombre, ev.Tipo AS ev_tipo, ev.N_Instancia AS ev_instancia,
             ROW_NUMBER() OVER (
               PARTITION BY pe.col_clave, pe.ID_Contenido, pe.ID_Indicador
               ORDER BY pe.pct_eval ASC, pe.ev ASC
             ) AS rn
      FROM por_eval pe
      JOIN evaluacion ev ON ev.ID_Evaluacion = pe.ev
      WHERE pe.evaluada = 1
    ),
    agg AS (
      SELECT b.col_clave, MAX(b.col_label) AS col_label,
             b.ID_Contenido, b.Nucleo_Tematico, b.ID_Indicador, b.indicador,
             MAX(b.Puntaje_Max) AS Puntaje_Max,
             AVG(b.pct) AS logro,
             COUNT(DISTINCT b.ev) AS num_evaluaciones,
             ROUND(AVG(b.Obtenido), 0) AS obtenido_promedio,
             MAX(CASE WHEN pe.evaluada = 0 AND pe.con_ceros = 1 THEN 1 ELSE 0 END) AS pendiente
      FROM base b
      LEFT JOIN por_eval pe
        ON pe.col_clave = b.col_clave
       AND pe.ID_Contenido = b.ID_Contenido
       AND pe.ID_Indicador = b.ID_Indicador
       AND pe.ev = b.ev
      GROUP BY b.col_clave, b.ID_Contenido, b.Nucleo_Tematico,
               b.ID_Indicador, b.indicador
    )
    SELECT a.col_clave, a.col_label, a.Nucleo_Tematico AS contenido,
           a.ID_Contenido, a.ID_Indicador, a.indicador,
           ROUND(a.logro, 1) AS logro,
           a.num_evaluaciones, a.obtenido_promedio, a.pendiente,
           p.ev_nombre, p.ev_tipo, p.ev_instancia,
           ROUND(p.obtenido_eval, 0) AS peor_obtenido
    FROM agg a
    JOIN peor p
      ON p.col_clave = a.col_clave
     AND p.ID_Contenido = a.ID_Contenido
     AND p.ID_Indicador = a.ID_Indicador
     AND p.rn = 1
    ORDER BY a.col_clave, a.logro ASC
  `;
}

// Nivel de rúbrica: criterio cuyo rango [R_Min, R_Max] contiene el puntaje.
function nivelRubricaDe(score, criterios) {
  const s = Number(score);
  if (!Number.isFinite(s)) return null;
  const c = (criterios || []).find(cr => s >= Number(cr.R_Min) && s <= Number(cr.R_Max));
  return c ? String(c.Nombre || '').trim() || null : null;
}

/**
 * Ejecuta las consultas de detalle para los grupos y devuelve los ítems.
 * Máximo MAX_POR_COLUMNA por columna débil y MAX_TOTAL en total, respetando el
 * orden de prioridad de `grupos`.
 *
 * @param {object} p
 * @param {string|number} p.asignaturaId
 * @param {string|number} [p.anio]
 * @param {string|number} [p.semestre]
 * @param {object} p.chartCrudo   chart original (para resolver alias -> ID)
 * @param {Array}  p.grupos       salida de construirGruposDetalle
 */
async function obtenerDetalleCritico({ asignaturaId, anio, semestre, chartCrudo, grupos }) {
  if (!asignaturaId || !Array.isArray(grupos) || !grupos.length) return [];

  // Resolver alias -> ID una sola vez para todos los grupos del heatmap.
  const aliases = grupos.map(g => g.alias).filter(Boolean);
  const idsPorAlias = await resolverIdsPorAlias(chartCrudo, aliases, asignaturaId);

  const filas = [];
  const criteriosPorInd = new Map();
  const idsCriterioPendientes = new Set();

  for (const grupo of grupos) {
    const claves = [...new Set((grupo.columnas || []).map(c => c.clave)
      .map(k => (typeof k === 'number' ? k : String(k ?? '').trim()))
      .filter(k => k !== '' && k !== null && k !== undefined))];
    if (!claves.length) continue;

    // Grupo de alumno del heatmap: resolver alias; si es ambiguo/ausente, omitir.
    let estudianteId = grupo.estudianteId || null;
    if (grupo.alias) {
      estudianteId = idsPorAlias.get(grupo.alias) || null;
      if (!estudianteId) continue; // homónimo o no inscrito: se omite el caso
    }

    const conAnio = anio !== undefined && anio !== null && anio !== '';
    const conSemestre = semestre !== undefined && semestre !== null && semestre !== '';
    const evalNombre = grupo.evaluacionNombre ? String(grupo.evaluacionNombre) : null;

    const ejecutar = async (conEval) => {
      const params = [asignaturaId, ...claves];
      if (conAnio) params.push(anio);
      if (conSemestre) params.push(semestre);
      if (estudianteId) params.push(estudianteId);
      if (conEval) params.push(evalNombre);
      const [r] = await pool.query(
        sqlDetalle(grupo.ambito, claves.length, conAnio, conSemestre, !!estudianteId, conEval),
        params
      );
      return r;
    };

    let rows;
    try {
      // Con filtro de evaluación (evolucion): si no hay datos de esa
      // evaluación para estas competencias, se reintenta sin filtro.
      rows = evalNombre ? await ejecutar(true) : null;
      if ((!rows || !rows.length) && evalNombre) rows = await ejecutar(false);
      if (rows === null) rows = await ejecutar(false);
    } catch (e) {
      console.warn('[DetalleCritico] consulta falló, se omite el grupo:', e?.message || e);
      continue;
    }

    // Máximo MAX_POR_COLUMNA por columna dentro del grupo, ordenados por logro.
    const porCol = new Map();
    for (const r of rows || []) {
      const k = String(r.col_clave);
      if (!porCol.has(k)) porCol.set(k, []);
      porCol.get(k).push(r);
    }
    for (const [, lista] of porCol) {
      lista.sort((a, b) => Number(a.logro) - Number(b.logro));
      for (const r of lista.slice(0, MAX_POR_COLUMNA)) {
        filas.push({ grupo, row: r, estudianteId });
        idsCriterioPendientes.add(Number(r.ID_Indicador));
      }
    }
  }

  // Criterios de rúbrica para los indicadores seleccionados (una sola query).
  const ids = [...idsCriterioPendientes];
  let criterios = [];
  if (ids.length) {
    try {
      const placeholders = ids.map(() => '?').join(', ');
      const [rows] = await pool.query(
        `SELECT indicador_ID_Indicador AS ind, Nombre, R_Min, R_Max
         FROM criterio WHERE indicador_ID_Indicador IN (${placeholders})`,
        ids
      );
      criterios = rows || [];
    } catch (e) {
      console.warn('[DetalleCritico] criterios no disponibles:', e?.message || e);
    }
  }
  const criteriosPorIndicador = new Map();
  for (const c of criterios) {
    const k = Number(c.ind);
    if (!criteriosPorIndicador.has(k)) criteriosPorIndicador.set(k, []);
    criteriosPorIndicador.get(k).push(c);
  }

  // Armar ítems finales con tope global MAX_TOTAL (orden de prioridad de grupos).
  const salida = [];
  const porColKey = new Map(); // 'ambito|col|alias' -> count
  for (const { grupo, row, estudianteId } of filas) {
    if (salida.length >= MAX_TOTAL) break;
    const colKey = `${grupo.ambito}|${row.col_clave}|${grupo.alias || ''}`;
    const n = porColKey.get(colKey) || 0;
    if (n >= MAX_POR_COLUMNA) continue;
    porColKey.set(colKey, n + 1);

    const esIndividual = !!estudianteId;
    const pendiente = !!Number(row.pendiente);
    const scoreNivel = esIndividual ? row.peor_obtenido : row.obtenido_promedio;
    let nivel = nivelRubricaDe(scoreNivel, criteriosPorIndicador.get(Number(row.ID_Indicador)) || []);
    if (!esIndividual && nivel) nivel = `nivel promedio: ${nivel}`;
    if (pendiente) nivel = null; // pendiente => sin nivel de rúbrica

    const item = {
      ambito: grupo.ambito,
      columna: String(row.col_label || ''),
      contenido: String(row.contenido || ''),
      indicador: String(row.indicador || '').slice(0, MAX_DESCRIPCION),
      logro: Number(row.logro),
      orden: ordenDe(row.Nucleo_Tematico, row.ID_Contenido),
      numEvaluaciones: Number(row.num_evaluaciones) || 0,
      pendiente,
      evaluacion: {
        nombre: row.ev_nombre != null ? String(row.ev_nombre) : null,
        tipo: row.ev_tipo != null ? String(row.ev_tipo) : null,
        instancia: row.ev_instancia != null ? Number(row.ev_instancia) : null
      },
      nivelRubrica: nivel
    };
    if (grupo.alias) item.estudiante = grupo.alias;
    salida.push(item);
  }
  return salida;
}

module.exports = {
  obtenerDetalleCritico,
  construirGruposDetalle,
  columnasDebilesDeChart,
  ordenDe,
  nivelRubricaDe,
  normTexto,
  MAX_POR_COLUMNA,
  MAX_TOTAL
};
