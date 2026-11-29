'use strict';
// Los servicios que las pruebas arrancan en otro PID reciben un entorno mínimo y explícito.
// Si la ejecución mide cobertura V8, el proceso hijo debe escribir en el mismo directorio;
// sin medición no se añade ninguna variable.
function coverageEnv(env = process.env) {
    return env.NODE_V8_COVERAGE ? { NODE_V8_COVERAGE: env.NODE_V8_COVERAGE } : {};
}

module.exports = { coverageEnv };
