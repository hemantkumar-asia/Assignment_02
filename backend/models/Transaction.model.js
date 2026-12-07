const mongoose = require('mongoose');
const { baseSchemaOptions, uuidIdField } = require('./modelOptions');

const canonicalTransactionSchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    userId: { type: String, required: true, index: true },
    accountId: { type: String, required: true },
    primarySourceTransactionId: { type: String, default: null },
    entityId: { type: String, default: null },
    categoryId: { type: String, default: null },
    transactionDate: { type: Date, required: true },
    postedDate: { type: Date, required: true },
    amount: { type: String, required: true },
    currency: { type: String, required: true },
    direction: { type: String, required: true, enum: ['DEBIT', 'CREDIT'] },
    originalDescription: { type: String, required: true },
    normalizedDescription: { type: String, required: true },
    paymentReference: { type: String, default: null },
    paymentMethod: { type: String, default: 'UNKNOWN' },
    eventType: { type: String, default: 'UNKNOWN' },
    lifecycleStatus: {
      type: String,
      default: 'POSTED',
      enum: ['PENDING', 'POSTED', 'REVERSED', 'CANCELLED'],
    },
    lifecycleUpdatedAt: { type: Date, default: () => new Date() },
    status: {
      type: String,
      default: 'UNKNOWN',
      enum: ['VERIFIED', 'MATCHED', 'SUGGESTED', 'NEEDS_REVIEW', 'UNKNOWN'],
    },
    isUserConfirmed: { type: Boolean, default: false },
    isExcludedFromSpend: { type: Boolean, default: false },
  },
  baseSchemaOptions('canonical_transactions', true),
);
canonicalTransactionSchema.index({ userId: 1, transactionDate: -1 });
canonicalTransactionSchema.index({ userId: 1, accountId: 1, transactionDate: -1 });
canonicalTransactionSchema.index({ userId: 1, eventType: 1, status: 1 });
canonicalTransactionSchema.index({ userId: 1, categoryId: 1 });
canonicalTransactionSchema.index({ userId: 1, entityId: 1 });

const transactionSourceLinkSchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    userId: { type: String, required: true, index: true },
    sourceTransactionId: { type: String, required: true, unique: true },
    canonicalTransactionId: { type: String, default: null, index: true },
    linkStatus: {
      type: String,
      default: 'LINKED',
      enum: ['LINKED', 'PENDING_REVIEW', 'REJECTED'],
    },
    decision: {
      type: String,
      required: true,
      enum: ['EXISTING_TRANSACTION', 'POTENTIAL_DUPLICATE', 'NEW_TRANSACTION', 'NEEDS_MANUAL_REVIEW'],
    },
    matchTier: { type: Number, required: true },
    confidenceScore: { type: String, required: true },
    matchEvidence: { type: mongoose.Schema.Types.Mixed, required: true },
    resolvedByUser: { type: Boolean, default: false },
    resolvedAt: { type: Date, default: null },
    createdAt: { type: Date, default: () => new Date() },
  },
  baseSchemaOptions('transaction_source_links', false),
);
transactionSourceLinkSchema.index({ userId: 1, linkStatus: 1 });

const transactionIdentifierSchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    userId: { type: String, required: true },
    sourceTransactionId: { type: String, default: null },
    canonicalTransactionId: { type: String, default: null, index: true },
    idType: { type: String, required: true },
    rawValue: { type: String, required: true },
    normalizedValue: { type: String, required: true },
    contextScope: { type: String, default: 'GLOBAL' },
    createdAt: { type: Date, default: () => new Date() },
  },
  baseSchemaOptions('transaction_identifiers', false),
);
transactionIdentifierSchema.index(
  { userId: 1, idType: 1, normalizedValue: 1, contextScope: 1 },
  { unique: true },
);

const transactionLifecycleHistorySchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    userId: { type: String, required: true, index: true },
    canonicalTransactionId: { type: String, required: true, index: true },
    sourceTransactionId: { type: String, default: null },
    referenceTransactionId: { type: String, default: null },
    previousStatus: { type: String, default: null },
    newStatus: { type: String, required: true },
    reason: { type: String, required: true },
    metadata: { type: mongoose.Schema.Types.Mixed, default: null },
    changedBy: { type: String, required: true },
    changedAt: { type: Date, default: () => new Date() },
  },
  baseSchemaOptions('transaction_lifecycle_history', false),
);

const transactionClassificationSchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    userId: { type: String, required: true, index: true },
    canonicalTransactionId: { type: String, required: true, index: true },
    eventType: { type: String, required: true },
    categoryId: { type: String, default: null },
    entityId: { type: String, default: null },
    appliedRuleId: { type: String, default: null },
    appliedRuleVersionId: { type: String, default: null },
    status: { type: String, required: true },
    confidenceScore: { type: String, required: true },
    isUserConfirmed: { type: Boolean, default: false },
    isCurrent: { type: Boolean, default: true },
    version: { type: Number, default: 1 },
    reason: { type: String, required: true },
    createdAt: { type: Date, default: () => new Date() },
  },
  baseSchemaOptions('transaction_classifications', false),
);
transactionClassificationSchema.index({ userId: 1, canonicalTransactionId: 1, isCurrent: 1 });

const transactionRelationshipSchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    userId: { type: String, required: true, index: true },
    sourceCanonicalId: { type: String, required: true },
    targetCanonicalId: { type: String, required: true },
    relationshipType: { type: String, required: true },
    allocatedAmount: { type: String, required: true },
    currency: { type: String, required: true },
    status: { type: String, default: 'SUGGESTED' },
    confidenceScore: { type: String, required: true },
    evidenceSummary: { type: mongoose.Schema.Types.Mixed, required: true },
    isUserConfirmed: { type: Boolean, default: false },
  },
  baseSchemaOptions('transaction_relationships', true),
);
transactionRelationshipSchema.index(
  { sourceCanonicalId: 1, targetCanonicalId: 1, relationshipType: 1 },
  { unique: true },
);
transactionRelationshipSchema.index({ userId: 1, targetCanonicalId: 1 });

module.exports = {
  CanonicalTransaction: mongoose.model('CanonicalTransaction', canonicalTransactionSchema),
  TransactionSourceLink: mongoose.model('TransactionSourceLink', transactionSourceLinkSchema),
  TransactionIdentifier: mongoose.model('TransactionIdentifier', transactionIdentifierSchema),
  TransactionLifecycleHistory: mongoose.model(
    'TransactionLifecycleHistory',
    transactionLifecycleHistorySchema,
  ),
  TransactionClassification: mongoose.model(
    'TransactionClassification',
    transactionClassificationSchema,
  ),
  TransactionRelationship: mongoose.model(
    'TransactionRelationship',
    transactionRelationshipSchema,
  ),
};
