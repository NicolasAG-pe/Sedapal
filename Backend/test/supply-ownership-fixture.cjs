'use strict';

const { createSupplyOwnership, isSupply } = require('../supply-ownership');
const dniFor = supply => supply.slice(1);
const fixtureEnv = {
    SUPPLY_OWNERSHIP_KEY: require('node:crypto').randomBytes(32).toString('base64'),
    SUPPLY_OWNERSHIP_DEMO: '1',
    NODE_ENV: 'test'
};

async function authorizeSupply(pool, supply, env = fixtureEnv, { email = null, synthetic = true } = {}) {
    if (!isSupply(supply)) return;
    const digest = createSupplyOwnership(env).digest(supply, dniFor(supply));
    await pool.query(`INSERT INTO padron_suministros(numero_suministro,dni_hmac,titular,distrito,zona,sintetico,contacto_autorizado)
        VALUES($1,$2,'Titular de prueba','Ate','Zona fixture',$3,$4) ON CONFLICT DO NOTHING`,
    [supply, digest, synthetic, email]);
}

module.exports = { fixtureEnv, authorizeSupply, dniFor };
