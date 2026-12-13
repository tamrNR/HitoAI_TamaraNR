// utils/sanitizarContexto.js
// Elimina datos personales del alumno (nombre, RUT, id) antes de enviar
// el contexto a OpenAI o guardarlo en ai_analisis.

// Coincidencia exacta sin mayúsculas. NO usar subcadena: borraría
// claves legítimas como 'ruta', 'nAlumnos' o 'totalAlumnos'.
const CLAVES_SENSIBLES = new Set([
  'alumno', 'alumnonombre', 'nombre', 'apellido', 'rut',
  'idestudiante', 'estudiante', 'nombreestudiante',
  'rutalumno', 'rutestudiante', 'nombrecompleto', 'nombrealumno',
  'idalumno', 'rutdelalumno', 'run', 'dni'
]);
const CLAVES_INDIVIDUAL = ['alumno', 'alumnoNombre', 'idEstudiante', 'estudiante', 'nombreEstudiante'];
// Valores centinela que el frontend usa para "curso completo": no son un alumno real.
const SENTINELAS_CURSO = new Set(['__curso__']);

function esClaveSensible(key) {
  return CLAVES_SENSIBLES.has(String(key).toLowerCase());
}

function esValorAlumno(v) {
  return v !== undefined && v !== null && v !== ''
    && !SENTINELAS_CURSO.has(String(v).trim().toLowerCase());
}

function limpiar(valor) {
  if (Array.isArray(valor)) return valor.map(limpiar);
  if (valor && typeof valor === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(valor)) {
      if (esClaveSensible(k)) continue;
      out[k] = limpiar(v);
    }
    return out;
  }
  return valor;
}

function tieneAlumno(context) {
  // '__CURSO__' es el centinela de "curso completo": gana sobre cualquier otra clave
  const alumno = context.alumno;
  if (alumno !== undefined && alumno !== null
      && SENTINELAS_CURSO.has(String(alumno).trim().toLowerCase())) {
    return false;
  }
  return CLAVES_INDIVIDUAL.some(k => esValorAlumno(context[k])) || context.modo === 'individual';
}

function sanitizarContexto(context) {
  if (!context || typeof context !== 'object' || Array.isArray(context)) {
    return { modo: 'curso' };
  }
  const modo = tieneAlumno(context) ? 'individual' : 'curso';
  const limpio = limpiar(context);
  limpio.modo = modo;
  // 'rol' no es dato personal del alumno: se conserva (lo fija el backend desde el JWT)
  if (limpio.rol !== undefined && limpio.rol !== null) {
    limpio.rol = String(limpio.rol);
  }
  return limpio;
}

module.exports = { sanitizarContexto };
