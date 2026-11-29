/**
 * nGen poll / refresh credentials: Worker env service login only
 * (`USAN_SERVICE_USERNAME` / `USAN_SERVICE_PASSWORD` and aliases in usanServiceEnvCreds.cjs).
 */
const { getUsanServiceCredentialsFromEnv } = require('./usanServiceEnvCreds.cjs');
const { createAppError } = require('./appErrors.cjs');

function pacPollCredentialsMode() {
    return 'global';
}

/** @deprecated Env service creds are always used; kept for callers that still import this. */
function ngenGlobalEnvCredsAllowed() {
    return true;
}

/** @deprecated Per-org master accounts were removed with D1. */
async function getMasterNgenPasswordCredentialsForOrg(_db, _organizationId) {
    return null;
}

/**
 * Credentials used for SearchCurrentUserEnquiries + GetCurrentUserEnquiry.
 * @param {unknown} [_db]
 * @param {unknown} [_hubOrganizationId]
 * @returns {Promise<{ user: string, pass: string }|null>}
 */
async function getNgenCredentialsForPoll(_db, _hubOrganizationId) {
    const svc = getUsanServiceCredentialsFromEnv();
    if (svc && svc.user && svc.pass) return { user: svc.user, pass: svc.pass };
    return null;
}

/**
 * @param {unknown} [_db]
 * @param {unknown} [_hubOrganizationId]
 * @returns {Promise<string|null>} user-facing error or null if ok
 */
async function validateNgenPollCanRun(_db, _hubOrganizationId) {
    const svc = getUsanServiceCredentialsFromEnv();
    if (svc && svc.user && svc.pass) return null;
    return createAppError('NGEN_SERVICE_ACCOUNT_MISSING', {
        internalMessage:
            'Set Worker secrets USAN_SERVICE_USERNAME and USAN_SERVICE_PASSWORD (aliases NGEN_USER / NGEN_PASS).',
    });
}

module.exports = {
    pacPollCredentialsMode,
    ngenGlobalEnvCredsAllowed,
    getMasterNgenPasswordCredentialsForOrg,
    getNgenCredentialsForPoll,
    validateNgenPollCanRun,
};
