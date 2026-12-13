// Ficha líneas: evolución temporal por semestre (ejes invertidos).
module.exports = function fichaLineas() {
  return [
    'Tipo de gráfico: líneas. OJO: los ejes vienen invertidos respecto a los demás: el eje X son semestres y cada serie es una competencia; interpreta la evolución temporal por competencia.',
    'Usa chart.computed.tendencias para citar dirección y delta por competencia; señala la competencia con mayor caída y en qué semestre empieza (mayorCaida). No calcules variaciones por tu cuenta.',
    'Un valor vacío en la matriz significa "competencia no medida en ese semestre", no evaluación pendiente: no recomiendes completar evaluaciones pendientes por celdas vacías; solo cuando un ítem de detalleCritico tenga pendiente=true.'
  ].join(' ');
};
