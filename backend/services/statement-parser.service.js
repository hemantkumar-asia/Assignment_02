var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
exports.DEFAULT_STATEMENT_PARSER_REGISTRY = exports.StatementParserRegistry = exports.JsonStatementAdapter = exports.MultiSheetSpreadsheetAdapter = exports.GenericLinePdfAdapter = exports.BankTablePdfAdapter = exports.CreditCardPdfAdapter = exports.SbiBankPdfAdapter = exports.GooglePayPdfAdapter = void 0;
exports.isNonTransactionSummaryDescription = isNonTransactionSummaryDescription;
exports.detectStatementFormat = detectStatementFormat;
exports.parseStatementFile = parseStatementFile;
const node_crypto_1 = require("node:crypto");
const pdf_parse_1 = require("pdf-parse");
const XLSX = __importStar(require("xlsx"));
const errors_1 = require("../utils/errors");
const SUMMARY_ROW_RE = /^(?:opening\s+balance|closing\s+balance|brought\s+forward|carried\s+forward|balance\s*(?:b\/f|c\/f)|available\s+balance|ledger\s+balance|total\s+amount\s+due|minimum\s+amount\s+due|payment\s+due|credit\s+limit|available\s+credit|statement\s+summary|total\s+(?:debits?|credits?|withdrawals?|deposits?)|page\s+total)\b/i;
function isNonTransactionSummaryDescription(description) {
    if (!description)
        return false;
    const cleaned = description.trim().replace(/\s+/g, ' ');
    return SUMMARY_ROW_RE.test(cleaned);
}
function detectStatementFormat(fileName, mimeType) {
    const ext = fileName.split('.').pop()?.toLowerCase();
    if (ext === 'pdf' || mimeType === 'application/pdf')
        return 'PDF';
    if (ext === 'csv' || mimeType === 'text/csv')
        return 'CSV';
    if (ext === 'xls' || mimeType === 'application/vnd.ms-excel')
        return 'XLS';
    if (ext === 'xlsx' ||
        mimeType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') {
        return 'XLSX';
    }
    if (ext === 'json' || mimeType === 'application/json')
        return 'JSON';
    throw new errors_1.ValidationError(`Unsupported statement file format for "${fileName}". Supported formats: PDF, CSV, XLS, XLSX, JSON.`);
}
function defaultSourceTypeForFormat(format) {
    if (format === 'PDF')
        return 'UPI_EXPORT';
    if (format === 'CSV' || format === 'XLS' || format === 'XLSX')
        return 'BANK_CSV';
    return 'JSON_FEED';
}
function splitTextIntoPdfPages(parsed) {
    if (Array.isArray(parsed.pages) && parsed.pages.length > 0) {
        return parsed.pages.map((p, idx) => ({
            pageNumber: p.num ?? idx + 1,
            lines: (p.text ?? '')
                .split(/\r?\n/)
                .map((l) => l.trim())
                .filter((l) => l.length > 0),
        }));
    }
    const rawPages = parsed.text.split('\f');
    return rawPages.map((pageText, idx) => ({
        pageNumber: idx + 1,
        lines: pageText
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter((l) => l.length > 0),
    }));
}
exports.GooglePayPdfAdapter = {
    id: 'pdf-google-pay',
    supportedFormats: ['PDF'],
    async parse(ctx) {
        const pages = ctx.pdfPages ?? [];
        const linesWithPage = [];
        for (const p of pages) {
            for (const line of p.lines) {
                linesWithPage.push({ line, pageNumber: p.pageNumber });
            }
        }
        const dateLineRe = /^(\d{2}\s+[A-Za-z]{3},\s+\d{4})$/;
        const timeLineRe = /^(\d{2}:\d{2}\s+(?:AM|PM))$/i;
        const utrLineRe = /^UPI Transaction ID:\s*(\d{12})$/i;
        const bankLineRe = /^Paid (?:by|to)\s+(.+)$/i;
        const amountLineRe = /^₹([\d,]+(?:\.\d{1,2})?)$/;
        const items = [];
        for (let i = 0; i < linesWithPage.length; i++) {
            const current = linesWithPage[i];
            const dateMatch = current.line.match(dateLineRe);
            if (!dateMatch)
                continue;
            const timeMatch = linesWithPage[i + 1]?.line.match(timeLineRe);
            const actionLine = linesWithPage[i + 2]?.line ?? '';
            const utrMatch = linesWithPage[i + 3]?.line.match(utrLineRe);
            const bankMatch = linesWithPage[i + 4]?.line.match(bankLineRe);
            const amountMatch = linesWithPage[i + 5]?.line.match(amountLineRe);
            if (!timeMatch || !utrMatch || !bankMatch || !amountMatch) {
                continue;
            }
            let direction;
            let counterparty;
            if (/^Paid to\s+/i.test(actionLine)) {
                direction = 'DEBIT';
                counterparty = actionLine.replace(/^Paid to\s+/i, '').trim();
            }
            else if (/^Received from\s+/i.test(actionLine)) {
                direction = 'CREDIT';
                counterparty = actionLine.replace(/^Received from\s+/i, '').trim();
            }
            else {
                continue;
            }
            const rowIdx = items.length + 1;
            items.push({
                accountId: ctx.accountId,
                sourceType: ctx.sourceType,
                sourceRowRef: `pdf-gpay-p${current.pageNumber}-row-${rowIdx}`,
                description: `${actionLine} | UPI Transaction ID: ${utrMatch[1]} | ${bankMatch[1]}`,
                date: `${dateMatch[1]} ${timeMatch[1]}`,
                amount: amountMatch[1],
                direction,
                currency: 'INR',
                paymentMethod: 'UPI',
                utr: utrMatch[1],
                counterparty,
                providerCode: 'GPAY',
                rawPayload: {
                    date: dateMatch[1],
                    time: timeMatch[1],
                    actionLine,
                    utr: utrMatch[1],
                    bankLine: bankMatch[1],
                    amount: amountMatch[1],
                    direction,
                    pageNumber: current.pageNumber,
                    rowIdx,
                },
            });
            i += 5;
        }
        if (items.length === 0)
            return null;
        return { items, inferredSourceType: 'UPI_EXPORT' };
    },
};
const DATE_PREFIX_RE = /^(\d{4}[-/]\d{2}[-/]\d{2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|\d{1,2}[-\s][A-Za-z]{3}(?:[-\s,]\s*\d{2,4})?)\s+(.+)$/i;
const SBI_DATE_ONLY_RE = /^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}$/;
const SBI_MONEY_OR_DASH_RE = /^(?:₹|INR)?\s*(?:[\d,]+(?:\.\d{1,2})?|-|--)$/i;
const SBI_TXN_START_RE = /^(?:DEP\s+TFR|WDL\s+TFR|DEBIT\b|CREDIT\b|INTEREST\s+CREDIT\b|BY\s+TRANSFER|TO\s+TRANSFER|ATM\b|CASH\b|NEFT\b|IMPS\b|RTGS\b|POS\b|CHQ\b|BULK\b|FEE\b|CHARGES?\b)/i;
function parseNumericAmountOrZero(raw) {
    const cleaned = (raw ?? '').trim().replace(/^[₹\s]+|INR\s*/gi, '').replace(/\s*(?:CR|DR)$/i, '').trim();
    if (!cleaned || cleaned === '-' || cleaned === '--') {
        return { value: 0, formatted: '0' };
    }
    const normalized = cleaned.replace(/,/g, '');
    const num = Number(normalized);
    if (!Number.isFinite(num) || num <= 0) {
        return { value: 0, formatted: '0' };
    }
    return { value: num, formatted: cleaned };
}
function normalizeSbiDetails(raw) {
    return raw
        .replace(/\r?\n+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}
function buildSbiBatchItem(params) {
    const details = normalizeSbiDetails(params.details);
    if (!details)
        return {};
    if (isNonTransactionSummaryDescription(details)) {
        return {
            skipped: {
                sourceRowRef: `pdf-sbi-p${params.pageNumber}`,
                description: details,
                reason: 'Non-transaction SBI summary row skipped',
            },
        };
    }
    const debit = parseNumericAmountOrZero(params.debitRaw);
    const credit = parseNumericAmountOrZero(params.creditRaw);
    if ((debit.value > 0 && credit.value > 0) || (debit.value === 0 && credit.value === 0)) {
        return {};
    }
    const direction = debit.value > 0 ? 'DEBIT' : 'CREDIT';
    const amount = debit.value > 0 ? debit.formatted : credit.formatted;
    const cleanedRef = (params.refNo ?? '').trim();
    const hasRef = Boolean(cleanedRef && cleanedRef !== '-' && cleanedRef !== '--');
    const upiSlash = details.match(/\bUPI\/(?:DR|CR)?\/(\d{10,20})(?:\/([^/]+))?/i);
    const utr = upiSlash?.[1];
    const counterparty = upiSlash?.[2]?.trim();
    let paymentMethod = 'BANK_TRANSFER';
    if (/\bUPI\b/i.test(details))
        paymentMethod = 'UPI';
    else if (/\bATM\b/i.test(details) && /\b(?:WDL|CASH|WITHDRAWAL)\b/i.test(details))
        paymentMethod = 'ATM';
    else if (/\bNEFT\b/i.test(details))
        paymentMethod = 'NEFT';
    else if (/\bIMPS\b/i.test(details))
        paymentMethod = 'IMPS';
    else if (/\bRTGS\b/i.test(details))
        paymentMethod = 'RTGS';
    else if (/\b(?:ATMCARD|DEBIT\s*CARD|POS|CARD)\b/i.test(details))
        paymentMethod = 'CARD';
    return {
        item: {
            accountId: params.accountId,
            sourceType: params.sourceType,
            sourceRowRef: `pdf-sbi-p${params.pageNumber}-row-${params.rowIdx}`,
            description: details,
            date: params.valueDate.trim(),
            amount,
            direction,
            currency: 'INR',
            paymentMethod,
            ...(utr ? { utr } : {}),
            ...(hasRef ? { bankRef: cleanedRef } : {}),
            ...(counterparty ? { counterparty } : {}),
            rawPayload: {
                ...params.rawPayload,
                valueDate: params.valueDate.trim(),
                balance: (params.balanceRaw ?? '').trim(),
            },
        },
    };
}
function parseSbiFromTables(ctx) {
    const tables = ctx.pdfTables ?? [];
    if (tables.length === 0)
        return null;
    const items = [];
    const skippedSummaryRows = [];
    for (const tbl of tables) {
        let headerIdx = null;
        for (const row of tbl.rows) {
            const normalizedCells = row.map((c) => c.replace(/\s+/g, ' ').trim().toLowerCase());
            const vIdx = normalizedCells.findIndex((c) => /value\s*date/.test(c));
            const dIdx = normalizedCells.findIndex((c) => /\bdetails?\b|\bdescription\b/.test(c));
            const drIdx = normalizedCells.findIndex((c) => /\bdebit\b/.test(c));
            const crIdx = normalizedCells.findIndex((c) => /\bcredit\b/.test(c));
            if (vIdx >= 0 && dIdx >= 0 && drIdx >= 0 && crIdx >= 0) {
                headerIdx = {
                    valueDate: vIdx,
                    postDate: normalizedCells.findIndex((c) => /post\s*date/.test(c)),
                    details: dIdx,
                    refNo: normalizedCells.findIndex((c) => /\bref\b|cheque/.test(c)),
                    debit: drIdx,
                    credit: crIdx,
                    balance: normalizedCells.findIndex((c) => /\bbalance\b/.test(c)),
                };
                continue;
            }
            if (!headerIdx && row.length >= 6) {
                // Default SBI 7-column order if continuation page repeats table without captured header
                const firstCell = (row[0] ?? '').trim();
                if (SBI_DATE_ONLY_RE.test(firstCell)) {
                    headerIdx =
                        row.length >= 7
                            ? { valueDate: 0, postDate: 1, details: 2, refNo: 3, debit: 4, credit: 5, balance: 6 }
                            : { valueDate: 0, postDate: 1, details: 2, refNo: -1, debit: 3, credit: 4, balance: 5 };
                }
            }
            if (!headerIdx)
                continue;
            const valueDate = (row[headerIdx.valueDate] ?? '').trim();
            if (!SBI_DATE_ONLY_RE.test(valueDate))
                continue;
            const rowIdx = items.length + 1;
            const built = buildSbiBatchItem({
                accountId: ctx.accountId,
                sourceType: ctx.explicitSourceType ?? 'BANK_CSV',
                pageNumber: tbl.pageNumber,
                rowIdx,
                valueDate,
                details: row[headerIdx.details] ?? '',
                refNo: headerIdx.refNo >= 0 ? row[headerIdx.refNo] : undefined,
                debitRaw: row[headerIdx.debit],
                creditRaw: row[headerIdx.credit],
                balanceRaw: headerIdx.balance >= 0 ? row[headerIdx.balance] : undefined,
                rawPayload: { tableRow: row, pageNumber: tbl.pageNumber, rowIdx },
            });
            if (built.skipped)
                skippedSummaryRows.push(built.skipped);
            if (built.item)
                items.push(built.item);
        }
    }
    return items.length > 0 ? { items, skippedSummaryRows } : null;
}
function mergeFragmentsByLine(fragments, yTolerance = 3) {
    const sorted = [...fragments].sort((a, b) => a.y - b.y || a.x - b.x);
    const lines = [];
    for (const frag of sorted) {
        const t = frag.text.trim();
        if (!t)
            continue;
        const prev = lines[lines.length - 1];
        if (prev && Math.abs(frag.y - prev.y) <= yTolerance) {
            const gap = frag.x - (prev.x + prev.width);
            prev.text = gap > 2 ? `${prev.text} ${t}` : `${prev.text}${t}`;
            prev.width = Math.max(prev.width, frag.x + frag.width - prev.x);
        }
        else {
            lines.push({ x: frag.x, y: frag.y, width: frag.width, text: t });
        }
    }
    return lines;
}
function findSbiFragmentHeaderY(cleanItems) {
    const headerCandidates = cleanItems.filter((it) => /\b(?:value(?:\s*date)?|post(?:\s*date)?|details|debit|credit|balance)\b/i.test(it.text));
    for (const cand of headerCandidates) {
        const band = cleanItems.filter((it) => Math.abs(it.y - cand.y) <= 22);
        const bandText = band.map((b) => b.text).join(' ');
        if ((/\bvalue\s*date\b/i.test(bandText) || (/\bvalue\b/i.test(bandText) && /\bdate\b/i.test(bandText))) &&
            /\bdetails\b/i.test(bandText) &&
            /\bdebit\b/i.test(bandText) &&
            /\bcredit\b/i.test(bandText)) {
            return cand.y;
        }
    }
    return null;
}
function parseSbiFromFragments(ctx) {
    const fragPages = ctx.pdfFragments ?? [];
    if (fragPages.length === 0)
        return null;
    const items = [];
    const skippedSummaryRows = [];
    for (const page of fragPages) {
        const cleanItems = page.items.filter((it) => it.text.trim().length > 0);
        const headerY = findSbiFragmentHeaderY(cleanItems);
        if (headerY === null)
            continue;
        const headerBand = cleanItems.filter((it) => Math.abs(it.y - headerY) <= 22);
        const findHeaderItem = (re) => headerBand.find((it) => re.test(it.text));
        const hVal = findHeaderItem(/value/i);
        const hPost = findHeaderItem(/post/i);
        const hDetails = findHeaderItem(/details/i);
        const hRef = findHeaderItem(/ref|cheque/i);
        const hDebit = findHeaderItem(/debit/i);
        const hCredit = findHeaderItem(/credit/i);
        const hBal = findHeaderItem(/balance/i);
        if (!hVal || !hDetails || !hDebit || !hCredit)
            continue;
        const center = (it) => it.x + it.width / 2;
        const valCenter = center(hVal);
        const postCenter = hPost ? center(hPost) : valCenter + 55;
        const valPostCut = (valCenter + postCenter) / 2;
        const refCenter = hRef ? center(hRef) : hDebit.x - 45;
        const refLeftCut = hRef ? Math.min(hRef.x - 4, refCenter - 12) : hDebit.x - 65;
        const debitCenter = center(hDebit);
        const creditCenter = center(hCredit);
        const balCenter = hBal ? center(hBal) : creditCenter + 75;
        const refDebitCut = (refCenter + debitCenter) / 2;
        const debitCreditCut = (debitCenter + creditCenter) / 2;
        const creditBalCut = (creditCenter + balCenter) / 2;
        const footerItem = cleanItems.find((it) => it.y > headerY + 15 && /^(?:page\s+no\.?|this\s+is\s+a\s+computer)/i.test(it.text.trim()));
        const maxY = footerItem ? footerItem.y - 2 : Number.POSITIVE_INFINITY;
        const bodyItems = cleanItems.filter((it) => it.y > headerY + 8 && it.y < maxY);
        const mergedValDates = mergeFragmentsByLine(bodyItems.filter((it) => it.x < valPostCut), 3);
        const valDateItems = mergedValDates
            .filter((it) => SBI_DATE_ONLY_RE.test(it.text.trim()))
            .sort((a, b) => a.y - b.y);
        if (valDateItems.length === 0)
            continue;
        const mergedPostDates = mergeFragmentsByLine(bodyItems.filter((it) => center(it) >= valPostCut && center(it) < refLeftCut), 3);
        const postDateItems = mergedPostDates.filter((it) => SBI_DATE_ONLY_RE.test(it.text.trim()));
        const postRightCut = postDateItems.length > 0
            ? Math.max(...postDateItems.map((it) => it.x + it.width)) + 2
            : postCenter + Math.max(22, (postCenter - valCenter) * 0.55);
        const detailFragments = bodyItems
            .filter((it) => it.x >= postRightCut && it.x < refLeftCut)
            .sort((a, b) => a.y - b.y || a.x - b.x);
        // Group detail fragments on the same visual line
        const detailLines = [];
        for (const frag of detailFragments) {
            const prev = detailLines[detailLines.length - 1];
            if (prev && Math.abs(frag.y - prev.y) <= 4) {
                prev.text = `${prev.text} ${frag.text.trim()}`.trim();
            }
            else {
                detailLines.push({ y: frag.y, text: frag.text.trim() });
            }
        }
        // Determine Y split boundary between row i and row i+1:
        // Prefer a transaction-starter prefix line if present between rowY[i] and rowY[i+1],
        // otherwise fall back to the midpoint Y.
        const rowSplits = [];
        for (let r = 0; r < valDateItems.length - 1; r++) {
            const yCurr = valDateItems[r].y;
            const yNext = valDateItems[r + 1].y;
            const midY = (yCurr + yNext) / 2;
            const betweenStarters = detailLines.filter((dl) => dl.y > yCurr + 2 && dl.y <= yNext + 4 && SBI_TXN_START_RE.test(dl.text));
            const chosenStarter = betweenStarters[betweenStarters.length - 1];
            rowSplits.push(chosenStarter ? chosenStarter.y - 1.5 : midY);
        }
        const rowBounds = valDateItems.map((anchor, idx) => {
            const prevAnchorY = idx > 0 ? valDateItems[idx - 1].y : headerY + 8;
            const nextAnchorY = idx < valDateItems.length - 1 ? valDateItems[idx + 1].y : Number.POSITIVE_INFINITY;
            return {
                anchor,
                detailMinY: idx === 0 ? headerY + 10 : rowSplits[idx - 1],
                detailMaxY: idx === valDateItems.length - 1 ? maxY : rowSplits[idx],
                colMinY: idx === 0 ? headerY + 10 : (prevAnchorY + anchor.y) / 2,
                colMaxY: idx === valDateItems.length - 1 ? maxY : (anchor.y + nextAnchorY) / 2,
            };
        });
        for (const rb of rowBounds) {
            const detailsText = detailLines
                .filter((dl) => dl.y >= rb.detailMinY && dl.y < rb.detailMaxY)
                .map((dl) => dl.text)
                .join(' ');
            const pickNearestColText = (minX, maxX) => bodyItems
                .filter((it) => it.y >= rb.colMinY &&
                it.y < rb.colMaxY &&
                center(it) >= minX &&
                center(it) < maxX)
                .sort((a, b) => Math.abs(a.y - rb.anchor.y) - Math.abs(b.y - rb.anchor.y))
                .map((it) => it.text.trim())
                .join(' ')
                .trim();
            const refNo = pickNearestColText(refLeftCut, refDebitCut);
            const debitRaw = pickNearestColText(refDebitCut, debitCreditCut);
            const creditRaw = pickNearestColText(debitCreditCut, creditBalCut);
            const balanceRaw = pickNearestColText(creditBalCut, Number.POSITIVE_INFINITY);
            const rowIdx = items.length + 1;
            const built = buildSbiBatchItem({
                accountId: ctx.accountId,
                sourceType: ctx.explicitSourceType ?? 'BANK_CSV',
                pageNumber: page.pageNumber,
                rowIdx,
                valueDate: rb.anchor.text.trim(),
                details: detailsText,
                refNo,
                debitRaw,
                creditRaw,
                balanceRaw,
                rawPayload: { pageNumber: page.pageNumber, rowIdx, method: 'positioned-columns' },
            });
            if (built.skipped)
                skippedSummaryRows.push(built.skipped);
            if (built.item)
                items.push(built.item);
        }
    }
    return items.length > 0 ? { items, skippedSummaryRows } : null;
}
exports.SbiBankPdfAdapter = {
    id: 'pdf-sbi-statement',
    supportedFormats: ['PDF'],
    async parse(ctx) {
        const pages = ctx.pdfPages ?? [];
        const fullText = pages.flatMap((p) => p.lines).join('\n');
        const singleLineSbiRe = /^(\d{1,2}[-/]\d{1,2}[-/]\d{2,4})\s+(\d{1,2}[-/]\d{1,2}[-/]\d{2,4})\s+(.+?)\s+(-|--|[A-Z0-9/-]{4,24})\s+(?:₹|INR)?\s*([\d,]+(?:\.\d{1,2})?|-|--)\s+(?:₹|INR)?\s*([\d,]+(?:\.\d{1,2})?|-|--)\s+(?:₹|INR)?\s*([\d,]+(?:\.\d{1,2})?(?:\s*(?:CR|DR))?)$/i;
        const hasSbiBrand = /\b(?:state\s*bank\s*of\s*india|sbin\d{7}|statement\s*of\s*account)\b/i.test(fullText);
        const hasSbiColHints = (/\bvalue\s*date\b/i.test(fullText) || (/\bvalue\b/i.test(fullText) && /\bpost\b/i.test(fullText))) &&
            (/\bpost\s*date\b|\bdetails\b/i.test(fullText) || /\bdebit\b/i.test(fullText));
        const hasSbiTxnHints = /\b(?:dep\s+tfr|wdl\s+tfr|interest\s+credit)\b/i.test(fullText) ||
            pages.some((p) => p.lines.some((l) => singleLineSbiRe.test(l)));
        const hasFragmentHeader = (ctx.pdfFragments ?? []).some((fp) => findSbiFragmentHeaderY(fp.items.filter((it) => it.text.trim().length > 0)) !== null);
        const hasSbiTableHeader = (ctx.pdfTables ?? []).some((t) => t.rows.some((r) => {
            const joined = r.join(' ').toLowerCase();
            return /value\s*date|post\s*date/.test(joined) && /details?/.test(joined) && /debit/.test(joined) && /credit/.test(joined);
        }));
        const looksLikeSbi = (hasSbiBrand && (hasSbiColHints || hasSbiTxnHints)) || hasFragmentHeader;
        if (!looksLikeSbi && !hasSbiTableHeader)
            return null;
        // 1. Highest fidelity: vector table grid extracted by PDFParse.getTable()
        const fromTables = parseSbiFromTables(ctx);
        if (fromTables && fromTables.items.length > 0) {
            return {
                items: fromTables.items,
                inferredSourceType: ctx.explicitSourceType ?? 'BANK_CSV',
                skippedSummaryRows: fromTables.skippedSummaryRows,
            };
        }
        // 2. Second highest fidelity: coordinate-aware column band clustering from PDF text positions
        const fromFragments = parseSbiFromFragments(ctx);
        if (fromFragments && fromFragments.items.length > 0) {
            return {
                items: fromFragments.items,
                inferredSourceType: ctx.explicitSourceType ?? 'BANK_CSV',
                skippedSummaryRows: fromFragments.skippedSummaryRows,
            };
        }
        // 3. Fallback: line-based parsing (single-line, vertically-centered pre/post lines, or cell-per-line stream)
        const items = [];
        const skippedSummaryRows = [];
        for (const p of pages) {
            let inTable = false;
            let i = 0;
            let lastItem = null;
            let pendingPreLines = [];
            while (i < p.lines.length) {
                const line = p.lines[i];
                if (/^value\s+date\b/i.test(line) ||
                    /\bvalue\s+date\b.*\bdetails\b/i.test(line) ||
                    (/\bvalue\b/i.test(line) && /\bdetails\b/i.test(line) && /\b(?:debit|credit|balance)\b/i.test(line))) {
                    inTable = true;
                    lastItem = null;
                    pendingPreLines = [];
                    i++;
                    continue;
                }
                if (/^page\s+no\.?\s*\d+/i.test(line)) {
                    lastItem = null;
                    pendingPreLines = [];
                    i++;
                    continue;
                }
                const single = line.match(singleLineSbiRe);
                if (single) {
                    inTable = true;
                    const combinedDetails = [...pendingPreLines, single[3]].join(' ').trim();
                    pendingPreLines = [];
                    const rowIdx = items.length + 1;
                    const built = buildSbiBatchItem({
                        accountId: ctx.accountId,
                        sourceType: ctx.explicitSourceType ?? 'BANK_CSV',
                        pageNumber: p.pageNumber,
                        rowIdx,
                        valueDate: single[1],
                        details: combinedDetails,
                        refNo: single[4],
                        debitRaw: single[5],
                        creditRaw: single[6],
                        balanceRaw: single[7],
                        rawPayload: { rawLine: line, pageNumber: p.pageNumber, rowIdx },
                    });
                    if (built.skipped)
                        skippedSummaryRows.push(built.skipped);
                    if (built.item) {
                        items.push(built.item);
                        lastItem = built.item;
                    }
                    i++;
                    continue;
                }
                // Cell-per-line block: ValueDate + PostDate followed by wrapped details lines + Ref/Debit/Credit/Balance
                const pairMatch = line.match(/^(\d{1,2}[-/]\d{1,2}[-/]\d{2,4})\s+(\d{1,2}[-/]\d{1,2}[-/]\d{2,4})(?:\s+(.*))?$/);
                const nextIsDate = SBI_DATE_ONLY_RE.test(line) && SBI_DATE_ONLY_RE.test((p.lines[i + 1] ?? '').trim());
                if ((inTable || looksLikeSbi) && (pairMatch || nextIsDate)) {
                    const valueDate = pairMatch ? pairMatch[1] : line.trim();
                    const inlineTail = pairMatch?.[3]?.trim() ?? '';
                    let j = pairMatch ? i + 1 : i + 2;
                    const blockTokens = [...pendingPreLines];
                    pendingPreLines = [];
                    if (inlineTail)
                        blockTokens.push(inlineTail);
                    while (j < p.lines.length) {
                        const candidate = p.lines[j].trim();
                        if (SBI_DATE_ONLY_RE.test(candidate) &&
                            SBI_DATE_ONLY_RE.test((p.lines[j + 1] ?? '').trim())) {
                            break;
                        }
                        if (/^(\d{1,2}[-/]\d{1,2}[-/]\d{2,4})\s+(\d{1,2}[-/]\d{1,2}[-/]\d{2,4})(?:\s|$)/.test(candidate)) {
                            break;
                        }
                        if (/^page\s+no\.?\s*\d+/i.test(candidate))
                            break;
                        blockTokens.push(candidate);
                        j++;
                    }
                    // Trailing tokens on last line or separate lines should end with: ref, debit, credit, balance
                    const expandedTokens = blockTokens.flatMap((t) => /^[\d,.-]+(?:\s+[\d,.-]+){2,3}$/.test(t) ? t.split(/\s+/) : [t]);
                    if (expandedTokens.length >= 4) {
                        const balTok = expandedTokens[expandedTokens.length - 1];
                        const crTok = expandedTokens[expandedTokens.length - 2];
                        const drTok = expandedTokens[expandedTokens.length - 3];
                        const refTok = expandedTokens[expandedTokens.length - 4];
                        const detailTokens = expandedTokens.slice(0, expandedTokens.length - 4);
                        if (SBI_MONEY_OR_DASH_RE.test(drTok) &&
                            SBI_MONEY_OR_DASH_RE.test(crTok) &&
                            SBI_MONEY_OR_DASH_RE.test(balTok) &&
                            detailTokens.length > 0) {
                            const rowIdx = items.length + 1;
                            const built = buildSbiBatchItem({
                                accountId: ctx.accountId,
                                sourceType: ctx.explicitSourceType ?? 'BANK_CSV',
                                pageNumber: p.pageNumber,
                                rowIdx,
                                valueDate,
                                details: detailTokens.join(' '),
                                refNo: refTok,
                                debitRaw: drTok,
                                creditRaw: crTok,
                                balanceRaw: balTok,
                                rawPayload: { blockTokens, pageNumber: p.pageNumber, rowIdx },
                            });
                            if (built.skipped)
                                skippedSummaryRows.push(built.skipped);
                            if (built.item) {
                                items.push(built.item);
                                lastItem = built.item;
                            }
                            i = j;
                            continue;
                        }
                    }
                }
                // If a transaction-starter line (e.g. DEP TFR, WDL TFR) appears while lastItem is open,
                // it starts the Details cell of the UPCOMING vertically-centered date row.
                if (inTable && SBI_TXN_START_RE.test(line)) {
                    lastItem = null;
                    pendingPreLines = [line];
                    i++;
                    continue;
                }
                if (pendingPreLines.length > 0) {
                    if (!/^(?:value\s+date|post\s+date|details|ref\s+no|debit|credit|balance|page\s+no)/i.test(line) &&
                        !SBI_DATE_ONLY_RE.test(line)) {
                        pendingPreLines.push(line);
                    }
                    i++;
                    continue;
                }
                if (lastItem &&
                    !SBI_DATE_ONLY_RE.test(line) &&
                    !/^(?:value\s+date|post\s+date|details|ref\s+no|debit|credit|balance|page\s+no)/i.test(line) &&
                    line.length >= 2 &&
                    line.length <= 120) {
                    lastItem.description = `${lastItem.description} ${line}`.trim();
                    const upiSlash = lastItem.description.match(/\bUPI\/(?:DR|CR)?\/(\d{10,20})(?:\/([^/]+))?/i);
                    if (upiSlash?.[1])
                        lastItem.utr = upiSlash[1];
                    if (upiSlash?.[2])
                        lastItem.counterparty = upiSlash[2].trim();
                }
                else {
                    lastItem = null;
                }
                i++;
            }
        }
        if (items.length === 0)
            return null;
        return {
            items,
            inferredSourceType: ctx.explicitSourceType ?? 'BANK_CSV',
            skippedSummaryRows,
        };
    },
};
exports.CreditCardPdfAdapter = {
    id: 'pdf-credit-card',
    supportedFormats: ['PDF'],
    async parse(ctx) {
        const pages = ctx.pdfPages ?? [];
        const fullText = pages.flatMap((p) => p.lines).join('\n');
        const looksLikeBankAccountStatement = /\b(?:state\s+bank\s+of\s+india|statement\s+of\s+account|value\s+date|post\s+date|ifsc\s+code|cif\s+number|micr\s+code|dep\s+tfr|wdl\s+tfr)\b/i.test(fullText);
        const looksLikeCreditCard = ctx.explicitSourceType === 'CREDIT_CARD_STATEMENT' ||
            (!looksLikeBankAccountStatement &&
                /\b(?:credit\s+card\s+statement|card\s+number|total\s+amount\s+due|minimum\s+amount\s+due|sbi\s+card|statement\s+for\s+card)\b/i.test(fullText));
        if (!looksLikeCreditCard)
            return null;
        const ccLineRe = /^(\d{1,2}\s+[A-Za-z]{3}\s+\d{2,4}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|\d{4}-\d{2}-\d{2})\s+(.+?)\s+(?:₹|INR|USD|EUR|\$|€|£)?\s*([\d,]+(?:\.\d{1,2})?)\s*(CR|DR)?$/i;
        const items = [];
        const skippedSummaryRows = [];
        for (const p of pages) {
            let pendingDescLines = [];
            for (const line of p.lines) {
                if (isNonTransactionSummaryDescription(line)) {
                    skippedSummaryRows.push({
                        sourceRowRef: `pdf-cc-p${p.pageNumber}`,
                        description: line,
                        reason: 'Non-transaction statement summary line skipped',
                    });
                    pendingDescLines = [];
                    continue;
                }
                const m = line.match(ccLineRe);
                if (m) {
                    const rawDate = m[1];
                    const desc = [...pendingDescLines, m[2].trim()].join(' ').trim();
                    pendingDescLines = [];
                    if (isNonTransactionSummaryDescription(desc)) {
                        skippedSummaryRows.push({
                            sourceRowRef: `pdf-cc-p${p.pageNumber}`,
                            description: desc,
                            reason: 'Summary balance line skipped',
                        });
                        continue;
                    }
                    const amount = m[3];
                    const token = m[4]?.toUpperCase();
                    const isPaymentOrRefund = token === 'CR' || /\b(?:payment\s+received|credit|refund|reversal|cashback)\b/i.test(desc);
                    const direction = isPaymentOrRefund ? 'CREDIT' : 'DEBIT';
                    const rowIdx = items.length + 1;
                    items.push({
                        accountId: ctx.accountId,
                        sourceType: 'CREDIT_CARD_STATEMENT',
                        sourceRowRef: `pdf-cc-p${p.pageNumber}-row-${rowIdx}`,
                        description: desc,
                        date: rawDate,
                        amount,
                        direction,
                        paymentMethod: 'CARD',
                        rawPayload: { rawLine: line, pageNumber: p.pageNumber, rowIdx },
                    });
                }
                else if (!DATE_PREFIX_RE.test(line) && !/^(?:date|description|amount|statement)/i.test(line)) {
                    // Hold possible wrapped narration prefix only if followed soon by amount line? Keep bounded
                    if (pendingDescLines.length > 0) {
                        pendingDescLines = [];
                    }
                }
            }
        }
        if (items.length === 0)
            return null;
        return {
            items,
            inferredSourceType: 'CREDIT_CARD_STATEMENT',
            skippedSummaryRows,
        };
    },
};
exports.BankTablePdfAdapter = {
    id: 'pdf-bank-table',
    supportedFormats: ['PDF'],
    async parse(ctx) {
        const pages = ctx.pdfPages ?? [];
        const items = [];
        const skippedSummaryRows = [];
        // Support bank rows like:
        // "01/07/2026  UPI/DR/611223344556/SWIGGY  499.00  -  12450.00"
        // "01-Jul-2026  NEFT CR ACME CORP  0.00  85000.00  97450.00"
        // or wrapped narration lines before next dated row
        const twoColumnAmountRe = /^(\d{4}[-/]\d{2}[-/]\d{2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|\d{1,2}[-\s][A-Za-z]{3}[-\s]\d{2,4})\s+(.+?)\s+(?:₹|INR|USD|EUR|\$|€|£)?\s*([\d,]+(?:\.\d{1,2})?|-)\s+(?:₹|INR|USD|EUR|\$|€|£)?\s*([\d,]+(?:\.\d{1,2})?|-)(?:\s+(?:₹|INR|USD|EUR|\$|€|£)?\s*[\d,]+(?:\.\d{1,2})?(?:\s*(?:CR|DR))?)?$/i;
        const singleAmtWithBalRe = /^(\d{4}[-/]\d{2}[-/]\d{2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|\d{1,2}[-\s][A-Za-z]{3}[-\s]\d{2,4})\s+(.+?)\s+(?:(DR|CR|DEBIT|CREDIT)\s+)?(?:₹|INR|USD|EUR|\$|€|£)?\s*(-?[\d,]+(?:\.\d{1,4})?)(?:\s+(DR|CR|DEBIT|CREDIT))?(?:\s+(?:₹|INR|USD|EUR|\$|€|£)?\s*[\d,]+(?:\.\d{1,2})?)?$/i;
        for (const p of pages) {
            let lastItem = null;
            for (const line of p.lines) {
                if (isNonTransactionSummaryDescription(line)) {
                    skippedSummaryRows.push({
                        sourceRowRef: `pdf-bank-p${p.pageNumber}`,
                        description: line,
                        reason: 'Non-transaction statement summary line skipped',
                    });
                    lastItem = null;
                    continue;
                }
                const twoCol = line.match(twoColumnAmountRe);
                if (twoCol) {
                    const rawDate = twoCol[1];
                    const desc = twoCol[2].trim();
                    const colA = twoCol[3] === '-' ? '0' : twoCol[3].replace(/,/g, '');
                    const colB = twoCol[4] === '-' ? '0' : twoCol[4].replace(/,/g, '');
                    const valA = Number(colA);
                    const valB = Number(colB);
                    if ((valA > 0 && valB === 0) || (valB > 0 && valA === 0)) {
                        if (isNonTransactionSummaryDescription(desc)) {
                            skippedSummaryRows.push({
                                sourceRowRef: `pdf-bank-p${p.pageNumber}`,
                                description: desc,
                                reason: 'Summary balance line skipped',
                            });
                            lastItem = null;
                            continue;
                        }
                        const rowIdx = items.length + 1;
                        const direction = valA > 0 ? 'DEBIT' : 'CREDIT';
                        const amount = valA > 0 ? twoCol[3] : twoCol[4];
                        const item = {
                            accountId: ctx.accountId,
                            sourceType: ctx.explicitSourceType ?? 'BANK_CSV',
                            sourceRowRef: `pdf-bank-p${p.pageNumber}-row-${rowIdx}`,
                            description: desc,
                            date: rawDate,
                            amount,
                            direction,
                            rawPayload: { rawLine: line, pageNumber: p.pageNumber, rowIdx },
                        };
                        items.push(item);
                        lastItem = item;
                        continue;
                    }
                }
                const single = line.match(singleAmtWithBalRe);
                if (single) {
                    const rawDate = single[1];
                    const desc = single[2].trim();
                    if (isNonTransactionSummaryDescription(desc)) {
                        skippedSummaryRows.push({
                            sourceRowRef: `pdf-bank-p${p.pageNumber}`,
                            description: desc,
                            reason: 'Summary balance line skipped',
                        });
                        lastItem = null;
                        continue;
                    }
                    const rawAmount = single[4];
                    const explicitToken = (single[3] ?? single[5])?.toUpperCase();
                    const direction = explicitToken
                        ? explicitToken.startsWith('CR')
                            ? 'CREDIT'
                            : 'DEBIT'
                        : rawAmount.startsWith('-')
                            ? 'DEBIT'
                            : /\b(?:SALARY|CR|DEPOSIT|REFUND|INTEREST|REVERSAL|CASHBACK)\b/i.test(desc)
                                ? 'CREDIT'
                                : 'DEBIT';
                    const rowIdx = items.length + 1;
                    const item = {
                        accountId: ctx.accountId,
                        sourceType: ctx.explicitSourceType ?? 'BANK_CSV',
                        sourceRowRef: `pdf-bank-p${p.pageNumber}-row-${rowIdx}`,
                        description: desc,
                        date: rawDate,
                        amount: rawAmount.replace(/^-/, ''),
                        direction,
                        rawPayload: { rawLine: line, pageNumber: p.pageNumber, rowIdx },
                    };
                    items.push(item);
                    lastItem = item;
                    continue;
                }
                // Wrapped narration continuation line (not a page header/summary/date row)
                if (lastItem &&
                    !DATE_PREFIX_RE.test(line) &&
                    !/^(?:page\s+\d+|statement\s+of|date\s+narration|account\s+number)/i.test(line) &&
                    line.length >= 3 &&
                    line.length <= 120) {
                    lastItem.description = `${lastItem.description} ${line}`.trim();
                }
                else {
                    lastItem = null;
                }
            }
        }
        if (items.length === 0)
            return null;
        return {
            items,
            inferredSourceType: ctx.explicitSourceType ?? 'BANK_CSV',
            skippedSummaryRows,
        };
    },
};
exports.GenericLinePdfAdapter = {
    id: 'pdf-generic-line',
    supportedFormats: ['PDF'],
    async parse(ctx) {
        const pages = ctx.pdfPages ?? [];
        const genericRe = /^(\d{4}[-/]\d{2}[-/]\d{2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|\d{1,2}[-\s][A-Za-z]{3}[-\s]\d{4})\s+(.+?)\s+(?:(DR|CR|DEBIT|CREDIT)\s+)?(?:₹|INR|USD|EUR|\$|€|£)?\s*(-?[\d,]+(?:\.\d{1,4})?)(?:\s+(DR|CR|DEBIT|CREDIT))?$/i;
        const items = [];
        for (const p of pages) {
            for (const line of p.lines) {
                const m = line.match(genericRe);
                if (!m)
                    continue;
                const rawDate = m[1];
                const description = m[2].trim();
                if (isNonTransactionSummaryDescription(description))
                    continue;
                const rawAmount = m[4];
                const explicitToken = (m[3] ?? m[5])?.toUpperCase();
                const direction = explicitToken
                    ? explicitToken.startsWith('CR')
                        ? 'CREDIT'
                        : 'DEBIT'
                    : 'DEBIT';
                const amount = rawAmount.replace(/^-/, '');
                const rowIdx = items.length + 1;
                items.push({
                    accountId: ctx.accountId,
                    sourceType: ctx.sourceType,
                    sourceRowRef: `pdf-line-p${p.pageNumber}-row-${rowIdx}`,
                    description,
                    date: rawDate,
                    amount,
                    direction,
                    rawPayload: { rawLine: line, pageNumber: p.pageNumber, rowIdx },
                });
            }
        }
        if (items.length === 0)
            return null;
        return { items };
    },
};
function pickField(row, candidates) {
    const entries = Object.entries(row);
    for (const cand of candidates) {
        const found = entries.find(([k]) => k.trim().toLowerCase() === cand);
        if (found && found[1] !== null && found[1] !== undefined) {
            const str = String(found[1]).trim();
            if (str !== '')
                return str;
        }
    }
    return undefined;
}
exports.MultiSheetSpreadsheetAdapter = {
    id: 'spreadsheet-multisheet',
    supportedFormats: ['CSV', 'XLS', 'XLSX'],
    async parse(ctx) {
        const workbook = XLSX.read(ctx.buffer, {
            type: 'buffer',
            raw: ctx.format === 'CSV',
        });
        if (workbook.SheetNames.length === 0) {
            throw new errors_1.ValidationError(`${ctx.format} file contains no worksheets`);
        }
        const items = [];
        const skippedSummaryRows = [];
        const worksheetsProcessed = [];
        const multiSheet = workbook.SheetNames.length > 1;
        for (const sheetName of workbook.SheetNames) {
            const sheet = workbook.Sheets[sheetName];
            if (!sheet)
                continue;
            const rows = XLSX.utils.sheet_to_json(sheet, {
                defval: '',
                raw: false,
            });
            if (rows.length === 0)
                continue;
            worksheetsProcessed.push(sheetName);
            const sheetSlug = sheetName
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/^-|-$/g, '')
                .slice(0, 24);
            rows.forEach((row, idx) => {
                const date = pickField(row, [
                    'date',
                    'transaction date',
                    'txn date',
                    'value date',
                    'posted date',
                    'timestamp',
                ]);
                const description = pickField(row, [
                    'description',
                    'narration',
                    'particulars',
                    'remarks',
                    'details',
                    'memo',
                ]);
                const debitAmount = pickField(row, [
                    'debit',
                    'debit amount',
                    'withdrawal',
                    'withdrawal amt',
                    'withdrawal amt.',
                    'dr',
                ]);
                const creditAmount = pickField(row, [
                    'credit',
                    'credit amount',
                    'deposit',
                    'deposit amt',
                    'deposit amt.',
                    'cr',
                ]);
                const amount = pickField(row, ['amount', 'txn amount', 'transaction amount', 'value']);
                const direction = pickField(row, ['direction', 'type', 'dr/cr', 'd/c']);
                const currency = pickField(row, ['currency', 'ccy']);
                const paymentMethod = pickField(row, [
                    'payment method',
                    'payment_method',
                    'paymentmode',
                    'mode',
                    'channel',
                ]);
                const utr = pickField(row, ['utr', 'upi transaction id', 'upi ref']);
                const rrn = pickField(row, ['rrn']);
                const bankRef = pickField(row, [
                    'bank ref',
                    'ref no',
                    'reference',
                    'reference no',
                    'txn id',
                    'chq./ref.no.',
                ]);
                const counterparty = pickField(row, ['counterparty', 'payee', 'merchant']);
                const counterpartyVpa = pickField(row, ['vpa', 'upi id', 'counterparty vpa']);
                if (!description && !amount && !debitAmount && !creditAmount) {
                    return;
                }
                const sourceRowRef = multiSheet
                    ? `${ctx.format.toLowerCase()}-${sheetSlug || 'sheet'}-row-${idx + 1}`
                    : `${ctx.format.toLowerCase()}-row-${idx + 1}`;
                if (isNonTransactionSummaryDescription(description)) {
                    skippedSummaryRows.push({
                        sourceRowRef,
                        description: description ?? '',
                        reason: 'Non-transaction statement summary/balance row skipped',
                    });
                    return;
                }
                items.push({
                    accountId: ctx.accountId,
                    sourceType: ctx.sourceType,
                    sourceRowRef,
                    description,
                    date,
                    amount,
                    debitAmount,
                    creditAmount,
                    direction,
                    currency,
                    paymentMethod,
                    utr,
                    rrn,
                    bankRef,
                    counterparty,
                    counterpartyVpa,
                    rawPayload: { ...row, _sheetName: sheetName },
                });
            });
        }
        if (items.length === 0) {
            throw new errors_1.ValidationError(`No valid transaction rows found in ${ctx.format} file`);
        }
        return { items, skippedSummaryRows, worksheetsProcessed };
    },
};
exports.JsonStatementAdapter = {
    id: 'json-statement',
    supportedFormats: ['JSON'],
    async parse(ctx) {
        let parsed;
        try {
            parsed = JSON.parse(ctx.buffer.toString('utf8'));
        }
        catch {
            throw new errors_1.ValidationError('Invalid JSON statement file');
        }
        const rawArray = Array.isArray(parsed)
            ? parsed
            : parsed && typeof parsed === 'object' && Array.isArray(parsed.items)
                ? parsed.items
                : null;
        if (!rawArray || rawArray.length === 0) {
            throw new errors_1.ValidationError('JSON statement must be a non-empty array or { items: [...] }');
        }
        const items = rawArray.map((item, idx) => ({
            ...item,
            accountId: ctx.accountId,
            sourceType: (item.sourceType ?? ctx.sourceType),
            sourceRowRef: item.sourceRowRef ?? `json-row-${idx + 1}`,
        }));
        return { items };
    },
};
class StatementParserRegistry {
    adapters = [];
    constructor(initialAdapters) {
        this.adapters.push(...initialAdapters);
    }
    register(adapter, priority = 'LAST') {
        if (priority === 'FIRST') {
            this.adapters.unshift(adapter);
        }
        else {
            this.adapters.push(adapter);
        }
    }
    listAdapterIds() {
        return this.adapters.map((a) => a.id);
    }
    async parse(ctx) {
        const matching = this.adapters.filter((a) => a.supportedFormats.includes(ctx.format));
        for (const adapter of matching) {
            const result = await adapter.parse(ctx);
            if (result && result.items.length > 0) {
                return { ...result, adapterId: adapter.id };
            }
        }
        throw new errors_1.ValidationError(`Could not extract transaction rows from ${ctx.format}. Ensure the document matches a supported statement layout.`);
    }
}
exports.StatementParserRegistry = StatementParserRegistry;
exports.DEFAULT_STATEMENT_PARSER_REGISTRY = new StatementParserRegistry([
    exports.GooglePayPdfAdapter,
    exports.SbiBankPdfAdapter,
    exports.CreditCardPdfAdapter,
    exports.BankTablePdfAdapter,
    exports.GenericLinePdfAdapter,
    exports.MultiSheetSpreadsheetAdapter,
    exports.JsonStatementAdapter,
]);
function isPdfPasswordError(err) {
    return (err instanceof pdf_parse_1.PasswordException ||
        (err instanceof Error &&
            (err.name === 'PasswordException' ||
                /password\s+(required|needed|given|incorrect)|incorrect\s+password/i.test(err.message))));
}
function isPdfIncorrectPasswordError(err, hasPassword) {
    const errCode = err instanceof Error && 'code' in err
        ? Number(err.code)
        : undefined;
    const causeCode = err instanceof Error &&
        err.cause &&
        typeof err.cause === 'object' &&
        'code' in err.cause
        ? Number(err.cause.code)
        : undefined;
    return (hasPassword ||
        errCode === 2 ||
        causeCode === 2 ||
        (err instanceof Error && /incorrect/i.test(err.message)));
}
async function extractPdfDocumentData(buffer, password) {
    const attemptExtract = async (candidatePassword) => {
        const hasPassword = typeof candidatePassword === 'string' && candidatePassword.length > 0;
        const parser = new pdf_parse_1.PDFParse({
            data: buffer,
            ...(hasPassword ? { password: candidatePassword } : {}),
        });
        try {
            const parsed = (await parser.getText());
            const pdfPages = splitTextIntoPdfPages(parsed);
            const pdfTables = [];
            try {
                const tableRes = (await parser.getTable());
                if (Array.isArray(tableRes?.pages)) {
                    for (let idx = 0; idx < tableRes.pages.length; idx++) {
                        const tp = tableRes.pages[idx];
                        pdfTables.push({
                            pageNumber: tp.num ?? idx + 1,
                            rows: (tp.tables ?? []).flat(),
                        });
                    }
                }
            }
            catch {
                // Non-fatal when PDF has no stroked vector grid tables
            }
            const pdfFragments = [];
            try {
                const internalDoc = parser.doc;
                if (internalDoc && typeof internalDoc.getPage === 'function') {
                    for (let pageNumber = 1; pageNumber <= internalDoc.numPages; pageNumber++) {
                        const page = await internalDoc.getPage(pageNumber);
                        const viewport = page.getViewport({ scale: 1 });
                        const content = await page.getTextContent();
                        const fragments = [];
                        for (const item of content.items) {
                            if (!item.str || !item.transform || item.transform.length < 6)
                                continue;
                            const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
                            fragments.push({
                                text: item.str,
                                x,
                                y,
                                width: item.width ?? 0,
                                height: item.height ?? 0,
                            });
                        }
                        pdfFragments.push({ pageNumber, items: fragments });
                        page.cleanup?.();
                    }
                }
            }
            catch {
                // Non-fatal fallback: line adapters remain available
            }
            return { pdfPages, pdfTables, pdfFragments };
        }
        catch (err) {
            if (isPdfPasswordError(err)) {
                if (isPdfIncorrectPasswordError(err, hasPassword)) {
                    throw new errors_1.PdfIncorrectPasswordError();
                }
                throw new errors_1.PdfPasswordRequiredError();
            }
            if (err instanceof pdf_parse_1.InvalidPDFException ||
                err instanceof pdf_parse_1.FormatError ||
                err instanceof pdf_parse_1.UnknownErrorException) {
                throw new errors_1.ValidationError(`Unable to read or decrypt PDF content (${err.message || err.name}). Verify the file is a valid PDF.`);
            }
            throw err;
        }
        finally {
            await parser.destroy().catch(() => { });
        }
    };
    try {
        return await attemptExtract(password);
    }
    catch (err) {
        if (err instanceof errors_1.PdfIncorrectPasswordError &&
            typeof password === 'string' &&
            password.trim().length > 0 &&
            password.trim() !== password) {
            return await attemptExtract(password.trim());
        }
        throw err;
    }
}
async function parseStatementFile(params) {
    const detectedFormat = detectStatementFormat(params.fileName, params.mimeType);
    const sourceType = params.sourceType ?? defaultSourceTypeForFormat(detectedFormat);
    const fileChecksum = (0, node_crypto_1.createHash)('sha256').update(params.buffer).digest('hex');
    const registry = params.registry ?? exports.DEFAULT_STATEMENT_PARSER_REGISTRY;
    let pdfPages;
    let pdfTables;
    let pdfFragments;
    if (detectedFormat === 'PDF') {
        const extracted = await extractPdfDocumentData(params.buffer, params.password);
        pdfPages = extracted.pdfPages;
        pdfTables = extracted.pdfTables;
        pdfFragments = extracted.pdfFragments;
    }
    const parsedResult = await registry.parse({
        buffer: params.buffer,
        fileName: params.fileName,
        mimeType: params.mimeType,
        accountId: params.accountId,
        sourceType,
        explicitSourceType: params.sourceType,
        format: detectedFormat,
        pdfPages,
        pdfTables,
        pdfFragments,
    });
    const finalSourceType = params.sourceType ?? parsedResult.inferredSourceType ?? sourceType;
    const normalizedItems = parsedResult.items.map((item) => ({
        ...item,
        sourceType: params.sourceType ?? item.sourceType ?? finalSourceType,
    }));
    return {
        detectedFormat,
        adapterId: parsedResult.adapterId,
        sourceType: finalSourceType,
        fileChecksum,
        items: normalizedItems,
        skippedSummaryRows: parsedResult.skippedSummaryRows ?? [],
        worksheetsProcessed: parsedResult.worksheetsProcessed,
    };
}
