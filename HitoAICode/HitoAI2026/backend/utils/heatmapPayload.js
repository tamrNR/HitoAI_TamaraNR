// utils/heatmapPayload.js
// Recorta el payload del heatmap enviado a OpenAI (y guardado en caché):
// conserva la fila "asignatura" (promedio del curso) y solo las filas de
// alumnos que aparecen en computed.casosCriticos (máx. MAX_FILAS_ALUMNO).
// Si no hay casos críticos, conserva la fila de curso y los MAX_FILAS_ALUMNO
// alumnos con peor promedio de celda con datos, para que la interpretación
// siga teniendo contexto. No altera el chart del PDF (ese queda completo).

const MAX_FILAS_ALUMNO = 5;

function esAlumno(fila) {
  return String(fila?.tipo).toLowerCase() === 'alumno';
}
function esAsignatura(fila) {
  return String(fila?.tipo).toLowerCase() === 'asignatura';
}

function promedioFila(fila, columnas) {
  let sum = 0, n = 0;
  for (const col of columnas) {
    const celda = fila?.valores?.[col];
    if (celda && celda.estado === 'con_datos') { sum += Number(celda.logro) || 0; n++; }
  }
  return n ? sum / n : null;
}

// chart: versión YA sanitizada (labels "Estudiante N").
// computed: metrics del chart completo (casosCriticos usa esos mismos alias).
// Devuelve { chart, bytesAntes, bytesDespues }.
function recortarHeatmapParaOpenAI(chart, computed) {
  const items = chart?.extra?.items;
  const filas = items?.filas;
  if (!Array.isArray(filas)) {
    return { chart, bytesAntes: 0, bytesDespues: 0 };
  }

  const bytesAntes = JSON.stringify(chart).length;
  const columnas = Array.isArray(items?.competencias) ? items.competencias : [];

  const filasCurso = filas.filter(esAsignatura);
  const filasAlumno = filas.filter(esAlumno);

  const casos = Array.isArray(computed?.casosCriticos) ? computed.casosCriticos : [];
  const etiquetasCriticas = new Set(casos.map(c => c?.estudiante).filter(Boolean));

  let seleccionadas;
  if (etiquetasCriticas.size) {
    seleccionadas = filasAlumno.filter(f => etiquetasCriticas.has(f.label)).slice(0, MAX_FILAS_ALUMNO);
  } else {
    // Sin casos críticos: peor promedio primero (contexto mínimo para interpretar)
    seleccionadas = filasAlumno
      .map(f => ({ f, prom: promedioFila(f, columnas) }))
      .filter(x => x.prom !== null)
      .sort((a, b) => a.prom - b.prom)
      .slice(0, MAX_FILAS_ALUMNO)
      .map(x => x.f);
  }

  const filasNuevas = [...filasCurso, ...seleccionadas];

  const out = {
    ...chart,
    extra: {
      ...chart.extra,
      items: { ...items, filas: filasNuevas }
    }
  };

  // Si el payload también trae extra.resumen (formato /analisis/ia), filtrarlo
  // por las mismas etiquetas conservadas.
  if (Array.isArray(out.extra.resumen)) {
    const etiquetas = new Set(filasNuevas.map(f => f.label));
    out.extra.resumen = out.extra.resumen.filter(r => etiquetas.has(r?.label));
  }

  return { chart: out, bytesAntes, bytesDespues: JSON.stringify(out).length };
}

module.exports = { recortarHeatmapParaOpenAI, MAX_FILAS_ALUMNO };
