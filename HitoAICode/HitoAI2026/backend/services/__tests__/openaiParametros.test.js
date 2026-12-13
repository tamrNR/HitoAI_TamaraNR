// ===============================
// Parámetros de la llamada a OpenAI: max_output_tokens y reasoning.effort
// ===============================
import assert from 'node:assert';
import { createRequire } from 'node:module';
import { generarAnalisisDesdeDatos } from '../openai.service.js';

const require = createRequire(import.meta.url);

console.log('Ejecutando: parámetros OpenAI (max_output_tokens, reasoning)...\n');

const modelPrevio = process.env.OPENAI_MODEL;
process.env.OPENAI_MODEL = 'gpt-6.1-terra';

let enviado = null;
const mock = {
  responses: {
    create: async (args) => {
      enviado = args;
      return { output_text: '{"analysis_text":"ok","recommendations":[],"alerts":[]}' };
    }
  }
};

await generarAnalisisDesdeDatos(
  { chart: { x: { values: ['CD1'] }, series: [{ name: 'Alumno', values: [70] }] }, context: { umbral: 60 } },
  mock
);

assert.ok(enviado, 'debió llamarse a responses.create');
assert.strictEqual(enviado.max_output_tokens, 4000, 'análisis individual: max_output_tokens 4000');
assert.deepStrictEqual(enviado.reasoning, { effort: 'low' }, "reasoning.effort 'low' para gpt-5*");
assert.strictEqual(enviado.text.format.strict, true);
console.log('✅ Análisis individual: max_output_tokens=4000, reasoning.effort=low\n');

// Con un modelo no-gpt-5 no se envía reasoning
enviado = null;
process.env.OPENAI_MODEL = 'gpt-4o';
await generarAnalisisDesdeDatos(
  { chart: { x: { values: ['CD1'] }, series: [{ name: 'Alumno', values: [70] }] }, context: {} },
  mock
);
assert.strictEqual(enviado.max_output_tokens, 4000);
assert.ok(!('reasoning' in enviado), 'modelo no-gpt-5 no recibe reasoning');
console.log('✅ Modelo no-gpt-5: sin reasoning, max_output_tokens se mantiene\n');

process.env.OPENAI_MODEL = modelPrevio;
console.log('PARÁMETROS OPENAI APROBADOS: tope de tokens y effort bajo verificados en la request.');
