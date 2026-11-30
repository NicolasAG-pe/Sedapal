'use strict';
// Convierte la cobertura V8 capturada en el navegador (HIDRO_BROWSER_COVERAGE_DIR) a LCOV.
// Solo atribuye cobertura a un archivo del repositorio cuando el código que ejecutó el navegador
// es idéntico byte a byte a ese archivo; lo demás (HTML en línea, vendor, configuración generada)
// se descarta y se informa. Uso: node scripts/test/browser-coverage.cjs <dir-crudo> <salida.lcov>
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const v8ToIstanbul = require('v8-to-istanbul');
const libCoverage = require('istanbul-lib-coverage');
const libReport = require('istanbul-lib-report');
const reports = require('istanbul-reports');

const root = path.resolve(__dirname, '../..');
const SOURCE_DIRS = ['Admin/assets/js', 'Frontend/assets/js', 'Shared'];
const sha = text => crypto.createHash('sha256').update(text).digest('hex');

function repositoryIndex(base = root) {
    const index = new Map();
    for (const dir of SOURCE_DIRS) {
        const absolute = path.join(base, dir);
        if (!fs.existsSync(absolute)) continue;
        for (const name of fs.readdirSync(absolute)) {
            if (!name.endsWith('.js')) continue;
            const file = path.join(absolute, name);
            index.set(name + ':' + sha(fs.readFileSync(file, 'utf8')), file);
        }
    }
    return index;
}

function locate(index, url, source) {
    const name = path.posix.basename(new URL(url).pathname);
    return index.get(name + ':' + sha(source)) || null;
}

async function convert(rawDir, output, base = root) {
    const index = repositoryIndex(base);
    const map = libCoverage.createCoverageMap({});
    const skipped = new Set();
    for (const name of fs.readdirSync(rawDir).filter(file => file.endsWith('.json')).sort()) {
        for (const script of JSON.parse(fs.readFileSync(path.join(rawDir, name), 'utf8'))) {
            const file = locate(index, script.url, script.source);
            if (!file) { skipped.add(new URL(script.url).pathname); continue; }
            const converter = v8ToIstanbul(file, 0, { source: script.source });
            await converter.load();
            converter.applyCoverage(script.functions);
            map.merge(converter.toIstanbul());
        }
    }
    const context = libReport.createContext({ dir: path.dirname(output), coverageMap: map, defaultSummarizer: 'flat',
        sourceFinder: file => fs.readFileSync(file, 'utf8') });
    reports.create('lcovonly', { file: path.basename(output), projectRoot: base }).execute(context);
    return { files: map.files().map(file => path.relative(base, file)).sort(), skipped: [...skipped].sort() };
}

if (require.main === module) {
    const [rawDir, output] = process.argv.slice(2);
    if (!rawDir || !output) {
        console.error('Uso: node scripts/test/browser-coverage.cjs <dir-crudo> <salida.lcov>');
        process.exit(2);
    }
    convert(path.resolve(rawDir), path.resolve(output)).then(result => {
        console.log(JSON.stringify(result, null, 2));
    }, error => { console.error(error.message); process.exit(1); });
}

module.exports = { convert, locate, repositoryIndex };
