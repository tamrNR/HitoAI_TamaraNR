// Ficha radar: perfil de competencias, dispersión y outliers.
module.exports = function fichaRadar() {
  return [
    'Tipo de gráfico: radar. El eje son competencias (o fases) y cada serie es un porcentaje de logro; compara la forma de las series, no solo promedios.',
    'Identifica el perfil: parejo (todas las competencias en rango similar) o desigual (dispersión amplia entre la más alta y la más baja).',
    'En analysis_text menciona solo las 3 competencias más críticas (mayor brecha bajo el umbral) y, si corresponde, 1 destacada. Indica cuántas competencias están bajo el umbral del total. No listes todas las competencias. Esto prevalece sobre Cifras y datos cuando hay muchas competencias.'
  ].join(' ');
};
