/**
 * USAN **service** credentials from Worker env (`USAN_SERVICE_*` / `NGEN_*` / `USAN_*` aliases).
 * These are the only nGen login used by poll, detail, and renew.
 */

function getUsanServiceCredentialsFromEnv() {
    const user = (
        process.env.USAN_SERVICE_USERNAME ||
        process.env.NGEN_USER ||
        process.env.USAN_USER ||
        ''
    ).trim();
    const pass =
        process.env.USAN_SERVICE_PASSWORD || process.env.NGEN_PASS || process.env.USAN_PASS || '';
    return { user, pass };
}

function hasUsanServiceCredentialsInEnv() {
    const { user, pass } = getUsanServiceCredentialsFromEnv();
    return Boolean(user && pass);
}

module.exports = {
    getUsanServiceCredentialsFromEnv,
    hasUsanServiceCredentialsInEnv,
};
