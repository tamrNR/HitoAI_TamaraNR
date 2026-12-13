// Ficha heatmap: vista competencias y vista RA (bifurca por chart.extra.vista).
module.exports = function fichaHeatmap(chart) {
  const esRa = chart?.extra?.vista === 'ra';
  const queColumnas = esRa
    ? 'las columnas son resultados de aprendizaje (RA)'
    : 'las columnas son competencias';
  const ambitoDetalle = esRa ? 'ambito "ra"' : 'ambito "competencia"';
  return [
    `Tipo de gráfico: mapa de calor (${esRa ? 'vista resultados de aprendizaje, RA' : 'vista competencias'}). Las filas son estudiantes (solo alias "Estudiante N" y una fila "asignatura" con el promedio del curso) y ${queColumnas} del desempeño individual por celda.`,
    'Distingue dos problemas: problema de curso = muchos estudiantes bajo el umbral en la misma columna (usa bajoUmbralPorColumna y columnasMasDebiles, y computed.patronesHeatmap.columnasProblemaCurso cuando exista); problema individual = un estudiante bajo el umbral en varias columnas a la vez (revisa casosCriticos por alias repetido y computed.patronesHeatmap.estudiantesProblemaGeneral cuando exista).',
    `Usa chart.computed.casosCriticos (peores combinaciones alumno×columna), chart.computed.bajoUmbralPorColumna y chart.computed.columnasMasDebiles para priorizar; si no existen, usa la fila asignatura y la serie de logro promedio. Los ítems de detalleCritico con ${ambitoDetalle} corresponden a esta vista.`,
    'En el análisis menciona como máximo 3 estudiantes, los que aparecen en chart.computed.casosCriticos; no listes ni destaques promedios de estudiantes que no estén en casosCriticos. Destaca solo las columnas de chart.computed.columnasMasDebiles que tengan al menos un estudiante bajo el umbral (bajoUmbralPorColumna.cantidad > 0); nunca menciones una columna sobre el umbral sin estudiantes bajo ella, y di cuántos estudiantes están bajo el umbral en cada una.'
  ].join(' ');
};
