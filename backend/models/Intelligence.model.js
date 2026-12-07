const mongoose = require('mongoose');
const { baseSchemaOptions, uuidIdField } = require('./modelOptions');

const knowledgeProductSchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    slug: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    normalizedName: { type: String, required: true },
    keywords: { type: [String], default: [] },
    isActive: { type: Boolean, default: true },
    version: { type: Number, default: 1 },
    createdAt: { type: Date, default: () => new Date() },
  },
  baseSchemaOptions('knowledge_products', false),
);

const merchantProductLinkSchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    entityId: { type: String, required: true },
    productId: { type: String, required: true },
    strength: { type: String, default: '0.8000' },
    evidenceSource: { type: String, required: true },
    isActive: { type: Boolean, default: true },
    version: { type: Number, default: 1 },
    createdAt: { type: Date, default: () => new Date() },
  },
  baseSchemaOptions('merchant_product_links', false),
);
merchantProductLinkSchema.index({ entityId: 1, productId: 1 }, { unique: true });

const productCategoryLinkSchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    productId: { type: String, required: true },
    categoryId: { type: String, required: true },
    strength: { type: String, default: '0.8000' },
    evidenceSource: { type: String, required: true },
    isActive: { type: Boolean, default: true },
    version: { type: Number, default: 1 },
    createdAt: { type: Date, default: () => new Date() },
  },
  baseSchemaOptions('product_category_links', false),
);
productCategoryLinkSchema.index({ productId: 1, categoryId: 1 }, { unique: true });

const userCategoryPatternSchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    userId: { type: String, required: true, index: true },
    entityId: { type: String, default: null },
    patternKey: { type: String, required: true },
    keywords: { type: [String], default: [] },
    categoryId: { type: String, required: true },
    eventType: { type: String, default: null },
    confirmationCount: { type: Number, default: 1 },
    strength: { type: String, default: '0.5000' },
    lastConfirmedAt: { type: Date, default: () => new Date() },
    createdAt: { type: Date, default: () => new Date() },
  },
  baseSchemaOptions('user_category_feedback_patterns', false),
);
userCategoryPatternSchema.index({ userId: 1, patternKey: 1, categoryId: 1 }, { unique: true });

const collectiveContributionSchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    eventId: { type: String, required: true, unique: true },
    contributorKey: { type: String, required: true, index: true },
    contributorKeyVersion: { type: Number, default: 1 },
    entityId: { type: String, default: null },
    normalizedMerchantKey: { type: String, default: null },
    contextKey: { type: String, required: true },
    productSlug: { type: String, default: null },
    categoryId: { type: String, required: true },
    eventType: { type: String, required: true },
    evidenceQuality: { type: String, required: true },
    contributionScope: { type: String, default: 'GLOBAL_PUBLIC' },
    isExplicitConfirmation: { type: Boolean, default: true },
    confirmedAt: { type: Date, required: true },
    eligibilityStatus: { type: String, required: true },
    eligibilityReason: { type: String, default: null },
    dedupKey: { type: String, required: true },
    supersededById: { type: String, default: null },
    withdrawnAt: { type: Date, default: null },
    withdrawalReason: { type: String, default: null },
    createdAt: { type: Date, default: () => new Date() },
  },
  baseSchemaOptions('collective_contributions', false),
);

const collectiveGraphVersionSchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    versionNumber: { type: Number, required: true, unique: true },
    status: { type: String, required: true },
    benchmarkMetrics: { type: mongoose.Schema.Types.Mixed, default: null },
    buildConfig: { type: mongoose.Schema.Types.Mixed, required: true },
    sourceWatermark: { type: Date, required: true },
    previousVersionId: { type: String, default: null },
    createdAt: { type: Date, default: () => new Date() },
    publishedAt: { type: Date, default: null },
  },
  baseSchemaOptions('collective_graph_versions', false),
);

const collectiveGraphNodeSchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    versionId: { type: String, required: true },
    nodeType: { type: String, required: true },
    nodeKey: { type: String, required: true },
    label: { type: String, required: true },
    entityId: { type: String, default: null },
    categoryId: { type: String, default: null },
    productId: { type: String, default: null },
    isActive: { type: Boolean, default: true },
    createdAt: { type: Date, default: () => new Date() },
  },
  baseSchemaOptions('collective_graph_nodes', false),
);
collectiveGraphNodeSchema.index({ versionId: 1, nodeType: 1, nodeKey: 1 }, { unique: true });

const collectiveGraphEdgeSchema = new mongoose.Schema(
  {
    _id: uuidIdField(),
    versionId: { type: String, required: true },
    edgeType: { type: String, required: true },
    sourceNodeId: { type: String, required: true },
    targetNodeId: { type: String, required: true },
    observationCount: { type: Number, required: true },
    distinctContributorCount: { type: Number, required: true },
    categoryShare: { type: String, required: true },
    evidenceQuality: { type: String, required: true },
    firstObservedAt: { type: Date, required: true },
    lastObservedAt: { type: Date, required: true },
    isActive: { type: Boolean, default: true },
    createdAt: { type: Date, default: () => new Date() },
  },
  baseSchemaOptions('collective_graph_edges', false),
);
collectiveGraphEdgeSchema.index(
  { versionId: 1, edgeType: 1, sourceNodeId: 1, targetNodeId: 1 },
  { unique: true },
);

module.exports = {
  KnowledgeProduct: mongoose.model('KnowledgeProduct', knowledgeProductSchema),
  MerchantProductLink: mongoose.model('MerchantProductLink', merchantProductLinkSchema),
  ProductCategoryLink: mongoose.model('ProductCategoryLink', productCategoryLinkSchema),
  UserCategoryPattern: mongoose.model('UserCategoryPattern', userCategoryPatternSchema),
  CollectiveContribution: mongoose.model('CollectiveContribution', collectiveContributionSchema),
  CollectiveGraphVersion: mongoose.model('CollectiveGraphVersion', collectiveGraphVersionSchema),
  CollectiveGraphNode: mongoose.model('CollectiveGraphNode', collectiveGraphNodeSchema),
  CollectiveGraphEdge: mongoose.model('CollectiveGraphEdge', collectiveGraphEdgeSchema),
};
