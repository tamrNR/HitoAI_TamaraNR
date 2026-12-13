// Ficha barras: alumno contra promedio del curso por competencia.
module.exports = function fichaBarras() {
  return [
    'Tipo de gráfico: barras. El eje son competencias; las series pueden ser Alumno, Promedio General o "% Alumnos que cumplen umbral" (esta última es porcentaje de estudiantes, no logro).',
    'Compara Alumno contra Promedio General por competencia: distingue "bajo el curso y bajo el umbral" (el alumno está peor que ambos) de "bajo el umbral igual que el curso" (el promedio también está bajo; el problema es de la asignatura, no solo del alumno). Destaca las competencias donde el alumno más se aparta del promedio del curso.',
    'En analysis_text menciona solo las 3 competencias más críticas (mayor brecha bajo el umbral) y, si corresponde, 1 destacada. Indica cuántas competencias están bajo el umbral del total. No listes todas las competencias. Esto prevalece sobre Cifras y datos cuando hay muchas competencias.'
  ].join(' ');
};
