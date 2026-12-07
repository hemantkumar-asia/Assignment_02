exports.TokenSetLevenshteinMatcher = exports.DEFAULT_FUZZY_THRESHOLDS = void 0;
exports.normalizeEntityText = normalizeEntityText;
const fastest_levenshtein_1 = require("fastest-levenshtein");
exports.DEFAULT_FUZZY_THRESHOLDS = {
    candidateThreshold: 0.85,
    reviewThreshold: 0.72,
    ambiguityMargin: 0.05,
    minTokenLength: 3,
};
function normalizeEntityText(raw) {
    return raw
        .toUpperCase()
        .replace(/\b\d{4,}[X*]+\d{2,}\b/g, ' ')
        .replace(/\b(UPI|DR|CR|NEFT|IMPS|RTGS|POS|ATM|P2M|P2A|VPS|IPS|MBK|TPT|MMT|NACH|ACH|ECS|TRF|RAZORPAY|PAYU|CASHFREE|BILLDESK|PAYTM)\b/g, ' ')
        .replace(/\b\d{6,}\b/g, ' ')
        .replace(/[^A-Z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}
function levenshteinRatio(a, b) {
    if (!a && !b)
        return 1;
    if (!a || !b)
        return 0;
    const maxLen = Math.max(a.length, b.length);
    if (maxLen === 0)
        return 1;
    return 1 - (0, fastest_levenshtein_1.distance)(a, b) / maxLen;
}
function tokenize(text) {
    return text
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length > 0);
}
/**
 * RapidFuzz-compatible TypeScript implementation combining normalized Levenshtein ratio,
 * token-sort ratio, and token-set intersection ratio.
 *
 * Limitations:
 * - Short acronyms (< minTokenLength, e.g. 2-3 chars) have high collision risk and are guarded.
 * - Distinct brands sharing a common prefix (e.g. UBER vs UBER EATS) can score high on token-set
 *   intersection; therefore fuzzy scores NEVER prove identity and always require confirmation.
 * - Transliterated or heavily abbreviated merchant descriptors may fall below reviewThreshold.
 */
class TokenSetLevenshteinMatcher {
    algorithmName = 'TokenSetLevenshteinRatio';
    score(a, b) {
        const normA = normalizeEntityText(a);
        const normB = normalizeEntityText(b);
        if (!normA || !normB)
            return 0;
        if (normA === normB)
            return 1;
        const directRatio = levenshteinRatio(normA, normB);
        const tokensA = tokenize(normA);
        const tokensB = tokenize(normB);
        const sortedA = [...tokensA].sort().join(' ');
        const sortedB = [...tokensB].sort().join(' ');
        const tokenSortRatio = levenshteinRatio(sortedA, sortedB);
        const setA = new Set(tokensA);
        const setB = new Set(tokensB);
        const intersection = [...setA].filter((t) => setB.has(t)).sort();
        const diffA = [...setA].filter((t) => !setB.has(t)).sort();
        const diffB = [...setB].filter((t) => !setA.has(t)).sort();
        let tokenSetRatio = tokenSortRatio;
        if (intersection.length > 0) {
            const base = intersection.join(' ');
            const comboA = [base, ...diffA].join(' ').trim();
            const comboB = [base, ...diffB].join(' ').trim();
            tokenSetRatio = Math.max(levenshteinRatio(base, comboA), levenshteinRatio(base, comboB), levenshteinRatio(comboA, comboB));
            // Penalize one-sided subset matches (e.g., "UBER" vs "UBER EATS") so they stay reviewable
            if (diffA.length !== diffB.length && (diffA.length === 0 || diffB.length === 0)) {
                tokenSetRatio = Math.min(tokenSetRatio, 0.88);
            }
        }
        const combined = Math.max(directRatio, tokenSortRatio, tokenSetRatio);
        return Number(Math.max(0, Math.min(1, combined)).toFixed(4));
    }
    matchBest(query, candidates, thresholds) {
        const cfg = { ...exports.DEFAULT_FUZZY_THRESHOLDS, ...thresholds };
        const normalizedQuery = normalizeEntityText(query);
        if (normalizedQuery.length < cfg.minTokenLength) {
            return {
                matched: false,
                status: 'NO_MATCH',
                bestMatch: null,
                ambiguousCandidates: [],
                evidence: {
                    reason: `Normalized query shorter than minimum token length (${cfg.minTokenLength})`,
                    normalizedQuery,
                    algorithm: this.algorithmName,
                },
            };
        }
        const queryTokens = new Set(tokenize(normalizedQuery));
        const scoredByEntity = new Map();
        for (const candidate of candidates) {
            const normCand = candidate.normalizedText || normalizeEntityText(candidate.text);
            if (normCand.length < cfg.minTokenLength)
                continue;
            const s = this.score(normalizedQuery, normCand);
            if (s < cfg.reviewThreshold)
                continue;
            const matchedTokens = tokenize(normCand).filter((t) => queryTokens.has(t));
            const existing = scoredByEntity.get(candidate.entityId);
            if (!existing || s > existing.score) {
                scoredByEntity.set(candidate.entityId, {
                    candidateId: candidate.id,
                    entityId: candidate.entityId,
                    candidateText: candidate.text,
                    normalizedCandidate: normCand,
                    score: s,
                    algorithm: this.algorithmName,
                    matchedTokens,
                });
            }
        }
        const ranked = Array.from(scoredByEntity.values()).sort((x, y) => y.score - x.score);
        const best = ranked[0] ?? null;
        if (!best) {
            return {
                matched: false,
                status: 'NO_MATCH',
                bestMatch: null,
                ambiguousCandidates: [],
                evidence: {
                    reason: 'No candidate exceeded fuzzy reviewThreshold',
                    normalizedQuery,
                    reviewThreshold: cfg.reviewThreshold,
                    algorithm: this.algorithmName,
                },
            };
        }
        const closeCompetitors = ranked.filter((c) => c.entityId !== best.entityId && best.score - c.score <= cfg.ambiguityMargin);
        const isAmbiguous = closeCompetitors.length > 0 || best.score < cfg.candidateThreshold;
        return {
            matched: true,
            status: isAmbiguous ? 'NEEDS_REVIEW' : 'SUGGESTED',
            bestMatch: best,
            ambiguousCandidates: isAmbiguous ? [best, ...closeCompetitors] : [],
            evidence: {
                algorithm: this.algorithmName,
                normalizedQuery,
                bestScore: best.score,
                candidateThreshold: cfg.candidateThreshold,
                reviewThreshold: cfg.reviewThreshold,
                isAmbiguous,
                competitorCount: closeCompetitors.length,
            },
        };
    }
}
exports.TokenSetLevenshteinMatcher = TokenSetLevenshteinMatcher;
