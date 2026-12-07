const XLSX = require('xlsx');
const { Account, Entity, TransactionCategory } = require('../models');
const { getRequestUserId } = require('../middleware/auth.middleware');
const { engine } = require('../services/engine-instance');
const { normalizeTransaction } = require('../services/normalization.service');
const { computeDocumentChecksum } = require('../utils/hash');
const { ForbiddenError, NotFoundError, ValidationError } = require('../utils/errors');

async function requireOwnedAccount(userId, accountId) {
  const account = await Account.findById(accountId).lean();
  if (!account) throw new NotFoundError('Account', accountId);
  if (account.userId !== userId) throw new ForbiddenError('Account belongs to another user');
  return account;
}

function parseDateBoundary(raw, endOfDay) {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return new Date(`${trimmed}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`);
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new ValidationError(`Invalid date filter: "${trimmed}"`);
  }
  return parsed;
}

function buildSearchFiltersFromQuery(query) {
  const sortRaw = typeof query.sortBy === 'string' ? query.sortBy : undefined;
  return {
    accountId: typeof query.accountId === 'string' && query.accountId ? query.accountId : undefined,
    direction:
      query.direction === 'DEBIT' || query.direction === 'CREDIT' ? query.direction : undefined,
    categoryId: typeof query.categoryId === 'string' && query.categoryId ? query.categoryId : undefined,
    entityId: typeof query.entityId === 'string' && query.entityId ? query.entityId : undefined,
    eventType: typeof query.eventType === 'string' && query.eventType ? query.eventType : undefined,
    paymentMethod:
      typeof query.paymentMethod === 'string' && query.paymentMethod
        ? query.paymentMethod
        : undefined,
    status: typeof query.status === 'string' && query.status ? query.status : undefined,
    lifecycleStatus:
      typeof query.lifecycleStatus === 'string' && query.lifecycleStatus
        ? query.lifecycleStatus
        : undefined,
    currency:
      typeof query.currency === 'string' && query.currency ? query.currency.toUpperCase() : undefined,
    isExcludedFromSpend:
      query.isExcludedFromSpend === 'true'
        ? true
        : query.isExcludedFromSpend === 'false'
          ? false
          : undefined,
    dateFrom: parseDateBoundary(query.dateFrom ?? query.fromDate, false),
    dateTo: parseDateBoundary(query.dateTo ?? query.toDate, true),
    minAmount: typeof query.minAmount === 'string' && query.minAmount ? query.minAmount : undefined,
    maxAmount: typeof query.maxAmount === 'string' && query.maxAmount ? query.maxAmount : undefined,
    search:
      typeof query.search === 'string' && query.search
        ? query.search
        : typeof query.q === 'string' && query.q
          ? query.q
          : undefined,
    sortBy:
      sortRaw === 'DATE_ASC' ||
      sortRaw === 'AMOUNT_DESC' ||
      sortRaw === 'AMOUNT_ASC' ||
      sortRaw === 'DATE_DESC'
        ? sortRaw
        : undefined,
  };
}

