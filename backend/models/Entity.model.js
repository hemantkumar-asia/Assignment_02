const mongoose = require('mongoose');
const { baseSchemaOptions, uuidIdField } = require('./modelOptions');

const entitySchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    userId: { type: String, default: null },
    scopeKey: { type: String, required: true, default: 'GLOBAL' },
    entityType: {
      type: String,
      required: true,
      enum: ['MERCHANT', 'INDIVIDUAL', 'ORGANIZATION', 'BANK', 'PAYMENT_PROVIDER'],
    },
    canonicalName: { type: String, required: true },
    normalizedName: { type: String, required: true, uppercase: true },
    defaultEventType: { type: String, default: null },
    isSystem: { type: Boolean, default: false },
    isVerified: { type: Boolean, default: true },
    isActive: { type: Boolean, default: true },
    metadata: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  baseSchemaOptions('entities', true),
);
entitySchema.index({ scopeKey: 1, entityType: 1, normalizedName: 1 }, { unique: true });

const entityAliasSchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    userId: { type: String, default: null },
    scopeKey: { type: String, required: true, default: 'GLOBAL' },
    entityId: { type: String, required: true, index: true },
    aliasRaw: { type: String, required: true },
    normalizedAlias: { type: String, required: true },
    matchType: { type: String, required: true, enum: ['EXACT', 'NORMALIZED', 'VPA', 'PATTERN'] },
    isUserConfirmed: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    confidenceScore: { type: String, default: '1.0000' },
  },
  baseSchemaOptions('entity_aliases', true),
);
entityAliasSchema.index({ scopeKey: 1, normalizedAlias: 1, matchType: 1 }, { unique: true });

const entityRelationshipSchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    userId: { type: String, default: null },
    scopeKey: { type: String, required: true, default: 'GLOBAL' },
    parentEntityId: { type: String, required: true },
    childEntityId: { type: String, required: true },
    relationshipType: { type: String, required: true },
    createdAt: { type: Date, default: () => new Date() },
  },
  baseSchemaOptions('entity_relationships', false),
);
entityRelationshipSchema.index(
  { scopeKey: 1, parentEntityId: 1, childEntityId: 1, relationshipType: 1 },
  { unique: true },
);

module.exports = {
  Entity: mongoose.model('Entity', entitySchema),
  EntityAlias: mongoose.model('EntityAlias', entityAliasSchema),
  EntityRelationship: mongoose.model('EntityRelationship', entityRelationshipSchema),
};
