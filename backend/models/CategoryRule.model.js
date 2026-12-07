const mongoose = require('mongoose');
const { baseSchemaOptions, uuidIdField } = require('./modelOptions');

const transactionCategorySchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    userId: { type: String, default: null },
    scopeKey: { type: String, required: true, default: 'GLOBAL' },
    parentId: { type: String, default: null },
    slug: { type: String, required: true },
    name: { type: String, required: true },
    applicableEventTypes: { type: [String], default: [] },
    isSystem: { type: Boolean, default: false },
    isCustom: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
  },
  baseSchemaOptions('transaction_categories', true),
);
transactionCategorySchema.index({ scopeKey: 1, slug: 1 }, { unique: true });

const transactionRuleSchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    userId: { type: String, default: null, index: true },
    name: { type: String, required: true },
    scope: {
      type: String,
      required: true,
      enum: [
        'TRANSACTION_SPECIFIC',
        'USER_SPECIFIC',
        'USER_MERCHANT',
        'SYSTEM_MERCHANT',
        'SYSTEM_GENERAL',
      ],
    },
    priorityTier: { type: Number, required: true },
    priority: { type: Number, default: 100 },
    conditions: { type: mongoose.Schema.Types.Mixed, required: true },
    targetEntityId: { type: String, default: null },
    targetEventType: { type: String, default: null },
    targetCategoryId: { type: String, default: null },
    isUserConfirmed: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    currentVersion: { type: Number, default: 1 },
    currentVersionId: { type: String, default: '' },
    expiresAt: { type: Date, default: null },
  },
  baseSchemaOptions('transaction_rules', true),
);
transactionRuleSchema.index({ userId: 1, isActive: 1, priorityTier: 1, priority: -1 });

const ruleVersionSchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    ruleId: { type: String, required: true, index: true },
    versionNumber: { type: Number, required: true },
    scope: { type: String, required: true },
    priorityTier: { type: Number, required: true },
    priority: { type: Number, required: true },
    conditions: { type: mongoose.Schema.Types.Mixed, required: true },
    targetEntityId: { type: String, default: null },
    targetEventType: { type: String, default: null },
    targetCategoryId: { type: String, default: null },
    changeNote: { type: String, default: null },
    createdBy: { type: String, required: true },
    createdAt: { type: Date, default: () => new Date() },
  },
  baseSchemaOptions('rule_versions', false),
);
ruleVersionSchema.index({ ruleId: 1, versionNumber: 1 }, { unique: true });

module.exports = {
  TransactionCategory: mongoose.model('TransactionCategory', transactionCategorySchema),
  TransactionRule: mongoose.model('TransactionRule', transactionRuleSchema),
  RuleVersion: mongoose.model('RuleVersion', ruleVersionSchema),
};