function escapeCsvCell(val) {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

async function identifyDryRun(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const input = { ...req.body, userId };
    await requireOwnedAccount(userId, input.accountId);
    const { normalized } = normalizeTransaction(input);
    const config = await engine.resolveIdentificationConfig(userId);
    const result = await engine.identification.dryRunIdentify(normalized, config);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

async function createTransaction(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const result = await engine.processTransaction({ ...req.body, userId });
    res.status(201).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

async function previewBatch(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const preview = await engine.previewBatch({
      userId,
      sourceType: req.body.sourceType,
      items: req.body.items,
    });
    const checksum = computeDocumentChecksum({
      sourceType: req.body.sourceType,
      items: req.body.items,
    });
    res.json({
      success: true,
      data: {
        fileName: req.body.fileName || 'statement-batch.json',
        fileSizeBytes: JSON.stringify(req.body.items).length,
        detectedFormat: 'JSON',
        adapterId: 'json-batch',
        sourceType: req.body.sourceType,
        fileChecksum: checksum,
        worksheetsProcessed: [],
        skippedSummaryRows: [],
        isDuplicateDocument: preview.isDuplicateDocument,
        validCount: preview.validCount,
        errorCount: preview.errorCount,
        mixSummary: preview.mixSummary,
        previewRows: preview.previewRows,
        commitItems: req.body.items,
      },
    });
  } catch (err) {
    next(err);
  }
}

async function processBatch(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const result = await engine.processBatch({
      userId,
      sourceType: req.body.sourceType,
      fileName: req.body.fileName || null,
      idempotencyKey: req.body.idempotencyKey,
      items: req.body.items,
    });
    res.status(201).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

async function searchTransactions(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const filters = buildSearchFiltersFromQuery(req.query);
    const all = await engine.searchTransactions(userId, filters);

    let creditTotal = 0;
    let debitTotal = 0;
    let needsReviewCount = 0;
    for (const t of all) {
      if (t.lifecycleStatus !== 'REVERSED' && t.lifecycleStatus !== 'CANCELLED') {
        const amt = Number(t.amount);
        if (Number.isFinite(amt)) {
          if (t.direction === 'CREDIT') creditTotal += amt;
          else debitTotal += amt;
        }
      }
      if (t.status === 'NEEDS_REVIEW' || t.status === 'SUGGESTED' || t.status === 'UNKNOWN') {
        needsReviewCount++;
      }
    }

    const limitParam = req.query.limit !== undefined ? Number(req.query.limit) : undefined;
    const pageParam = req.query.page !== undefined ? Number(req.query.page) : undefined;
    const offsetParam = req.query.offset !== undefined ? Number(req.query.offset) : undefined;

    if (limitParam !== undefined && Number.isFinite(limitParam) && limitParam > 0) {
      const limit = Math.min(500, Math.max(1, Math.floor(limitParam)));
      const totalPages = Math.max(1, Math.ceil(all.length / limit));
      let page = 1;
      let start = 0;

      if (pageParam !== undefined && Number.isFinite(pageParam) && pageParam >= 1) {
        page = Math.min(totalPages, Math.floor(pageParam));
        start = (page - 1) * limit;
      } else if (offsetParam !== undefined && Number.isFinite(offsetParam) && offsetParam >= 0) {
        start = Math.floor(offsetParam);
        page = Math.min(totalPages, Math.floor(start / limit) + 1);
      }

      const paged = all.slice(start, start + limit);
      return res.json({
        success: true,
        data: paged,
        meta: {
          total: all.length,
          page,
          limit,
          totalPages,
          offset: start,
          creditTotal: creditTotal.toFixed(2),
          debitTotal: debitTotal.toFixed(2),
          needsReviewCount,
        },
      });
    }

    return res.json({
      success: true,
      data: all,
      meta: {
        total: all.length,
        page: 1,
        limit: all.length || 15,
        totalPages: 1,
        offset: 0,
        creditTotal: creditTotal.toFixed(2),
        debitTotal: debitTotal.toFixed(2),
        needsReviewCount,
      },
    });
  } catch (err) {
    next(err);
  }
}

async function exportTransactions(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const format = req.query.format === 'xlsx' ? 'xlsx' : 'csv';
    const filters = buildSearchFiltersFromQuery(req.query);

    const [txns, accounts, entities, categories] = await Promise.all([
      engine.searchTransactions(userId, filters),
      Account.find({ userId }).lean(),
      Entity.find({ $or: [{ userId: null }, { userId }] }).lean(),
      TransactionCategory.find({ $or: [{ userId: null }, { userId }] }).lean(),
    ]);

    const accMap = new Map(accounts.map((a) => [a._id, a.name]));
    const entMap = new Map(entities.map((e) => [e._id, e.canonicalName]));
    const catMap = new Map(categories.map((c) => [c._id, c.name]));

    const rows = txns.map((t) => ({
      ID: t.id,
      'Transaction Date': new Date(t.transactionDate).toISOString().slice(0, 10),
      'Posted Date': new Date(t.postedDate).toISOString().slice(0, 10),
      Description: t.originalDescription,
      'Normalized Description': t.normalizedDescription,
      Account: accMap.get(t.accountId) || t.accountId,
      Entity: t.entityId ? entMap.get(t.entityId) || t.entityId : '',
      Category: t.categoryId ? catMap.get(t.categoryId) || t.categoryId : '',
      'Event Type': t.eventType,
      Direction: t.direction,
      Amount: t.amount,
      Currency: t.currency,
      'Payment Method': t.paymentMethod || '',
      'Payment Reference': t.paymentReference || '',
      'Lifecycle Status': t.lifecycleStatus,
      'Classification Status': t.status,
      'User Confirmed': t.isUserConfirmed ? 'Yes' : 'No',
      'Excluded From Spend': t.isExcludedFromSpend ? 'Yes' : 'No',
    }));

    if (format === 'xlsx') {
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Transactions');
      const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader('Content-Disposition', 'attachment; filename="smartspend-transactions.xlsx"');
      return res.send(buf);
    }

    const headers = rows.length > 0 ? Object.keys(rows[0]) : [
      'ID', 'Transaction Date', 'Posted Date', 'Description', 'Normalized Description',
      'Account', 'Entity', 'Category', 'Event Type', 'Direction', 'Amount', 'Currency',
      'Payment Method', 'Payment Reference', 'Lifecycle Status', 'Classification Status',
      'User Confirmed', 'Excluded From Spend',
    ];
    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...rows.map((r) => headers.map((h) => escapeCsvCell(r[h])).join(',')),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="smartspend-transactions.csv"');
    return res.send(lines.join('\r\n'));
  } catch (err) {
    next(err);
  }
}

async function bulkCorrect(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const result = await engine.knowledge.bulkCorrectClassification({
      userId,
      ...req.body,
    });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

async function getTransaction(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const txn = await engine.getTransaction(userId, String(req.params.id));
    res.json({ success: true, data: txn });
  } catch (err) {
    next(err);
  }
}

async function updateTransaction(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const txn = await engine.updateTransactionDetails({
      userId,
      canonicalTransactionId: String(req.params.id),
      ...req.body,
    });
    res.json({ success: true, data: txn });
  } catch (err) {
    next(err);
  }
}

