exports.getCollectivePseudonymSecret = getCollectivePseudonymSecret;
exports.derivePseudonymousContributorKey = derivePseudonymousContributorKey;
exports.sanitizeContextTokens = sanitizeContextTokens;
exports.deriveContributionScopeAndContext = deriveContributionScopeAndContext;
exports.computeContributionDedupKey = computeContributionDedupKey;
const node_crypto_1 = require("node:crypto");
const hash_1 = require("../utils/hash");
const fuzzy_matcher_1 = require("./fuzzy-matcher");
const KNOWN_INSECURE_SECRETS = new Set([
    'smartspend-collective-pseudonym-dev-secret-distinct-from-auth-64chars',
    'change-me',
    'change_me_in_production_32_characters_minimum',
    'secret',
]);
const CONTEXT_STOP_WORDS = new Set([
    'UPI',
    'DR',
    'CR',
    'IMPS',
    'NEFT',
    'RTGS',
    'POS',
    'ATM',
    'PAID',
    'TO',
    'FROM',
    'BY',
    'REF',
    'UTR',
    'RRN',
    'TXN',
    'ORDER',
    'ORD',
    'PAYMENT',
    'PAY',
    'INDIA',
    'PVT',
    'LTD',
    'LIMITED',
    'STATE',
    'BANK',
    'OF',
    'HDFC',
    'SBI',
    'ICICI',
    'AXIS',
]);
function getCollectivePseudonymSecret() {
    const configured = process.env.COLLECTIVE_PSEUDONYM_SECRET?.trim();
    const authSecret = process.env.AUTH_SECRET?.trim();
    if (!configured) {
        throw new Error('COLLECTIVE_PSEUDONYM_SECRET environment variable (min 32 chars, separate from AUTH_SECRET) is required for collective pseudonymization');
    }
    if (configured.length < 32) {
        throw new Error('COLLECTIVE_PSEUDONYM_SECRET must be at least 32 characters');
    }
    if (/^(.)\1+$/.test(configured) || KNOWN_INSECURE_SECRETS.has(configured.toLowerCase())) {
        throw new Error('COLLECTIVE_PSEUDONYM_SECRET uses a weak or placeholder value');
    }
    if (authSecret && configured === authSecret) {
        throw new Error('COLLECTIVE_PSEUDONYM_SECRET must be distinct from AUTH_SECRET');
    }
    return configured;
}
/**
 * Generates a deterministic HMAC-SHA256 pseudonymized contributor identifier.
 * Note: This is pseudonymized (reversible under key or recomputable per userId for
 * consent withdrawal & per-user caps), never claiming true cryptographic anonymity.
 */
function derivePseudonymousContributorKey(userId, keyVersion = 1) {
    const secret = getCollectivePseudonymSecret();
    return (0, node_crypto_1.createHmac)('sha256', secret).update(`v${keyVersion}:${userId}`, 'utf8').digest('hex');
}
/**
 * Removes raw PII, account numbers, UPI VPAs, UTR/RRN codes, emails, and transaction IDs
 * from descriptions so no personally identifying details ever enter collective contributions.
 */
function sanitizeContextTokens(rawText) {
    const withoutPii = rawText
        .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\b/g, ' ') // Emails & VPAs
        .replace(/\b\d{4,}\b/g, ' ') // UTRs, phones, masked card/account numbers, amounts
        .replace(/\b(?:UTR|RRN|ORD|ORDER|REF|TXN)[:\s#/-]*[A-Z0-9-]+\b/gi, ' ');
    const cleaned = (0, fuzzy_matcher_1.normalizeEntityText)(withoutPii);
    const seen = new Set();
    const tokens = [];
    for (const tok of cleaned.split(/\s+/)) {
        const t = tok.trim();
        if (t.length < 3 || /^\d+$/.test(t) || CONTEXT_STOP_WORDS.has(t))
            continue;
        if (!seen.has(t)) {
            seen.add(t);
            tokens.push(t);
        }
        if (tokens.length >= 6)
            break;
    }
    return tokens;
}
/**
 * Enforces Section 5 contribution scope safety:
 * Never generalizes a specific contextual/product purchase into MERCHANT_WIDE.
 */
function deriveContributionScopeAndContext(params) {
    const rawTokens = sanitizeContextTokens(`${params.rawDescription} ${params.normalizedDescription}`);
    const merchantTokens = params.normalizedMerchantKey
        ? new Set(sanitizeContextTokens(params.normalizedMerchantKey))
        : new Set();
    const contextOnlyTokens = rawTokens.filter((t) => !merchantTokens.has(t));
    // If transaction contains product or extra contextual cues, never generalize to MERCHANT_WIDE!
    if (params.normalizedMerchantKey && (params.productSlug || contextOnlyTokens.length > 0)) {
        const suffix = params.productSlug
            ? `PROD:${params.productSlug.toUpperCase()}`
            : contextOnlyTokens.join('_');
        return {
            scope: 'MERCHANT_CONTEXT',
            contextKey: `${params.normalizedMerchantKey}::${suffix}`.slice(0, 255),
            contextTokens: contextOnlyTokens,
        };
    }
    if (!params.normalizedMerchantKey && params.productSlug) {
        return {
            scope: 'PRODUCT_TO_CATEGORY',
            contextKey: `PROD:${params.productSlug.toUpperCase()}`.slice(0, 255),
            contextTokens: rawTokens,
        };
    }
    if (params.normalizedMerchantKey &&
        params.requestedScope === 'MERCHANT_WIDE' &&
        contextOnlyTokens.length === 0 &&
        !params.productSlug) {
        return {
            scope: 'MERCHANT_WIDE',
            contextKey: `MERCHANT:${params.normalizedMerchantKey}`.slice(0, 255),
            contextTokens: rawTokens,
        };
    }
    // Fallback for local/unseeded merchants or generic single entries: scoped strictly to narration pattern
    const patternTokens = rawTokens.length > 0 ? rawTokens : ['GENERIC'];
    return {
        scope: 'NARRATION_PATTERN',
        contextKey: `PATTERN:${patternTokens.join('_')}`.slice(0, 255),
        contextTokens: patternTokens,
    };
}
/**
 * Computes deduplication key scoped cleanly to contributor + source transaction + category + scope.
 */
function computeContributionDedupKey(params) {
    return (0, hash_1.sha256Hex)([
        params.contributorKey,
        params.canonicalTransactionId,
        params.categoryId,
        params.contributionScope,
        params.contextKey,
    ].join('|'));
}
