const mongoose = require('mongoose');
const { baseSchemaOptions, uuidIdField } = require('./modelOptions');

const decisionEvidenceSchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    userId: { type: String, required: true, index: true },
    canonicalTransactionId: { type: String, default: null, index: true },
    sourceTransactionId: { type: String, default: null },
    stage: {
      type: String,
      required: true,
      enum: [
        'IDENTIFICATION',
        'ENTITY_RECOGNITION',
        'EVENT_CLASSIFICATION',
        'CATEGORY_CLASSIFICATION',
        'RECONCILIATION',
        'LIFECYCLE_UPDATE',
      ],
    },
    decisionMade: { type: String, required: true },
    status: { type: String, required: true },
    evidenceUsed: { type: mongoose.Schema.Types.Mixed, required: true },
    matchingRuleId: { type: String, default: null },
    matchingRuleVersionId: { type: String, default: null },
    entityId: { type: String, default: null },
    classificationResult: { type: mongoose.Schema.Types.Mixed, default: null },
    confidenceScore: { type: String, required: true },
    requiresUserConfirmation: { type: Boolean, default: false },
    decidedAt: { type: Date, default: () => new Date() },
  },
  baseSchemaOptions('decision_evidence', false),
);

const userFeedbackSchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    userId: { type: String, required: true, index: true },
    canonicalTransactionId: { type: String, default: null },
    createdRuleId: { type: String, default: null },
    actionType: { type: String, required: true },
    previousState: { type: mongoose.Schema.Types.Mixed, required: true },
    newState: { type: mongoose.Schema.Types.Mixed, required: true },
    notes: { type: String, default: null },
    createdAt: { type: Date, default: () => new Date() },
  },
  baseSchemaOptions('user_feedback', false),
);

const auditLogSchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    userId: { type: String, default: null, index: true },
    actor: { type: String, required: true },
    action: { type: String, required: true },
    targetTable: { type: String, required: true },
    targetId: { type: String, required: true },
    beforeState: { type: mongoose.Schema.Types.Mixed, default: null },
    afterState: { type: mongoose.Schema.Types.Mixed, default: null },
    createdAt: { type: Date, default: () => new Date() },
  },
  baseSchemaOptions('audit_logs', false),
);

module.exports = {
  DecisionEvidence: mongoose.model('DecisionEvidence', decisionEvidenceSchema),
  UserFeedback: mongoose.model('UserFeedback', userFeedbackSchema),
  AuditLog: mongoose.model('AuditLog', auditLogSchema),
};
