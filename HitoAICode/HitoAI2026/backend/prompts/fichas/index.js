// Mapa tipoGrafico -> función de ficha. Devuelve string o '' si no hay ficha.
const fichas = {
  radar: require('./radar'),
  barras: require('./barras'),
  burbujas: require('./burbujas'),
  heatmap: require('./heatmap'),
  lineas: require('./lineas'),
  evolucion: require('./evolucion'),
  tramos: require('./tramos')
};

module.exports = function fichaPara(tipoGrafico, chart) {
  const clave = tipoGrafico === 'radar_fase' ? 'radar' : tipoGrafico;
  const ficha = fichas[clave];
  if (!ficha) return '';
  const texto = ficha(chart);
  return texto ? `\n\nFicha de gráfico — ${clave}:\n${texto}` : '';
};
