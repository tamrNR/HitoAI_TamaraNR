// services/contenidosCriticos.service.js
// Top-2 indicadores/contenidos con menor logro dentro de las competencias
// más débiles de un gráfico, para alimentar chart.computed.contenidosCriticos.
//
// Privacidad: la consulta NUNCA devuelve columnas de estudiante (solo
// competencia, Nucleo_Tematico del contenido, Descripcion del indicador y el
// logro agregado). El ID de estudiante solo se usa como parámetro del WHERE.
//
// Cadena: aplicacion -> indicador -> contenido (Nucleo_Tematico) y
// indicador.ra_ID_RA -> ra_competencia -> competencia (misma ruta que el
// resto de las consultas de logro; indicadores sin RA quedan fuera).

const pool = require('../db/pool');

const MAX_POR_COMPETENCIA = 2;
const MAX_DESCRIPCION = 150;

/**
 * @param {object} p
 * @param {string|number} p.asignaturaId  ID_Asignatura del contexto (ya scope-verificado)
 * @param {string|number} [p.anio]        inscripcion.Anio (si el contexto lo trae)
 * @param {string|number} [p.semestre]    inscripcion.Semestre (si el contexto lo trae)
 * @param {string[]}      p.competencias  códigos de competencia débiles (ej. ['CG2','CP1','CS'])
 * @param {string|number} [p.estudianteId] ID_Estudiante para modo individual (opcional)
 * @returns {Promise<Array<{competencia:string, contenido:string, indicador:string, logro:number}>>}
 */
async function obtenerContenidosCriticos({ asignaturaId, anio, semestre, competencias, estudianteId }) {
  const comps = (Array.isArray(competencias) ? competencias : [])
    .map(c => String(c || '').trim())
    .filter(Boolean)
    .slice(0, 3);
  if (!asignaturaId || comps.length === 0) return [];

  const placeholders = comps.map(() => '?').join(', ');
  const params = [asignaturaId, ...comps];
  let filtros = '';
  if (anio !== undefined && anio !== null && anio !== '') {
    filtros += ' AND insc.Anio = ?';
    params.push(anio);
  }
  if (semestre !== undefined && semestre !== null && semestre !== '') {
    filtros += ' AND insc.Semestre = ?';
    params.push(semestre);
  }
  if (estudianteId !== undefined && estudianteId !== null && estudianteId !== '') {
    filtros += ' AND insc.estudiante_ID_Estudiante = ?';
    params.push(estudianteId);
  }

  const sql = `
    SELECT competencia, contenido, indicador, logro
    FROM (
      SELECT
        CONCAT(c.ID_Competencia, ' · ', TRIM(c.Nombre)) AS competencia,
        cont.Nucleo_Tematico                            AS contenido,
        ind.Descripcion                                 AS indicador,
        ROUND(AVG(ap.Obtenido / ind.Puntaje_Max * 100), 1) AS logro,
        ROW_NUMBER() OVER (
          PARTITION BY c.ID_Competencia
          ORDER BY AVG(ap.Obtenido / ind.Puntaje_Max * 100) ASC, ind.ID_Indicador ASC
        ) AS rn
      FROM aplicacion ap
      JOIN inscripcion    insc ON insc.ID_Inscripcion = ap.inscripcion_ID_Inscripcion
      JOIN indicador      ind  ON ind.ID_Indicador    = ap.indicador_ID_Indicador
      JOIN contenido      cont ON cont.ID_Contenido   = ind.contenido_ID_Contenido
      JOIN ra_competencia rc   ON rc.ra_ID_RA         = ind.ra_ID_RA
      JOIN competencia    c    ON c.ID_Competencia    = rc.competencia_ID_Competencia
      WHERE cont.asignatura_ID_Asignatura = ?
        AND c.ID_Competencia IN (${placeholders})
        AND ind.Puntaje_Max > 0${filtros}
      GROUP BY c.ID_Competencia, cont.ID_Contenido, ind.Descripcion, ind.ID_Indicador
    ) t
    WHERE rn <= ${MAX_POR_COMPETENCIA}
    ORDER BY competencia, rn
  `;

  const [rows] = await pool.query(sql, params);
  return (rows || []).map(r => ({
    competencia: String(r.competencia || ''),
    contenido: String(r.contenido || ''),
    indicador: String(r.indicador || '').slice(0, MAX_DESCRIPCION),
    logro: Number(r.logro)
  }));
}

/**
 * Extrae el código de competencia (antes de '·') de una etiqueta de eje.
 * Ej: 'CG2 · Pensamiento crítico' -> 'CG2'; 'RA3' -> 'RA3'.
 */
function codigoCompetencia(etiqueta) {
  return String(etiqueta || '').split('·')[0].trim();
}

/**
 * Las 3 competencias/columnas con menor logro del gráfico, como códigos.
 * - heatmap: usa computed.columnasMasDebiles (fila asignatura).
 * - resto: empareja x.values con la primera serie (Alumno / Porcentaje de logro)
 *   y toma los 3 valores más bajos numéricos.
 * Solo aplica cuando las columnas son competencias (vista 'ra' devuelve []).
 */
function competenciasMasDebilesDeChart(chart) {
  const vista = chart?.extra?.vista;
  if (vista === 'ra') return [];

  const cols = chart?.computed?.columnasMasDebiles;
  if (Array.isArray(cols) && cols.length) {
    return cols.map(c => codigoCompetencia(c?.columna)).filter(Boolean).slice(0, 3);
  }

  const labels = Array.isArray(chart?.x?.values) ? chart.x.values
    : (Array.isArray(chart?.x?.labels) ? chart.x.labels : []);
  const series = Array.isArray(chart?.series) ? chart.series : [];
  // Serie representativa del desempeño: prefiere 'Alumno'/'Logro', luego
  // 'Promedio'; nunca '% Alumnos que cumplen umbral' (es % de estudiantes).
  const serie =
    series.find(s => /alumno|logro/i.test(String(s?.name || ''))) ||
    series.find(s => /promedio/i.test(String(s?.name || ''))) ||
    series.find(s => !/cumplen/i.test(String(s?.name || ''))) ||
    series[0];
  const values = Array.isArray(serie?.values) ? serie.values
    : (Array.isArray(serie?.data) ? serie.data : []);
  const pares = labels
    .map((l, i) => ({ codigo: codigoCompetencia(l), logro: Number(values[i]) }))
    .filter(p => p.codigo && Number.isFinite(p.logro));
  pares.sort((a, b) => a.logro - b.logro);
  return pares.slice(0, 3).map(p => p.codigo);
}

module.exports = { obtenerContenidosCriticos, competenciasMasDebilesDeChart, codigoCompetencia };
