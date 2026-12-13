// Ficha tramos: distribución de estudiantes por nivel, sin umbral.
module.exports = function fichaTramos() {
  return [
    'Tipo de gráfico: tramos. Las series son porcentajes de estudiantes por nivel (Satisfactorio, Suficiente, Deficiente), no logro: describe la distribución sin compararla con el umbral (Cifras y datos).',
    'Destaca la concentración en Deficiente por competencia y si la distribución es pareja o concentrada; no emitas recomendaciones de reforzamiento por competencia individual, solo de distribución o cobertura.'
  ].join(' ');
};
