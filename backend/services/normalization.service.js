var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
exports.parseTransactionDate = parseTransactionDate;
exports.normalizeAmountAndDirection = normalizeAmountAndDirection;
exports.normalizeCurrency = normalizeCurrency;
exports.normalizeDescription = normalizeDescription;
exports.detectPaymentMethod = detectPaymentMethod;
exports.detectLifecycleStatus = detectLifecycleStatus;
exports.extractCounterpartyVpa = extractCounterpartyVpa;
exports.extractReferences = extractReferences;
exports.normalizeTransaction = normalizeTransaction;
exports.normalizeTransactionBatch = normalizeTransactionBatch;
const decimal_js_1 = __importDefault(require("decimal.js"));
const decimal_1 = require("../utils/decimal");
const errors_1 = require("../utils/errors");
const hash_1 = require("../utils/hash");
const MONTHS = {
    JAN: 1,
    FEB: 2,
    MAR: 3,
    APR: 4,
    MAY: 5,
    JUN: 6,
    JUL: 7,
    AUG: 8,
    SEP: 9,
    OCT: 10,
    NOV: 11,
    DEC: 12,
};
const VALID_PAYMENT_METHODS = new Set([
    'UPI',
    'CARD',
    'NEFT',
    'IMPS',
    'RTGS',
    'ATM',
    'CASH',
    'WALLET',
    'AUTO_DEBIT',
    'BANK_TRANSFER',
    'OTHER',
    'UNKNOWN',
]);
const VALID_LIFECYCLE = new Set([
    'PENDING',
    'POSTED',
    'REVERSED',
    'CANCELLED',
]);
function makeUtcDate(year, month, day) {
    if (month < 1 || month > 12 || day < 1 || day > 31) {
        throw new errors_1.ValidationError(`Invalid calendar date components: ${year}-${month}-${day}`);
    }
    const dt = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
    if (dt.getUTCFullYear() !== year ||
        dt.getUTCMonth() !== month - 1 ||
        dt.getUTCDate() !== day) {
        throw new errors_1.ValidationError(`Non-existent calendar date: ${year}-${month}-${day}`);
    }
    return dt;
}
function parseTransactionDate(raw) {
    if (raw === null || raw === undefined || raw === '') {
        throw new errors_1.ValidationError('Transaction date is required');
    }
    if (raw instanceof Date) {
        if (Number.isNaN(raw.getTime())) {
            throw new errors_1.ValidationError('Invalid Date instance');
        }
        const isoDay = raw.toISOString().slice(0, 10);
        return {
            rawDate: raw.toISOString(),
            transactionDate: raw,
            postedDate: new Date(`${isoDay}T00:00:00.000Z`),
            postedDateIso: isoDay,
        };
    }
    if (typeof raw === 'number') {
        if (!Number.isFinite(raw)) {
            throw new errors_1.ValidationError('Invalid numeric timestamp');
        }
        const ms = raw < 1e12 ? raw * 1000 : raw;
        const dt = new Date(ms);
        if (Number.isNaN(dt.getTime())) {
            throw new errors_1.ValidationError(`Invalid epoch timestamp: ${raw}`);
        }
        const isoDay = dt.toISOString().slice(0, 10);
        return {
            rawDate: String(raw),
            transactionDate: dt,
            postedDate: new Date(`${isoDay}T00:00:00.000Z`),
            postedDateIso: isoDay,
        };
    }
    const trimmed = raw.trim();
    if (!trimmed) {
        throw new errors_1.ValidationError('Transaction date cannot be blank');
    }
    // ISO-8601 date or datetime: YYYY-MM-DD or YYYY/MM/DD
    const isoMatch = trimmed.match(/^(\d{4})[-/](\d{2})[-/](\d{2})(?:[T\s].*)?$/);
    if (isoMatch) {
        const dt = new Date(trimmed.includes('/') ? trimmed.replace(/\//g, '-') : trimmed);
        if (!Number.isNaN(dt.getTime())) {
            const year = Number(isoMatch[1]);
            const month = Number(isoMatch[2]);
            const day = Number(isoMatch[3]);
            const postedDate = makeUtcDate(year, month, day);
            return {
                rawDate: trimmed,
                transactionDate: dt,
                postedDate,
                postedDateIso: postedDate.toISOString().slice(0, 10),
            };
        }
    }
    // DD-MMM-YYYY or DD MMM, YYYY with optional HH:MM AM/PM (e.g. "15-Jan-2026" or "06 Jun, 2026 09:20 AM")
    const dmmmyMatch = trimmed.match(/^(\d{1,2})[-\s/]([A-Za-z]{3})[,\s/-]+(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?$/i);
    if (dmmmyMatch) {
        const day = Number(dmmmyMatch[1]);
        const mon = MONTHS[dmmmyMatch[2].toUpperCase()];
        const year = Number(dmmmyMatch[3]);
        if (!mon) {
            throw new errors_1.ValidationError(`Unknown month abbreviation in date: "${trimmed}"`);
        }
        const postedDate = makeUtcDate(year, mon, day);
        let hour = dmmmyMatch[4] ? Number(dmmmyMatch[4]) : 0;
        const min = dmmmyMatch[5] ? Number(dmmmyMatch[5]) : 0;
        const sec = dmmmyMatch[6] ? Number(dmmmyMatch[6]) : 0;
        const ampm = dmmmyMatch[7]?.toUpperCase();
        if (ampm === 'PM' && hour < 12)
            hour += 12;
        if (ampm === 'AM' && hour === 12)
            hour = 0;
        const transactionDate = new Date(Date.UTC(year, mon - 1, day, hour, min, sec, 0));
        return {
            rawDate: trimmed,
            transactionDate,
            postedDate,
            postedDateIso: postedDate.toISOString().slice(0, 10),
        };
    }
    // DD/MM/YYYY or DD-MM-YYYY (with fallback to MM/DD/YYYY if middle > 12)
    const slashMatch = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
    if (slashMatch) {
        const p1 = Number(slashMatch[1]);
        const p2 = Number(slashMatch[2]);
        let year = Number(slashMatch[3]);
        if (year < 100)
            year += 2000;
        let day = p1;
        let month = p2;
        if (p2 > 12 && p1 <= 12) {
            // Unambiguous MM/DD/YYYY
            month = p1;
            day = p2;
        }
        const postedDate = makeUtcDate(year, month, day);
        const hour = slashMatch[4] ? Number(slashMatch[4]) : 0;
        const min = slashMatch[5] ? Number(slashMatch[5]) : 0;
        const sec = slashMatch[6] ? Number(slashMatch[6]) : 0;
        const transactionDate = new Date(Date.UTC(year, month - 1, day, hour, min, sec, 0));
        return {
            rawDate: trimmed,
            transactionDate,
            postedDate,
            postedDateIso: postedDate.toISOString().slice(0, 10),
        };
    }
    // General fallback for RFC2822 / JS Date strings
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
        throw new errors_1.ValidationError(`Unrecognized transaction date format: "${trimmed}"`);
    }
    const isoDay = parsed.toISOString().slice(0, 10);
    return {
        rawDate: trimmed,
        transactionDate: parsed,
        postedDate: new Date(`${isoDay}T00:00:00.000Z`),
        postedDateIso: isoDay,
    };
}
function normalizeDirectionValue(dir) {
    if (!dir)
        return null;
    const upper = dir.trim().toUpperCase();
    if (upper === 'DEBIT' || upper === 'DR' || upper === 'D' || upper === 'OUT' || upper === 'WITHDRAWAL') {
        return 'DEBIT';
    }
    if (upper === 'CREDIT' || upper === 'CR' || upper === 'C' || upper === 'IN' || upper === 'DEPOSIT') {
        return 'CREDIT';
    }
    throw new errors_1.ValidationError(`Invalid transaction direction: "${dir}"`);
}
function hasNonEmptyValue(val) {
    if (val === null || val === undefined)
        return false;
    if (typeof val === 'string' && val.trim() === '')
        return false;
    return true;
}
function normalizeAmountAndDirection(input) {
    const hasDebit = hasNonEmptyValue(input.debitAmount);
    const hasCredit = hasNonEmptyValue(input.creditAmount);
    if (hasDebit || hasCredit) {
        const debitDec = hasDebit ? (0, decimal_1.parseMoney)(input.debitAmount, 'debitAmount') : new decimal_js_1.default(0);
        const creditDec = hasCredit ? (0, decimal_1.parseMoney)(input.creditAmount, 'creditAmount') : new decimal_js_1.default(0);
        if (debitDec.lt(0) || creditDec.lt(0)) {
            throw new errors_1.ValidationError('Separate debitAmount and creditAmount must be non-negative');
        }
        if (debitDec.gt(0) && creditDec.gt(0)) {
            throw new errors_1.ValidationError('Transaction cannot have both positive debitAmount and creditAmount');
        }
        if (debitDec.gt(0)) {
            return { amount: (0, decimal_1.formatMoney)(debitDec), direction: 'DEBIT' };
        }
        if (creditDec.gt(0)) {
            return { amount: (0, decimal_1.formatMoney)(creditDec), direction: 'CREDIT' };
        }
        throw new errors_1.ValidationError('Transaction must specify a strictly positive debitAmount or creditAmount');
    }
    if (!hasNonEmptyValue(input.amount)) {
        throw new errors_1.ValidationError('Transaction amount is required (missing values cannot be treated as zero)');
    }
    let rawAmountInput = input.amount;
    let inferredDirFromAmount = null;
    if (typeof rawAmountInput === 'string') {
        const suffixMatch = rawAmountInput.trim().match(/^(.+?)\s+(DR|CR|DEBIT|CREDIT)$/i);
        if (suffixMatch) {
            rawAmountInput = suffixMatch[1].trim();
            inferredDirFromAmount = suffixMatch[2].toUpperCase().startsWith('CR') ? 'CREDIT' : 'DEBIT';
        }
    }
    const parsedAmount = (0, decimal_1.parseMoney)(rawAmountInput, 'amount');
    const explicitDir = normalizeDirectionValue(input.direction) ?? inferredDirFromAmount;
    if (parsedAmount.eq(0)) {
        throw new errors_1.ValidationError('Transaction amount must be non-zero');
    }
    if (parsedAmount.lt(0)) {
        // Negative signed amount represents debit unless explicitly contradicted
        if (explicitDir === 'CREDIT') {
            throw new errors_1.ValidationError('Negative amount conflicts with CREDIT direction');
        }
        return { amount: (0, decimal_1.formatMoney)(parsedAmount.abs()), direction: 'DEBIT' };
    }
    if (!explicitDir) {
        throw new errors_1.ValidationError('Transaction direction (DEBIT or CREDIT) is required when amount is unsigned');
    }
    (0, decimal_1.parsePositiveMoney)(parsedAmount, 'amount');
    return { amount: (0, decimal_1.formatMoney)(parsedAmount), direction: explicitDir };
}
function normalizeCurrency(currency) {
    if (!currency || !currency.trim()) {
        return 'INR';
    }
    const upper = currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(upper)) {
        throw new errors_1.ValidationError(`Invalid ISO-4217 currency code: "${currency}"`);
    }
    return upper;
}
function normalizeDescription(raw) {
    return raw
        .trim()
        .replace(/[\r\n\t]+/g, ' ')
        .replace(/[|/\\]+/g, ' ')
        .replace(/\s+/g, ' ')
        .toUpperCase()
        .trim();
}
function detectPaymentMethod(explicit, normalizedDesc, sourceType) {
    if (explicit) {
        const upper = explicit.trim().toUpperCase();
        if (VALID_PAYMENT_METHODS.has(upper)) {
            return upper;
        }
    }
    if (sourceType === 'UPI_EXPORT' || /\bUPI\b/.test(normalizedDesc) || /@[A-Z0-9]+/.test(normalizedDesc)) {
        return 'UPI';
    }
    if (/\bATM\b/.test(normalizedDesc) || /\bCASH\s+WDL\b/.test(normalizedDesc)) {
        return 'ATM';
    }
    if (/\bNEFT\b/.test(normalizedDesc))
        return 'NEFT';
    if (/\bIMPS\b/.test(normalizedDesc))
        return 'IMPS';
    if (/\bRTGS\b/.test(normalizedDesc))
        return 'RTGS';
    if (/\b(ACH|ECS|NACH|AUTOPAY|AUTO\s*DEBIT)\b/.test(normalizedDesc))
        return 'AUTO_DEBIT';
    if (sourceType === 'CREDIT_CARD_STATEMENT' ||
        /\b(POS|VISA|MASTERCARD|RUPAY|CARD)\b/.test(normalizedDesc)) {
        return 'CARD';
    }
    if (/\bWALLET\b/.test(normalizedDesc))
        return 'WALLET';
    return 'UNKNOWN';
}
function detectLifecycleStatus(explicit, statusHint, normalizedDesc) {
    const candidate = (explicit ?? statusHint)?.trim().toUpperCase();
    if (candidate && VALID_LIFECYCLE.has(candidate)) {
        return candidate;
    }
    if (/\b(PENDING|AUTH\s+HOLD|UNSETTLED)\b/.test(normalizedDesc)) {
        return 'PENDING';
    }
    if (/\b(CANCELLED|CANCELED|VOIDED)\b/.test(normalizedDesc)) {
        return 'CANCELLED';
    }
    if (/\b(REV|REVERSAL|REVERSED|CHARGEBACK)\b/.test(normalizedDesc)) {
        return 'REVERSED';
    }
    return 'POSTED';
}
function extractCounterpartyVpa(explicitVpa, rawDesc) {
    if (explicitVpa && explicitVpa.trim()) {
        return explicitVpa.trim().toLowerCase();
    }
    const match = rawDesc.match(/\b([a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+)\b/);
    return match?.[1] ? match[1].toLowerCase() : null;
}
function extractReferences(input, rawDesc, contextScope) {
    const refs = [];
    const seen = new Set();
    const pushRef = (idType, value) => {
        if (!value)
            return;
        const rawValue = value.trim();
        if (!rawValue)
            return;
        const normalizedValue = rawValue.toUpperCase();
        const key = `${idType}:${normalizedValue}`;
        if (seen.has(key))
            return;
        seen.add(key);
        refs.push({ idType, rawValue, normalizedValue, contextScope });
    };
    pushRef('UTR', input.utr);
    pushRef('RRN', input.rrn);
    pushRef('BANK_REF', input.bankRef);
    pushRef('PROVIDER_TXN_ID', input.providerTxnId);
    pushRef('ORDER_ID', input.orderId);
    pushRef('CHEQUE_NO', input.chequeNo);
    // Extract from description if not explicitly supplied
    const utrMatch = rawDesc.match(/\b(?:UTR[:\s/-]*)([A-Z0-9]{10,22})\b/i);
    if (utrMatch?.[1]) {
        pushRef('UTR', utrMatch[1]);
    }
    const upiTxnIdMatch = rawDesc.match(/\bUPI\s+(?:Transaction\s+ID|Txn\s+ID|Ref(?:\s+No)?)[:\s-]*(\d{12})\b/i);
    if (upiTxnIdMatch?.[1]) {
        pushRef('UTR', upiTxnIdMatch[1]);
    }
    const upiSlashRef = rawDesc.match(/\bUPI\/(?:DR|CR)?\/(\d{12})\b/i);
    if (upiSlashRef?.[1]) {
        pushRef('UTR', upiSlashRef[1]);
    }
    const rrnMatch = rawDesc.match(/\b(?:RRN[:\s/-]*)(\d{12})\b/i);
    if (rrnMatch?.[1]) {
        pushRef('RRN', rrnMatch[1]);
    }
    const bankRefMatch = rawDesc.match(/\b(?:REF[:\s/-]*)([A-Z0-9-]{6,24})\b/i);
    if (bankRefMatch?.[1]) {
        pushRef('BANK_REF', bankRefMatch[1]);
    }
    const orderMatch = rawDesc.match(/\b(?:ORD(?:ER)?[:\s#-]*)([A-Z0-9-]{6,24})\b/i);
    if (orderMatch?.[1]) {
        pushRef('ORDER_ID', orderMatch[1]);
    }
    if (input.paymentReference && input.paymentReference.trim()) {
        const trimmed = input.paymentReference.trim();
        if (!refs.some((r) => r.normalizedValue === trimmed.toUpperCase())) {
            pushRef('BANK_REF', trimmed);
        }
    }
    const primaryRef = refs.find((r) => r.idType === 'UTR')?.normalizedValue ??
        refs.find((r) => r.idType === 'RRN')?.normalizedValue ??
        refs.find((r) => r.idType === 'BANK_REF')?.normalizedValue ??
        refs.find((r) => r.idType === 'PROVIDER_TXN_ID')?.normalizedValue ??
        refs[0]?.normalizedValue ??
        null;
    return { paymentReference: primaryRef, references: refs };
}
function normalizeTransaction(input) {
    if (!input.userId || !input.userId.trim()) {
        throw new errors_1.ValidationError('userId is required for transaction normalization');
    }
    if (!input.accountId || !input.accountId.trim()) {
        throw new errors_1.ValidationError('accountId is required for transaction normalization');
    }
    const warnings = [];
    const rawDesc = (input.description ?? input.narration ?? '').trim();
    if (!rawDesc) {
        throw new errors_1.ValidationError('Transaction description or narration is required');
    }
    const dateInfo = parseTransactionDate(input.date ?? input.timestamp);
    const { amount, direction } = normalizeAmountAndDirection(input);
    const currency = normalizeCurrency(input.currency);
    const normalizedDescription = normalizeDescription(rawDesc);
    const paymentMethod = detectPaymentMethod(input.paymentMethod, normalizedDescription, input.sourceType);
    const reportedLifecycle = detectLifecycleStatus(input.reportedLifecycle, input.status, normalizedDescription);
    const providerCode = input.providerCode?.trim().toUpperCase() || null;
    const contextScope = `${providerCode ?? input.sourceType}:${input.accountId}`;
    const { paymentReference, references } = extractReferences(input, rawDesc, contextScope);
    const counterpartyVpa = extractCounterpartyVpa(input.counterpartyVpa, rawDesc);
    const counterpartyRaw = input.counterparty?.trim() || null;
    if (!paymentReference) {
        warnings.push('No strong payment reference found; fallback identification matching may apply');
    }
    const rawPayload = input.rawPayload ?? JSON.parse(JSON.stringify(input));
    const sourceRowRef = input.sourceRowRef?.trim() ||
        (0, hash_1.computeDocumentChecksum)({
            sourceType: input.sourceType,
            rawDate: dateInfo.rawDate,
            rawDesc,
            amount,
            direction,
            paymentReference,
        }).slice(0, 24);
    const strictFingerprint = (0, hash_1.computeStrictFingerprint)({
        userId: input.userId,
        accountId: input.accountId,
        sourceType: input.sourceType,
        postedDate: dateInfo.postedDateIso,
        amount,
        currency,
        direction,
        paymentReference,
        rawDescription: rawDesc,
        sourceRowRef,
    });
    const semanticFingerprint = (0, hash_1.computeSemanticFingerprint)({
        userId: input.userId,
        postedDate: dateInfo.postedDateIso,
        amount,
        currency,
        direction,
        normalizedDescription,
        counterpartyVpa,
    });
    const normalized = {
        userId: input.userId,
        accountId: input.accountId,
        sourceDocumentId: input.sourceDocumentId ?? null,
        sourceRowRef,
        sourceType: input.sourceType,
        rawDescription: rawDesc,
        normalizedDescription,
        rawDate: dateInfo.rawDate,
        transactionDate: dateInfo.transactionDate,
        postedDate: dateInfo.postedDate,
        postedDateIso: dateInfo.postedDateIso,
        amount,
        currency,
        direction,
        paymentMethod,
        reportedLifecycle,
        paymentReference,
        extractedReferences: references,
        counterpartyRaw,
        counterpartyVpa,
        providerCode,
        strictFingerprint,
        semanticFingerprint,
        rawPayload,
    };
    return { normalized, warnings };
}
function normalizeTransactionBatch(inputs) {
    const succeeded = [];
    const failed = [];
    inputs.forEach((item, index) => {
        try {
            succeeded.push(normalizeTransaction(item));
        }
        catch (err) {
            failed.push({
                index,
                sourceRowRef: item.sourceRowRef ?? `row-${index}`,
                error: err instanceof Error ? err.message : 'Unknown normalization error',
            });
        }
    });
    return { succeeded, failed };
}
