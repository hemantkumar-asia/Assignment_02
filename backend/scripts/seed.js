const { randomUUID } = require('node:crypto');
const { connectDB, disconnectDB } = require('../config/db');
const {
  TransactionCategory,
  Entity,
  EntityAlias,
  TransactionRule,
  RuleVersion,
  KnowledgeProduct,
  MerchantProductLink,
  ProductCategoryLink,
} = require('../models');
const {
  GLOBAL_CATEGORY_CATALOGUE,
  GLOBAL_MERCHANT_DEFINITIONS,
  GLOBAL_PRODUCT_CATALOGUE,
} = require('../services/catalogue');
const logger = require('../utils/logger');

async function seedSystemData() {
  const categoryMap = new Map();
  const entityMap = new Map();

  // Phase 1: Global Category Catalogue (idempotent upsert via scopeKey + slug)
  for (const cat of GLOBAL_CATEGORY_CATALOGUE) {
    const parent = await TransactionCategory.findOneAndUpdate(
      { scopeKey: 'GLOBAL', slug: cat.slug },
      {
        $set: { name: cat.name, applicableEventTypes: cat.events, isActive: true },
        $setOnInsert: {
          _id: randomUUID(),
          userId: null,
          scopeKey: 'GLOBAL',
          parentId: null,
          slug: cat.slug,
          isSystem: true,
          isCustom: false,
        },
      },
      { upsert: true, new: true },
    ).lean();
    categoryMap.set(cat.slug, parent._id);

    for (const child of cat.children) {
      const createdChild = await TransactionCategory.findOneAndUpdate(
        { scopeKey: 'GLOBAL', slug: child.slug },
        {
          $set: {
            name: child.name,
            parentId: parent._id,
            applicableEventTypes: child.events || cat.events,
            isActive: true,
          },
          $setOnInsert: {
            _id: randomUUID(),
            userId: null,
            scopeKey: 'GLOBAL',
            slug: child.slug,
            isSystem: true,
            isCustom: false,
          },
        },
        { upsert: true, new: true },
      ).lean();
      categoryMap.set(child.slug, createdChild._id);
    }
  }

  // Phase 2a: Global Entities, Aliases & System Merchant Rules
  for (const ent of GLOBAL_MERCHANT_DEFINITIONS) {
    const normalizedName = ent.canonicalName.toUpperCase();
    const entity = await Entity.findOneAndUpdate(
      { scopeKey: 'GLOBAL', entityType: ent.entityType, normalizedName },
      {
        $set: {
          canonicalName: ent.canonicalName,
          isSystem: true,
          isVerified: true,
          isActive: true,
        },
        $setOnInsert: {
          _id: randomUUID(),
          userId: null,
          scopeKey: 'GLOBAL',
          entityType: ent.entityType,
          normalizedName,
          defaultEventType: ent.entityType === 'MERCHANT' ? 'EXPENSE' : null,
          metadata: null,
        },
      },
      { upsert: true, new: true },
    ).lean();
    entityMap.set(ent.canonicalName, entity._id);

    for (const alias of ent.aliases) {
      await EntityAlias.findOneAndUpdate(
        { scopeKey: 'GLOBAL', normalizedAlias: alias.normalized, matchType: alias.matchType },
        {
          $set: { entityId: entity._id, isActive: true },
          $setOnInsert: {
            _id: randomUUID(),
            userId: null,
            scopeKey: 'GLOBAL',
            aliasRaw: alias.raw,
            normalizedAlias: alias.normalized,
            matchType: alias.matchType,
            isUserConfirmed: true,
            confidenceScore: '1.0000',
          },
        },
        { upsert: true, new: true },
      );
    }

    if (ent.defaultCategorySlug) {
      const categoryId = categoryMap.get(ent.defaultCategorySlug);
      if (categoryId) {
        const existingRule = await TransactionRule.findOne({
          userId: null,
          scope: 'SYSTEM_MERCHANT',
          targetEntityId: entity._id,
        }).lean();

        if (!existingRule) {
          const ruleId = randomUUID();
          const versionId = randomUUID();
          await TransactionRule.create({
            _id: ruleId,
            userId: null,
            name: `System merchant mapping: ${ent.canonicalName}`,
            scope: 'SYSTEM_MERCHANT',
            priorityTier: 4,
            priority: 100,
            conditions: { entityId: entity._id, eventType: 'EXPENSE' },
            targetEntityId: entity._id,
            targetEventType: 'EXPENSE',
            targetCategoryId: categoryId,
            isUserConfirmed: false,
            isActive: true,
            currentVersion: 1,
            currentVersionId: versionId,
            expiresAt: null,
          });
          await RuleVersion.create({
            _id: versionId,
            ruleId,
            versionNumber: 1,
            scope: 'SYSTEM_MERCHANT',
            priorityTier: 4,
            priority: 100,
            conditions: { entityId: entity._id, eventType: 'EXPENSE' },
            targetEntityId: entity._id,
            targetEventType: 'EXPENSE',
            targetCategoryId: categoryId,
            changeNote: 'Initial system seed',
            createdBy: 'SYSTEM',
          });
        }
      }
    }
  }

  // Phase 2b: Global Product & Category Knowledge Graph
  for (const prodDef of GLOBAL_PRODUCT_CATALOGUE) {
    const product = await KnowledgeProduct.findOneAndUpdate(
      { slug: prodDef.slug },
      {
        $set: {
          name: prodDef.name,
          normalizedName: prodDef.name.toUpperCase(),
          keywords: prodDef.keywords,
          isActive: true,
        },
        $setOnInsert: {
          _id: randomUUID(),
          slug: prodDef.slug,
          version: 1,
        },
      },
      { upsert: true, new: true },
    ).lean();

    for (const mLink of prodDef.merchants) {
      const entityId = entityMap.get(mLink.merchantName);
      if (!entityId) continue;
      await MerchantProductLink.findOneAndUpdate(
        { entityId, productId: product._id },
        {
          $set: {
            strength: mLink.strength,
            evidenceSource: mLink.evidenceSource,
            isActive: true,
          },
          $setOnInsert: { _id: randomUUID(), entityId, productId: product._id, version: 1 },
        },
        { upsert: true, new: true },
      );
    }

    for (const cLink of prodDef.categories) {
      const categoryId = categoryMap.get(cLink.categorySlug);
      if (!categoryId) continue;
      await ProductCategoryLink.findOneAndUpdate(
        { productId: product._id, categoryId },
        {
          $set: {
            strength: cLink.strength,
            evidenceSource: cLink.evidenceSource,
            isActive: true,
          },
          $setOnInsert: { _id: randomUUID(), productId: product._id, categoryId, version: 1 },
        },
        { upsert: true, new: true },
      );
    }
  }

  return { categoryMap, entityMap };
}

if (require.main === module) {
  connectDB()
    .then(() => seedSystemData())
    .then(() => {
      logger.info('MongoDB seed completed successfully');
      return disconnectDB();
    })
    .catch((err) => {
      logger.error('MongoDB seed failed', {
        error: err instanceof Error ? err.message : String(err),
      });
      process.exit(1);
    });
}

module.exports = { seedSystemData };