async function getTransactionDetails(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const details = await engine.getTransactionDetails(userId, String(req.params.id));
    res.json({ success: true, data: details });
  } catch (err) {
    next(err);
  }
}

async function updateLifecycle(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const result = await engine.identification.transitionCanonicalLifecycle({
      userId,
      canonicalTransactionId: String(req.params.id),
      newStatus: req.body.newStatus,
      reason: req.body.reason,
      referenceTransactionId: req.body.referenceTransactionId || null,
      changedBy: `USER:${userId}`,
    });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

async function confirmEntity(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const txn = await engine.entities.confirmTransactionEntity({
      userId,
      canonicalTransactionId: String(req.params.id),
      entityId: req.body.entityId,
      createAlias: req.body.createAlias,
    });
    res.json({ success: true, data: txn });
  } catch (err) {
    next(err);
  }
}

async function rejectEntity(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const txn = await engine.entities.rejectTransactionEntity({
      userId,
      canonicalTransactionId: String(req.params.id),
      replacementEntityId: req.body.replacementEntityId ?? null,
    });
    res.json({ success: true, data: txn });
  } catch (err) {
    next(err);
  }
}

async function getClassifications(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const history = await engine.knowledge.getClassificationHistory(userId, String(req.params.id));
    res.json({ success: true, data: history });
  } catch (err) {
    next(err);
  }
}

async function correctClassification(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const result = await engine.knowledge.correctClassification({
      userId,
      canonicalTransactionId: String(req.params.id),
      ...req.body,
    });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

async function getEvidence(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const stage = typeof req.query.stage === 'string' && req.query.stage ? req.query.stage : undefined;
    const evidence = await engine.decisions.getEvidenceForTransaction(
      userId,
      String(req.params.id),
      stage,
    );
    res.json({ success: true, data: evidence });
  } catch (err) {
    next(err);
  }
}

async function getRelationships(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const rels = await engine.reconciliation.getRelationshipsForTransaction(
      userId,
      String(req.params.id),
    );
    res.json({ success: true, data: rels });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  identifyDryRun,
  createTransaction,
  previewBatch,
  processBatch,
  searchTransactions,
  exportTransactions,
  bulkCorrect,
  getTransaction,
  updateTransaction,
  getTransactionDetails,
  updateLifecycle,
  confirmEntity,
  rejectEntity,
  getClassifications,
  correctClassification,
  getEvidence,
  getRelationships,
};
