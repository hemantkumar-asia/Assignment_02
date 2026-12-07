const mongoose = require('mongoose');
const { baseSchemaOptions, uuidIdField } = require('./modelOptions');

const sourceDocumentSchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    userId: { type: String, required: true, index: true },
    sourceType: {
      type: String,
      required: true,
      enum: ['BANK_CSV', 'BANK_API', 'UPI_EXPORT', 'CREDIT_CARD_STATEMENT', 'MANUAL_ENTRY', 'JSON_FEED'],
    },
    fileName: { type: String, default: null },
    contentChecksum: { type: String, required: true },
    recordCount: { type: Number, default: 0 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: null },
    uploadedAt: { type: Date, default: () => new Date() },
  },
  baseSchemaOptions('source_documents', false),
);
sourceDocumentSchema.index({ userId: 1, contentChecksum: 1 }, { unique: true });

const processingJobSchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    userId: { type: String, required: true, index: true },
    sourceDocumentId: { type: String, default: null },
    idempotencyKey: { type: String, default: null },
    status: {
      type: String,
      default: 'PENDING',
      enum: ['PENDING', 'PROCESSING', 'COMPLETED', 'PARTIAL_FAILURE', 'FAILED'],
    },
    totalItems: { type: Number, default: 0 },
    processedItems: { type: Number, default: 0 },
    failedItems: { type: Number, default: 0 },
    errorDetails: { type: mongoose.Schema.Types.Mixed, default: null },
    retryCount: { type: Number, default: 0 },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    createdAt: { type: Date, default: () => new Date() },
  },
  baseSchemaOptions('processing_jobs', false),
);
processingJobSchema.index({ userId: 1, idempotencyKey: 1 }, { unique: true, sparse: true });

const sourceTransactionSchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    userId: { type: String, required: true, index: true },
    accountId: { type: String, required: true },
    sourceDocumentId: { type: String, default: null },
    sourceRowRef: { type: String, default: null },
    sourceType: {
      type: String,
      required: true,
      enum: ['BANK_CSV', 'BANK_API', 'UPI_EXPORT', 'CREDIT_CARD_STATEMENT', 'MANUAL_ENTRY', 'JSON_FEED'],
    },
    rawDescription: { type: String, required: true },
    normalizedDesc: { type: String, required: true },
    rawDate: { type: String, required: true },
    occurredAt: { type: Date, required: true },
    postedDate: { type: Date, required: true },
    amount: { type: String, required: true },
    currency: { type: String, required: true },
    direction: { type: String, required: true, enum: ['DEBIT', 'CREDIT'] },
    paymentMethod: { type: String, default: 'UNKNOWN' },
    reportedLifecycle: {
      type: String,
      default: 'POSTED',
      enum: ['PENDING', 'POSTED', 'REVERSED', 'CANCELLED'],
    },
    paymentReference: { type: String, default: null },
    counterpartyRaw: { type: String, default: null },
    counterpartyVpa: { type: String, default: null },
    providerCode: { type: String, default: null },
    strictFingerprint: { type: String, required: true },
    semanticFingerprint: { type: String, required: true },
    rawPayload: { type: mongoose.Schema.Types.Mixed, required: true },
    createdAt: { type: Date, default: () => new Date() },
  },
  baseSchemaOptions('source_transactions', false),
);
sourceTransactionSchema.index({ userId: 1, sourceType: 1, strictFingerprint: 1 }, { unique: true });
sourceTransactionSchema.index({ userId: 1, semanticFingerprint: 1 });

module.exports = {
  SourceDocument: mongoose.model('SourceDocument', sourceDocumentSchema),
  ProcessingJob: mongoose.model('ProcessingJob', processingJobSchema),
  SourceTransaction: mongoose.model('SourceTransaction', sourceTransactionSchema),
};
