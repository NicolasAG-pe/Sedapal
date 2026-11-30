'use strict';
const helmet = require('helmet');

// Las API de los servicios solo responden JSON, Socket.IO o binarios descargados por fetch:
// ninguna respuesta debe cargar recursos ni incrustarse en otra página.
const API_CSP_DIRECTIVES = Object.freeze({
    defaultSrc: ["'none'"],
    baseUri: ["'none'"],
    formAction: ["'none'"],
    frameAncestors: ["'none'"]
});

function apiSecurityHeaders() {
    return helmet({ contentSecurityPolicy: { useDefaults: false, directives: API_CSP_DIRECTIVES } });
}

module.exports = { API_CSP_DIRECTIVES, apiSecurityHeaders };
