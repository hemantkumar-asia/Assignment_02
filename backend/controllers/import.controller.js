const { Account, ProcessingJob, SourceDocument } = require('../models');
const { getRequestUserId } = require('../middleware/auth.middleware');
const { engine } = require('../services/engine-instance');
const { readUploadedStatementFile, saveUploadedStatementFile } = require('../services/file-storage.service');
const { parseStatementFile } = require('../services/statement-parser.service');
const { ForbiddenError, NotFoundError, ValidationError } = require('../utils/errors');
const { toApiDoc, toApiDocs } = require('../utils/mongo-helpers');

const VALID_SOURCE_TYPES = new Set([
  'BANK_CSV',
  'BANK_API',
  'UPI_EXPORT',
  'CREDIT_CARD_STATEMENT',
  'MANUAL_ENTRY',
  'JSON_FEED',
]);

async function parseUploadedStatementRequest(req, userId) {
  const file = req.file;
  if (!file) {
    throw new ValidationError('Statement file is required (multipart field "file")');
  }

  const accountId = typeof req.body?.accountId === 'string' ? req.body.accountId.trim() : '';
  if (!accountId) {
    throw new ValidationError('accountId is required');
  }

  const account = await Account.findById(accountId).lean();
  if (!account) throw new NotFoundError('Account', accountId);
  if (account.userId !== userId) throw new ForbiddenError('Account belongs to another user');

  const requestedSource =
    typeof req.body?.sourceType === 'string' && req.body.sourceType.trim()
      ? req.body.sourceType.trim()
      : undefined;
  if (requestedSource && !VALID_SOURCE_TYPES.has(requestedSource)) {
    throw new ValidationError(`Invalid sourceType: "${requestedSource}"`);
  }

  const pdfPassword =
    typeof req.body?.pdfPassword === 'string' && req.body.pdfPassword.length > 0
      ? req.body.pdfPassword
      : undefined;

  const parsed = await parseStatementFile({
    buffer: file.buffer,
    fileName: file.originalname,
    mimeType: file.mimetype,
    accountId,
    sourceType: requestedSource,
    password: pdfPassword,
  });

  return { file, accountId, parsed };
}

async function previewStatement(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const { file, parsed } = await parseUploadedStatementRequest(req, userId);

    const preview = await engine.previewBatch({
      userId,
      sourceType: parsed.sourceType,
      items: parsed.items,
    });

    res.json({
      success: true,
      data: {
        fileName: file.originalname,
        fileSizeBytes: file.size,
        detectedFormat: parsed.detectedFormat,
        adapterId: parsed.adapterId,
        sourceType: parsed.sourceType,
        fileChecksum: parsed.fileChecksum,
        worksheetsProcessed: parsed.worksheetsProcessed || [],
        skippedSummaryRows: parsed.skippedSummaryRows,
        isDuplicateDocument: preview.isDuplicateDocument,
        validCount: preview.validCount,
        errorCount: preview.errorCount,
        mixSummary: preview.mixSummary,
        previewRows: preview.previewRows,
        commitItems: parsed.items,
      },
    });
  } catch (err) {
    next(err);
  }
}

async function uploadStatement(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const { file, accountId, parsed } = await parseUploadedStatementRequest(req, userId);

    const storedFilePath = saveUploadedStatementFile({
      userId,
      contentChecksum: parsed.fileChecksum,
      fileName: file.originalname,
      buffer: file.buffer,
    });

    const idempotencyKey =
      typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
        ? req.body.idempotencyKey.trim()
        : `FILE:${parsed.sourceType}:${accountId}:${parsed.fileChecksum}`;

    const result = await engine.processBatch({
      userId,
      sourceType: parsed.sourceType,
      fileName: file.originalname,
      idempotencyKey,
      documentMetadata: {
        storedFilePath,
        mimeType: file.mimetype || 'application/octet-stream',
        fileSizeBytes: file.size,
        detectedFormat: parsed.detectedFormat,
        adapterId: parsed.adapterId,
        worksheetsProcessed: parsed.worksheetsProcessed || [],
        skippedSummaryRowsCount: parsed.skippedSummaryRows.length,
      },
      items: parsed.items,
    });

    res.status(201).json({
      success: true,
      data: {
        ...result,
        detectedFormat: parsed.detectedFormat,
        adapterId: parsed.adapterId,
        parsedCount: parsed.items.length,
        skippedSummaryRows: parsed.skippedSummaryRows,
        worksheetsProcessed: parsed.worksheetsProcessed || [],
      },
    });
  } catch (err) {
    next(err);
  }
}

async function listDocuments(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const docs = await SourceDocument.find({ userId }).sort({ uploadedAt: -1 }).lean();
    const mapped = docs.map((d) => ({
      id: d._id,
      sourceType: d.sourceType,
      fileName: d.fileName,
      contentChecksum: d.contentChecksum,
      recordCount: d.recordCount,
      uploadedAt: d.uploadedAt,
      hasStoredFile: Boolean(
        d.metadata && typeof d.metadata === 'object' && 'storedFilePath' in d.metadata,
      ),
      metadata: d.metadata,
    }));
    res.json({ success: true, data: mapped });
  } catch (err) {
    next(err);
  }
}

async function downloadDocument(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const doc = await SourceDocument.findById(String(req.params.id)).lean();
    if (!doc) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Document not found' },
      });
    }
    if (doc.userId !== userId) {
      return res.status(403).json({
        success: false,
        error: { code: 'FORBIDDEN', message: 'Access denied' },
      });
    }

    const storedPath =
      doc.metadata && typeof doc.metadata === 'object' && typeof doc.metadata.storedFilePath === 'string'
        ? doc.metadata.storedFilePath
        : null;
    if (!storedPath) {
      return res.status(404).json({
        success: false,
        error: { code: 'FILE_NOT_STORED', message: 'Original raw file binary not stored for this document' },
      });
    }

    const buf = readUploadedStatementFile(storedPath);
    if (!buf) {
      return res.status(404).json({
        success: false,
        error: { code: 'FILE_MISSING', message: 'Stored original file could not be read from disk' },
      });
    }

    const mimeType =
      doc.metadata && typeof doc.metadata === 'object' && typeof doc.metadata.mimeType === 'string'
        ? doc.metadata.mimeType
        : 'application/octet-stream';
    const safeDownloadName = (doc.fileName || `document-${doc._id}`).replace(/["\r\n]/g, '_');
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
    return res.send(buf);
  } catch (err) {
    next(err);
  }
}

async function listJobs(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const jobs = await ProcessingJob.find({ userId }).sort({ createdAt: -1 }).lean();
    res.json({ success: true, data: toApiDocs(jobs) });
  } catch (err) {
    next(err);
  }
}

async function getJobById(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const job = await ProcessingJob.findById(String(req.params.jobId)).lean();
    if (!job) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Job not found' },
      });
    }
    if (job.userId !== userId) {
      return res.status(403).json({
        success: false,
        error: { code: 'FORBIDDEN', message: 'Access denied' },
      });
    }
    return res.json({ success: true, data: toApiDoc(job) });
  } catch (err) {
    next(err);
  }
}

async function retryJob(req, res, next) {
  try {
    const userId = getRequestUserId(req);
    const result = await engine.retryBatchJob(userId, String(req.params.jobId));
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  previewStatement,
  uploadStatement,
  listDocuments,
  downloadDocument,
  listJobs,
  getJobById,
  retryJob,
};
