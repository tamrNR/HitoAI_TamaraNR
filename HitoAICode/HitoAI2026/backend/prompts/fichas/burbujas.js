// Ficha burbujas: priorización por criticidad y peso curricular.
module.exports = function fichaBurbujas() {
  return [
    'Tipo de gráfico: burbujas. El eje son competencias; las series son "Logro (%)" y "Distancia al umbral (%)".',
    'chart.computed trae top3Brechas, promedioLogro, minLogro y maxLogro; chart.extra.cumpleUmbral indica qué competencias cumplen el umbral; chart.extra.pesoCurricular indica cuántos indicadores miden cada competencia (peso curricular real).',
    'Prioriza por criticidad y peso curricular: una competencia crítica con muchos indicadores pesa más en la decisión que una con pocos. En analysis_text destaca qué atender primero según ese criterio y no repitas la lista completa.'
  ].join(' ');
};
