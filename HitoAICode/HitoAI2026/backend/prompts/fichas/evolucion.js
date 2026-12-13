// Ficha evolución: cambio entre evaluaciones (ejes invertidos).
module.exports = function fichaEvolucion() {
  return [
    'Tipo de gráfico: evolución por evaluación. OJO: los ejes vienen invertidos: el eje X son evaluaciones y cada serie es una competencia; interpreta el cambio entre evaluaciones por competencia.',
    'Usa chart.computed.tendencias para citar dirección y delta por competencia; señala la competencia con mayor caída y en qué evaluación empieza (mayorCaida). Si un ítem de detalleCritico referencia una evaluación, vincúlalo con el período correspondiente. No calcules variaciones por tu cuenta.',
    'Un valor vacío en la matriz significa "competencia no medida en esa evaluación", no evaluación pendiente: no recomiendes completar evaluaciones pendientes por celdas vacías; solo cuando un ítem de detalleCritico tenga pendiente=true.'
  ].join(' ');
};
