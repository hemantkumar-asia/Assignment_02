const { randomUUID } = require('node:crypto');
const Decimal = require('decimal.js');
const {
  CanonicalTransaction,
  CollectiveGraphEdge,
  CollectiveGraphNode,
  CollectiveGraphVersion,
  DecisionEvidence,
  Entity,
  EntityAlias,
  KnowledgeProduct,
  MerchantProductLink,
  ProductCategoryLink,
  TransactionCategory,
  User,
  UserCategoryPattern,
  UserFeedback,
  UserPreference,
} = require('../models');
const { addMoney, compareMoney, formatMoney, gteMoney, ltMoney, parseMoney, subtractMoney } = require('../utils/decimal');
const { NotFoundError } = require('../utils/errors');
const { toApiDoc, toApiDocs } = require('../utils/mongo-helpers');
const { sanitizeContextTokens } = require('./collective-privacy');
const { normalizeEntityText } = require('./fuzzy-matcher');

const HARD_MIN_DISTINCT_CONTRIBUTORS = 5;

const DEFAULT_SCORING_WEIGHTS = {
  exactMerchantAlias: '0.2000',
  productKeywordMatch: '0.4500',
  narrationCueMatch: '0.2500',
  previouslyConfirmedSimilar: '0.3500',
  recurringPattern: '0.2000',
  userProfileContext: '0.1000',
  userMerchantCategoryRel: '0.4000',
  collectiveGraphEvidence: '0.3900',
  autoAssignMinScore: '0.5500',
  suggestMinScore: '0.2500',
  conflictMargin: '0.1500',
};

const STOP_WORDS = new Set([
  'UPI', 'DR', 'CR', 'IMPS', 'NEFT', 'RTGS', 'POS', 'ATM', 'P2M', 'P2A',
  'VPS', 'IPS', 'MBK', 'TPT', 'MMT', 'NACH', 'ACH', 'ECS', 'TRF', 'TXN',
  'MOB', 'NET', 'PAID', 'RECEIVED', 'TO', 'FROM', 'BY', 'REF', 'UTR', 'RRN',
  'ORDER', 'PAY', 'INDIA', 'PVT', 'LTD', 'LIMITED', 'PAYMENT', 'TRANSACTION',
  'STATE', 'BANK', 'DEBIT', 'CREDIT', 'CARD', 'VISA', 'MASTERCARD', 'RUPAY',
  'GPAY', 'PHONEPE', 'BHIM', 'PAYTM', 'HDFC', 'ICICI', 'SBI', 'AXIS',
  'YESB', 'UTIB', 'KKBK', 'PYTM', 'YBL', 'IBL', 'AXL', 'OKICICI', 'OKAXIS',
  'OKSBI', 'OKHDFCBANK',
]);

const NARRATION_CUES = [
  { categorySlug: 'transportation-fuel', pattern: /\b(PETROL|DIESEL|FUEL|CNG\s*STATION)\b/i, label: 'fuel narration' },
  { categorySlug: 'transportation-vehicle-maintenance', pattern: /\b(LUBRICANTS?|ENGINE\s*OIL|GREASE|CAR\s*SERVICE|BIKE\s*SERVICE)\b/i, label: 'vehicle maintenance narration' },
  { categorySlug: 'transportation-taxi', pattern: /\b(CAB\s*RIDE|TAXI|AUTO\s*FARE)\b/i, label: 'taxi narration' },
  { categorySlug: 'shopping-electronics', pattern: /\b(ELECTRONICS|HEADPHONES|EARBUDS|LAPTOP|SMARTPHONE|CHARGER|MONITOR|KEYBOARD)\b/i, label: 'electronics narration' },
  { categorySlug: 'shopping-clothing', pattern: /\b(CLOTHING|APPAREL|SHIRT|JEANS|SNEAKERS|SHOES|FASHION|KURTA)\b/i, label: 'clothing narration' },
  { categorySlug: 'food-groceries', pattern: /\b(GROCER(?:Y|IES)|AMAZON\s*FRESH|SUPERMARKET|VEGETABLES|PROVISIONS|KIRANA|RASHAN|BLINKIT|ZEPTO|DMART|BIG\s*BAZAAR)\b/i, label: 'groceries narration' },
  { categorySlug: 'shopping-home-kitchen', pattern: /\b(HOME\s*(?:&|AND)?\s*KITCHEN|COOKWARE|APPLIANCE|UTENSILS|FURNITURE)\b/i, label: 'home & kitchen narration' },
  { categorySlug: 'food-restaurants', pattern: /\b(RESTAURANT|DINING|BISTRO|CAFE|BAKERY|PANIPURI|CHAAT|CHAT\s*HOUSE|DHABA|TIFFIN)\b/i, label: 'dining narration' },
  { categorySlug: 'food-delivery', pattern: /\b(FOOD\s*DELIVERY|MEAL\s*ORDER)\b/i, label: 'food delivery narration' },
  { categorySlug: 'healthcare-pharmacy', pattern: /\b(PHARMACY|MEDICINES?|CHEMIST|TABLETS|MEDICAL\s*STORE|MEDICOS?)\b/i, label: 'pharmacy narration' },
  { categorySlug: 'healthcare-hospital', pattern: /\b(HOSPITAL|CLINIC|DOCTOR|DENTAL)\b/i, label: 'hospital narration' },
  { categorySlug: 'healthcare-diagnostics', pattern: /\b(DIAGNOSTICS|PATHOLOGY|BLOOD\s*TEST|LAB\s*TEST)\b/i, label: 'diagnostics narration' },
  { categorySlug: 'utilities-electricity', pattern: /\b(ELECTRICITY|POWER\s*BILL|EB\s*BILL)\b/i, label: 'electricity narration' },
  { categorySlug: 'utilities-internet', pattern: /\b(BROADBAND|FIBER|WIFI\s*BILL|INTERNET\s*BILL)\b/i, label: 'internet narration' },
  { categorySlug: 'utilities-mobile', pattern: /\b(MOBILE\s*RECHARGE|POSTPAID|PREPAID\s*RECHARGE)\b/i, label: 'mobile bill narration' },
  { categorySlug: 'utilities-water-gas', pattern: /\b(WATER\s*BILL|PIPED\s*GAS|LPG\s*CYLINDER)\b/i, label: 'water/gas narration' },
  { categorySlug: 'housing-rent', pattern: /\b(HOUSE\s*RENT|MONTHLY\s*RENT|APARTMENT\s*RENT)\b/i, label: 'rent narration' },
  { categorySlug: 'entertainment-streaming', pattern: /\b(STREAMING|OTT\s*SUBSCRIPTION)\b/i, label: 'streaming narration' },
  { categorySlug: 'entertainment-events', pattern: /\b(MOVIE(?:\s*TICKET)?|CINEMAS?|MULTIPLEX|CONCERT|BOOKMYSHOW|PVR)\b/i, label: 'events narration' },
  { categorySlug: 'travel-flights', pattern: /\b(FLIGHT|AIRLINE|AIRFARE|BOARDING)\b/i, label: 'flight narration' },
  { categorySlug: 'travel-hotels', pattern: /\b(HOTEL|RESORT|ACCOMMODATION|STAY\s*BOOKING)\b/i, label: 'hotel narration' },
  { categorySlug: 'travel-rail-bus', pattern: /\b(IRCTC|RAIL\s*APP|RAILWAY|TRAIN\s*TICKET|METRO\s*RECHARGE|REDBUS|ABHIBUS|BUS\s*TICKET)\b/i, label: 'rail & transit narration' },
  { categorySlug: 'education-books-courses', pattern: /\b(TUITION|SCHOOL\s*FEE|COLLEGE\s*FEE|TEXTBOOK|COURSE|LEARNING\s*APP|COACHING|ACADEMY)\b/i, label: 'education narration' },
  { categorySlug: 'personal-care-fitness', pattern: /\b(GYM\s*MEMBERSHIP|FITNESS|WORKOUT)\b/i, label: 'fitness narration' },
  { categorySlug: 'personal-care-salon', pattern: /\b(SALON|HAIRCUT|GROOMING)\b/i, label: 'salon narration' },
  { categorySlug: 'financial-bank-fees', pattern: /\b(ANNUAL\s*FEE|CONVENIENCE\s*FEE|BANK\s*CHARGES|LATE\s*FEE)\b/i, label: 'bank charge narration' },
  { categorySlug: 'insurance-health', pattern: /\b(INSURANCE\s*PREMIUM|HEALTH\s*INSURANCE|TERM\s*PLAN|MOTOR\s*INSURANCE)\b/i, label: 'insurance narration' },
  { categorySlug: 'business-software', pattern: /\b(CLOUD\s*HOSTING|SOFTWARE\s*LICENSE|SAAS\s*SUBSCRIPTION)\b/i, label: 'business SaaS narration' },
];

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function mulMoneyStr(a, b) {
  return formatMoney(parseMoney(a).mul(parseMoney(b)), 4);
}

function extractMeaningfulTokens(text) {
  const preCleaned = String(text || '')
    .toUpperCase()
    .replace(/\bPAID\s+(?:BY|TO)\s+[A-Z\s]+BANK(?:\s+\d{2,6})?\b/g, ' ')
    .replace(/\bUPI\s+(?:TRANSACTION|TXN)\s+ID[:\s-]*\d*\b/g, ' ')
    .replace(/@[A-Z0-9.-]+/g, ' ');
  const cleaned = normalizeEntityText(preCleaned);
  const tokens = cleaned
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !/^\d+$/.test(t) && !STOP_WORDS.has(t));
  return Array.from(new Set(tokens));
}

function jaccardTokens(a, b) {
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let inter = 0;
  for (const t of setA) {
    if (setB.has(t)) inter++;
  }
  const union = setA.size + setB.size - inter;
  return union === 0 ? 0 : inter / union;
}

function hasKeywordMatch(upperText, keyword) {
  const kwUpper = String(keyword || '').trim().toUpperCase();
  if (!kwUpper) return false;
  const re = new RegExp(`(?:^|[^A-Z0-9])${escapeRegex(kwUpper)}(?:[^A-Z0-9]|$)`);
  return re.test(upperText);
}

function mapEdgeTypeToScope(edgeType) {
  switch (edgeType) {
    case 'MERCHANT_CONTEXT_TO_CATEGORY':
      return 'MERCHANT_CONTEXT';
    case 'PRODUCT_KEYWORD_TO_CATEGORY':
      return 'PRODUCT_TO_CATEGORY';
    case 'NARRATION_PATTERN_TO_CATEGORY':
      return 'NARRATION_PATTERN';
    default:
      return 'MERCHANT_WIDE';
  }
}

function matchCollectiveEdgesFromDocs({ nodes, edges, categoriesMap, productsList, description, merchantName, entityId, productSlug }) {
  const nodeById = new Map(nodes.map((n) => [n._id, n]));
  const sampleTokens = new Set(sanitizeContextTokens(description));
  const sampleRawUpper = String(description || '').toUpperCase();
  const byCategory = new Map();

  for (const edge of edges) {
    if (!edge.isActive || edge.distinctContributorCount < HARD_MIN_DISTINCT_CONTRIBUTORS) continue;
    const src = nodeById.get(edge.sourceNodeId);
    const dst = nodeById.get(edge.targetNodeId);
    if (!src || !dst || !src.isActive || !dst.isActive || !dst.categoryId) continue;

    const category = categoriesMap.get(dst.categoryId);
    if (!category || !category.isActive || category.isCustom) continue;

    let matches = false;
    let scopeMultiplier = '0';

    if (edge.edgeType === 'MERCHANT_CONTEXT_TO_CATEGORY') {
      const sepIdx = src.nodeKey.indexOf('::');
      if (sepIdx > 0) {
        const merchantPart = src.nodeKey.slice(0, sepIdx);
        const contextPart = src.nodeKey.slice(sepIdx + 2);
        const merchantTokens = sanitizeContextTokens(merchantPart);
        const merchantExplicit = merchantName
          ? sanitizeContextTokens(merchantName).some((t) => merchantTokens.includes(t))
          : false;
        const merchantInText = merchantTokens.length > 0 && merchantTokens.every((t) => sampleTokens.has(t));

        if (merchantExplicit || merchantInText) {
          if (contextPart.startsWith('PROD:')) {
            const slug = contextPart.slice(5).toLowerCase();
            if (productSlug && productSlug.toLowerCase() === slug) {
              matches = true;
              scopeMultiplier = '1.0000';
            } else {
              const prod = productsList.find((p) => p.slug.toLowerCase() === slug && p.isActive);
              if (prod && prod.keywords.some((kw) => sampleRawUpper.includes(kw.toUpperCase()))) {
                matches = true;
                scopeMultiplier = '0.9600';
              }
            }
          } else {
            const ctxTokens = contextPart.split('_').filter((t) => t.length >= 3);
            if (ctxTokens.length > 0 && ctxTokens.every((t) => sampleTokens.has(t))) {
              matches = true;
              scopeMultiplier = '0.9800';
            }
          }
        }
      }
    } else if (edge.edgeType === 'PRODUCT_KEYWORD_TO_CATEGORY') {
      const prod = src.productId
        ? productsList.find((p) => p._id === src.productId)
        : productsList.find((p) => src.nodeKey === `product:${p.slug}`);
      if (prod && productSlug && prod.slug === productSlug) {
        matches = true;
        scopeMultiplier = '0.9800';
      } else if (prod && prod.keywords.some((kw) => sampleRawUpper.includes(kw.toUpperCase()))) {
        matches = true;
        scopeMultiplier = '0.9500';
      }
    } else if (edge.edgeType === 'MERCHANT_TO_CATEGORY') {
      if (src.entityId && entityId && src.entityId === entityId) {
        matches = true;
        scopeMultiplier = '0.9600';
      } else {
        const labelTokens = sanitizeContextTokens(src.label);
        if (labelTokens.length > 0 && labelTokens.every((t) => sampleTokens.has(t))) {
          matches = true;
          scopeMultiplier = '0.9500';
        }
      }
    } else if (edge.edgeType === 'NARRATION_PATTERN_TO_CATEGORY') {
      const rawPattern = src.nodeKey.startsWith('PATTERN:') ? src.nodeKey.slice(8) : src.nodeKey;
      const patTokens = rawPattern.split('_').filter((t) => t.length >= 3 && t !== 'GENERIC');
      if (patTokens.length > 0) {
        const matchedCount = patTokens.filter((t) => sampleTokens.has(t)).length;
        if (matchedCount === patTokens.length) {
          matches = true;
          scopeMultiplier = '0.9600';
        } else if (patTokens.length >= 3 && matchedCount >= 2) {
          const ratio = new Decimal(matchedCount).div(patTokens.length);
          if (ratio.gte('0.60')) {
            matches = true;
            scopeMultiplier = ratio.mul('0.85').toFixed(4);
          }
        }
      }
    }

    if (!matches) continue;

    const excess = Math.min(10, Math.max(0, edge.distinctContributorCount - 5));
    const contributorFactor = new Decimal('0.7500').plus(new Decimal(excess).div(40));
    const normalizedStrength = new Decimal(edge.categoryShare)
      .mul(new Decimal(edge.evidenceQuality))
      .mul(new Decimal(scopeMultiplier))
      .mul(contributorFactor)
      .toFixed(4);

    const band =
      edge.distinctContributorCount >= 25
        ? '25+'
        : edge.distinctContributorCount >= 10
          ? '10-24'
          : '5-9';

    const detail = {
      edgeId: edge._id,
      edgeType: edge.edgeType,
      sourceNodeId: src._id,
      sourceLabel: src.label,
      targetCategoryId: category._id,
      targetCategorySlug: category.slug,
      targetCategoryName: category.name,
      evidenceScope: mapEdgeTypeToScope(edge.edgeType),
      distinctContributorCount: edge.distinctContributorCount,
      contributorSupportBand: band,
      categoryShare: edge.categoryShare,
      evidenceQuality: edge.evidenceQuality,
      scopeMultiplier,
      normalizedStrength,
    };

    const existing = byCategory.get(category._id);
    if (!existing || new Decimal(detail.normalizedStrength).gt(new Decimal(existing.normalizedStrength))) {
      byCategory.set(category._id, detail);
    }
  }

  return Array.from(byCategory.values()).sort((a, b) => {
    const cmp = new Decimal(b.normalizedStrength).cmp(new Decimal(a.normalizedStrength));
    if (cmp !== 0) return cmp;
    return a.targetCategorySlug.localeCompare(b.targetCategorySlug);
  });
}

class DynamicCategoryIntelligenceService {
  constructor(defaultWeights = DEFAULT_SCORING_WEIGHTS) {
    this.defaultWeights = defaultWeights;
  }

  async resolveMerchantContext(userId, txn, productsById) {
    let merchantEntityId = txn.entityId || null;
    let merchantName = null;

    if (merchantEntityId) {
      const ent = await Entity.findById(merchantEntityId).lean();
      merchantName = ent ? ent.canonicalName : null;
    } else {
      const cleanedDesc = normalizeEntityText(txn.normalizedDescription);
      const accessibleAliases = await EntityAlias.find({
        isActive: true,
        matchType: { $ne: 'PATTERN' },
        $or: [{ userId: null }, { userId }],
      }).lean();

      accessibleAliases.sort((a, b) => b.normalizedAlias.length - a.normalizedAlias.length);
      for (const al of accessibleAliases) {
        const normAl = normalizeEntityText(al.normalizedAlias);
        if (normAl.length < 3) continue;
        if (
          cleanedDesc === normAl ||
          new RegExp(`(?:^|\\s)${escapeRegex(normAl)}(?:\\s|$)`).test(cleanedDesc)
        ) {
          const ent = await Entity.findById(al.entityId).lean();
          if (ent) {
            merchantEntityId = ent._id;
            merchantName = ent.canonicalName;
            break;
          }
        }
      }
    }

    const linkedProductMap = new Map();
    const candidateCategoryMap = new Map();

    if (merchantEntityId) {
      const mLinks = await MerchantProductLink.find({
        isActive: true,
        entityId: merchantEntityId,
      }).lean();

      if (mLinks.length > 0) {
        const productIds = mLinks.map((ml) => ml.productId);
        const cLinksAll = await ProductCategoryLink.find({
          isActive: true,
          productId: { $in: productIds },
        }).lean();

        for (const ml of mLinks) {
          const product = productsById.get(ml.productId);
          if (!product || !product.isActive) continue;
          linkedProductMap.set(ml.productId, ml.strength);

          for (const cl of cLinksAll) {
            if (cl.productId !== product._id) continue;
            const combined = mulMoneyStr(ml.strength, cl.strength);
            const prev = candidateCategoryMap.get(cl.categoryId);
            if (!prev || compareMoney(combined, prev) > 0) {
              candidateCategoryMap.set(cl.categoryId, combined);
            }
          }
        }
      }
    }

    return { merchantEntityId, merchantName, linkedProductMap, candidateCategoryMap };
  }

  async predictCategory({ userId, canonicalTransaction: txn, weights = {}, persistEvidence = true }) {
    const user = await User.findById(userId).lean();
    if (!user) throw new NotFoundError('User', userId);

    const w = { ...this.defaultWeights, ...weights };
    const upperDesc = `${txn.originalDescription} ${txn.normalizedDescription}`.toUpperCase();
    const txnTokens = extractMeaningfulTokens(txn.normalizedDescription);

    const [categories, products, productCatLinks, userPatterns, confirmedTxns, profilePref] =
      await Promise.all([
        TransactionCategory.find({
          isActive: true,
          $or: [{ userId: null }, { userId }],
        }).lean(),
        KnowledgeProduct.find({ isActive: true }).lean(),
        ProductCategoryLink.find({ isActive: true }).lean(),
        UserCategoryPattern.find({ userId }).lean(),
        CanonicalTransaction.find({
          userId,
          _id: { $ne: txn.id },
          isUserConfirmed: true,
          categoryId: { $ne: null },
        }).lean(),
        UserPreference.findOne({ userId, preferenceKey: 'categoryProfile' }).lean(),
      ]);

    const categoryMap = new Map(categories.map((c) => [c._id, toApiDoc(c)]));
    const getCategoryBySlug = (slug) =>
      Array.from(categoryMap.values()).find((c) => c.scopeKey === 'GLOBAL' && c.slug === slug && c.isActive) || null;
    const productsById = new Map(products.map((p) => [p._id, p]));

    const bucketMap = new Map();
    const addSignal = (signal) => {
      const cat = categoryMap.get(signal.categoryId);
      if (!cat || !cat.isActive) return;
      if (cat.userId !== null && cat.userId !== userId) return;

      const entry = bucketMap.get(cat.id) || {
        category: cat,
        score: new Decimal(0),
        matchedProducts: new Set(),
        signals: [],
      };
      entry.score = addMoney(entry.score, signal.contribution);
      if (signal.productSlug) entry.matchedProducts.add(signal.productSlug);
      entry.signals.push(signal);
      bucketMap.set(cat.id, entry);
    };

    const { merchantEntityId, merchantName, linkedProductMap, candidateCategoryMap } =
      await this.resolveMerchantContext(userId, txn, productsById);

    // 1. Global Product Keyword Match
    for (const prod of products) {
      const matchedKw = (prod.keywords || []).find((kw) => hasKeywordMatch(upperDesc, kw));
      if (!matchedKw) continue;
      for (const cl of productCatLinks) {
        if (cl.productId !== prod._id) continue;
        const cat = categoryMap.get(cl.categoryId);
        if (!cat) continue;
        const contrib = mulMoneyStr(w.productKeywordMatch, cl.strength);
        addSignal({
          signalType: 'PRODUCT_KEYWORD_MATCH',
          categoryId: cat.id,
          categorySlug: cat.slug,
          categoryName: cat.name,
          rawWeight: w.productKeywordMatch,
          contribution: contrib,
          productId: prod._id,
          productSlug: prod.slug,
          detail: `Matched product "${prod.name}" keyword "${matchedKw}" -> ${cat.name} (strength ${cl.strength})`,
          metadata: { matchedKeyword: matchedKw, linkStrength: cl.strength },
        });
      }
    }

    // 2. Merchant-to-Product Affinity
    if (merchantEntityId && candidateCategoryMap.size > 0) {
      const effectiveMerchantWeight =
        candidateCategoryMap.size === 1
          ? formatMoney(Decimal.max(parseMoney(w.exactMerchantAlias), new Decimal('0.3000')), 4)
          : w.exactMerchantAlias;
      for (const [categoryId, strength] of candidateCategoryMap.entries()) {
        const cat = categoryMap.get(categoryId);
        if (!cat) continue;
        const contrib = mulMoneyStr(effectiveMerchantWeight, strength);
        addSignal({
          signalType: 'EXACT_MERCHANT_ALIAS',
          categoryId: cat.id,
          categorySlug: cat.slug,
          categoryName: cat.name,
          rawWeight: effectiveMerchantWeight,
          contribution: contrib,
          detail: `Merchant "${merchantName}" catalog links to ${cat.name} (strength ${strength})`,
          metadata: {
            merchantEntityId,
            merchantCategoryCount: candidateCategoryMap.size,
            merchantProductLinks: linkedProductMap.size,
          },
        });
      }
    }

    // 3. Narration Cues
    for (const cue of NARRATION_CUES) {
      if (!cue.pattern.test(upperDesc)) continue;
      const cat = getCategoryBySlug(cue.categorySlug);
      if (!cat) continue;
      addSignal({
        signalType: 'TRANSACTION_NARRATION',
        categoryId: cat.id,
        categorySlug: cat.slug,
        categoryName: cat.name,
        rawWeight: w.narrationCueMatch,
        contribution: w.narrationCueMatch,
        detail: `Transaction narration matched ${cue.label} -> ${cat.name}`,
        metadata: { cue: cue.label },
      });
    }

    // 4. User-Specific Learned Patterns
    for (const pat of userPatterns) {
      const cat = categoryMap.get(pat.categoryId);
      if (!cat) continue;
      let matched = false;
      let matchScale = 1;
      let matchBasis = '';

      if (pat.entityId && merchantEntityId && pat.entityId === merchantEntityId) {
        if (!pat.keywords || pat.keywords.length === 0) {
          matched = true;
          matchBasis = 'user entity history';
        } else {
          const kwOverlap = pat.keywords.filter((kw) => txnTokens.includes(kw));
          if (kwOverlap.length > 0) {
            matched = true;
            matchScale = kwOverlap.length / pat.keywords.length;
            matchBasis = `user entity + keywords (${kwOverlap.join(', ')})`;
          }
        }
      } else if (pat.keywords && pat.keywords.length > 0) {
        const kwOverlap = pat.keywords.filter((kw) => hasKeywordMatch(upperDesc, kw));
        if (kwOverlap.length > 0 && kwOverlap.length >= Math.min(2, pat.keywords.length)) {
          matched = true;
          const denom = Math.max(1, Math.min(pat.keywords.length, txnTokens.length || pat.keywords.length));
          matchScale = Math.min(1, kwOverlap.length / denom);
          matchBasis = `user keyword pattern (${kwOverlap.join(', ')})`;
        }
      }

      if (matched) {
        const baseStrength =
          pat.confirmationCount >= 3 ? '1.0000' : pat.confirmationCount === 2 ? '0.7500' : pat.strength;
        const effectiveStrength = mulMoneyStr(baseStrength, matchScale.toFixed(4));
        const contrib = mulMoneyStr(w.userMerchantCategoryRel, effectiveStrength);
        addSignal({
          signalType: 'USER_MERCHANT_CATEGORY_REL',
          categoryId: cat.id,
          categorySlug: cat.slug,
          categoryName: cat.name,
          rawWeight: w.userMerchantCategoryRel,
          contribution: contrib,
          patternId: pat._id,
          detail: `User pattern (${matchBasis}, confirmations=${pat.confirmationCount}) -> ${cat.name}`,
          metadata: {
            confirmationCount: pat.confirmationCount,
            patternKey: pat.patternKey,
            effectiveStrength,
          },
        });
      }
    }

    // 5. Previously Confirmed Similar Transactions
    const confirmedByCat = new Map();
    for (const prev of confirmedTxns) {
      const prevTokens = extractMeaningfulTokens(prev.normalizedDescription);
      const tokSim = jaccardTokens(txnTokens, prevTokens);
      const sameEntity = Boolean(merchantEntityId && prev.entityId === merchantEntityId);
      if (!sameEntity && (txnTokens.length === 0 || prevTokens.length === 0 || tokSim < 0.45)) continue;
      const similarity = sameEntity ? Math.max(0.6, tokSim) : tokSim;
      const cur = confirmedByCat.get(prev.categoryId) || { maxSim: 0, count: 0 };
      confirmedByCat.set(prev.categoryId, {
        maxSim: Math.max(cur.maxSim, similarity),
        count: cur.count + 1,
      });
    }

    for (const [catId, info] of confirmedByCat.entries()) {
      const cat = categoryMap.get(catId);
      if (!cat) continue;
      const countMultiplier = info.count >= 2 ? 1 : 0.7;
      const eff = Math.min(1, info.maxSim * countMultiplier).toFixed(4);
      const contrib = mulMoneyStr(w.previouslyConfirmedSimilar, eff);
      addSignal({
        signalType: 'PREVIOUSLY_CONFIRMED_SIMILAR',
        categoryId: cat.id,
        categorySlug: cat.slug,
        categoryName: cat.name,
        rawWeight: w.previouslyConfirmedSimilar,
        contribution: contrib,
        detail: `${info.count} user-confirmed similar transaction(s) (similarity=${info.maxSim.toFixed(2)})`,
        metadata: { confirmedCount: info.count, similarity: info.maxSim },
      });
    }

    // 6. Recurring Transaction Patterns
    const normalizedPatternKey = txnTokens.join(' ');
    const txnPostedDay = new Date(txn.postedDate).toISOString().slice(0, 10);
    if (normalizedPatternKey.length >= 3) {
      const recurringDatesByCat = new Map();
      for (const prev of confirmedTxns) {
        const prevKey = extractMeaningfulTokens(prev.normalizedDescription).join(' ');
        if (prevKey === normalizedPatternKey) {
          const day = new Date(prev.postedDate).toISOString().slice(0, 10);
          if (day !== txnPostedDay) {
            const set = recurringDatesByCat.get(prev.categoryId) || new Set();
            set.add(day);
            recurringDatesByCat.set(prev.categoryId, set);
          }
        }
      }
      for (const [catId, days] of recurringDatesByCat.entries()) {
        if (days.size >= 2) {
          const cat = categoryMap.get(catId);
          if (!cat) continue;
          addSignal({
            signalType: 'RECURRING_PATTERN',
            categoryId: cat.id,
            categorySlug: cat.slug,
            categoryName: cat.name,
            rawWeight: w.recurringPattern,
            contribution: w.recurringPattern,
            detail: `Recurring counterparty pattern "${normalizedPatternKey}" seen across ${days.size} distinct prior dates`,
            metadata: { priorDistinctDates: days.size },
          });
        }
      }
    }

    // 7. User Profile Context
    if (profilePref && profilePref.preferenceValue && typeof profilePref.preferenceValue.defaultSegment === 'string' && bucketMap.size > 0) {
      const seg = profilePref.preferenceValue.defaultSegment.toUpperCase();
      const finCtx =
        profilePref.preferenceValue.financialContext &&
        typeof profilePref.preferenceValue.financialContext === 'object' &&
        !Array.isArray(profilePref.preferenceValue.financialContext)
          ? profilePref.preferenceValue.financialContext
          : {};

      const boostIfCandidate = (slug, detail) => {
        const cat = getCategoryBySlug(slug);
        if (!cat || !bucketMap.has(cat.id)) return;
        addSignal({
          signalType: 'USER_PROFILE_CONTEXT',
          categoryId: cat.id,
          categorySlug: cat.slug,
          categoryName: cat.name,
          rawWeight: w.userProfileContext,
          contribution: w.userProfileContext,
          detail,
        });
      };

      if (seg === 'BUSINESS') {
        if (finCtx.tracksSoftwareSubscriptions !== false) {
          boostIfCandidate('business-software', 'User profile context (Business) supports Software & Cloud when applicable');
        }
        if (finCtx.tracksOperatingExpenses === true) {
          boostIfCandidate('business-supplies', 'User profile context (Business) supports Office & Supplies when applicable');
        }
      } else if (seg === 'PERSONAL') {
        if (finCtx.tracksUtilityBills === true) {
          for (const slug of ['utilities-electricity', 'utilities-internet', 'utilities-mobile', 'utilities-water-gas', 'housing-rent']) {
            boostIfCandidate(slug, 'User profile context (Personal Household) supports recurring bill tracking when applicable');
          }
        }
        if (finCtx.tracksSharedSpending === true) {
          boostIfCandidate('food-restaurants', 'User profile context (Personal Household) notes shared dining spending when applicable');
        }
      } else if (seg === 'SALARIED') {
        if (finCtx.hasRegularIncome === true && txn.eventType === 'INCOME') {
          boostIfCandidate('income-salary', 'User profile context (Salaried) notes regular salary income when applicable');
        }
      } else if (seg === 'FREELANCE') {
        if (finCtx.tracksClientPayments === true && txn.eventType === 'INCOME') {
          boostIfCandidate('income-freelance', 'User profile context (Freelance) notes client payments when applicable');
        }
        if (finCtx.tracksWorkExpenses === true && txn.eventType === 'EXPENSE') {
          boostIfCandidate('business-software', 'User profile context (Freelance) supports work software expenses when applicable');
          boostIfCandidate('business-supplies', 'User profile context (Freelance) supports work supplies expenses when applicable');
        }
      } else if (seg === 'STUDENT') {
        if (finCtx.tracksEducationExpenses !== false) {
          boostIfCandidate('education-books-courses', 'User profile context (Student) supports education expenses when applicable');
          boostIfCandidate('education-tuition', 'User profile context (Student) supports tuition expenses when applicable');
        }
      }
    }

    // Baseline non-collective snapshot
    const nonCollectiveScores = new Map();
    for (const [catId, entry] of bucketMap.entries()) {
      nonCollectiveScores.set(catId, formatMoney(entry.score, 4));
    }
    const nonCollectiveSorted = Array.from(bucketMap.values())
      .map((entry) => ({
        categoryId: entry.category.id,
        categorySlug: entry.category.slug,
        score: formatMoney(entry.score, 4),
      }))
      .sort((a, b) => compareMoney(b.score, a.score) || a.categorySlug.localeCompare(b.categorySlug));
    const baselineTop = nonCollectiveSorted[0] || null;
    const baselineSecond = nonCollectiveSorted[1] || null;
    const baselineConflict = Boolean(
      baselineTop &&
        baselineSecond &&
        ltMoney(subtractMoney(baselineTop.score, baselineSecond.score), w.conflictMargin) &&
        gteMoney(baselineSecond.score, w.suggestMinScore),
    );
    const baselineQualifiesAutoAssign = Boolean(
      baselineTop && gteMoney(baselineTop.score, w.autoAssignMinScore) && !baselineConflict,
    );

    // 8. Collective Graph Suggestion-Only Signal
    let collectiveExplanation = null;
    try {
      const activeVersion = await CollectiveGraphVersion.findOne({ status: 'ACTIVE' })
        .sort({ versionNumber: -1 })
        .lean();

      if (activeVersion) {
        const [versionNodes, versionEdges] = await Promise.all([
          CollectiveGraphNode.find({ versionId: activeVersion._id, isActive: true }).lean(),
          CollectiveGraphEdge.find({
            versionId: activeVersion._id,
            isActive: true,
            distinctContributorCount: { $gte: HARD_MIN_DISTINCT_CONTRIBUTORS },
          }).lean(),
        ]);

        if (versionNodes.length > 0 && versionEdges.length > 0) {
          const matchedProd = products.find((p) => (p.keywords || []).some((kw) => hasKeywordMatch(upperDesc, kw)));
          const categoriesDocMap = new Map(categories.map((c) => [c._id, c]));
          const matchedCollective = matchCollectiveEdgesFromDocs({
            nodes: versionNodes,
            edges: versionEdges,
            categoriesMap: categoriesDocMap,
            productsList: products,
            description: `${txn.originalDescription} ${txn.normalizedDescription}`,
            merchantName,
            entityId: merchantEntityId,
            productSlug: matchedProd ? matchedProd.slug : null,
          });

          if (matchedCollective.length > 0) {
            const matchedRelationships = [];
            for (const m of matchedCollective) {
              const cat = categoryMap.get(m.targetCategoryId);
              if (!cat || !cat.isActive || cat.isCustom || cat.userId !== null) continue;
              const contrib = mulMoneyStr(w.collectiveGraphEvidence, m.normalizedStrength);
              const relationshipUsed = `${m.edgeType}: ${m.sourceLabel} -> ${m.targetCategoryName}`;

              addSignal({
                signalType: 'COLLECTIVE_GRAPH_EVIDENCE',
                categoryId: cat.id,
                categorySlug: cat.slug,
                categoryName: cat.name,
                rawWeight: w.collectiveGraphEvidence,
                contribution: contrib,
                detail: `Collective v${activeVersion.versionNumber} (${m.evidenceScope}, support=${m.contributorSupportBand}, share=${m.categoryShare}) -> ${cat.name}`,
                metadata: {
                  activeGraphVersionId: activeVersion._id,
                  activeGraphVersionNumber: activeVersion.versionNumber,
                  relationshipUsed,
                  contributorSupportBand: m.contributorSupportBand,
                  evidenceScope: m.evidenceScope,
                  categoryShare: m.categoryShare,
                },
              });

              matchedRelationships.push({
                edgeId: m.edgeId,
                edgeType: m.edgeType,
                relationshipUsed,
                targetCategoryId: cat.id,
                targetCategorySlug: cat.slug,
                targetCategoryName: cat.name,
                evidenceScope: m.evidenceScope,
                contributorSupportBand: m.contributorSupportBand,
                categoryShare: m.categoryShare,
                collectiveScoreContribution: contrib,
              });
            }

            if (matchedRelationships.length > 0) {
              const primary = matchedRelationships[0];
              const collectiveConflicts = [];
              if (matchedRelationships.length > 1) {
                const runnerUp = matchedRelationships[1];
                const cDelta = subtractMoney(primary.collectiveScoreContribution, runnerUp.collectiveScoreContribution);
                if (ltMoney(cDelta, w.conflictMargin)) {
                  collectiveConflicts.push(
                    `Collective graph has competing candidates: "${primary.targetCategoryName}" (${primary.collectiveScoreContribution}) vs "${runnerUp.targetCategoryName}" (${runnerUp.collectiveScoreContribution})`,
                  );
                }
              }
              if (baselineTop && baselineTop.categoryId !== primary.targetCategoryId && gteMoney(baselineTop.score, w.suggestMinScore)) {
                collectiveConflicts.push(
                  `Collective suggestion "${primary.targetCategoryName}" differs from personal/product baseline "${baselineTop.categorySlug}" (${baselineTop.score}); higher precedence preserved`,
                );
              }

              collectiveExplanation = {
                mode: 'SUGGESTION_ONLY',
                activeGraphVersionId: activeVersion._id,
                activeGraphVersionNumber: activeVersion.versionNumber,
                relationshipUsed: primary.relationshipUsed,
                contributorSupportBand: primary.contributorSupportBand,
                evidenceScope: primary.evidenceScope,
                collectiveScoreContribution: primary.collectiveScoreContribution,
                matchedRelationships,
                conflictingEvidence: collectiveConflicts,
                suggestionOnlyCappedFromAutoAssign: false,
                finalDecisionReason: '',
              };
            }
          }
        }
      }
    } catch {
      collectiveExplanation = null;
    }

    const rankedCandidates = Array.from(bucketMap.values())
      .map((entry) => ({
        categoryId: entry.category.id,
        categorySlug: entry.category.slug,
        categoryName: entry.category.name,
        rankingScore: formatMoney(entry.score, 4),
        matchedProducts: Array.from(entry.matchedProducts),
        signals: entry.signals,
      }))
      .sort((a, b) => compareMoney(b.rankingScore, a.rankingScore) || a.categorySlug.localeCompare(b.categorySlug));

    const rankingScores = {};
    for (const c of rankedCandidates) {
      rankingScores[c.categorySlug] = c.rankingScore;
    }

    const top = rankedCandidates[0] || null;
    const second = rankedCandidates[1] || null;

    const topSignalsNonMerchant = top
      ? top.signals.some((s) => s.signalType !== 'EXACT_MERCHANT_ALIAS' && s.signalType !== 'USER_PROFILE_CONTEXT')
      : false;
    const isMultiCategoryMerchant = candidateCategoryMap.size > 1;
    const blockedGenericMerchantAutoAssign = Boolean(isMultiCategoryMerchant && !topSignalsNonMerchant);

    const conflicts = [];
    if (top && second) {
      const delta = subtractMoney(top.rankingScore, second.rankingScore);
      const bothMeaningful =
        gteMoney(second.rankingScore, w.suggestMinScore) ||
        second.signals.some((s) => s.signalType === 'PRODUCT_KEYWORD_MATCH') ||
        (collectiveExplanation !== null &&
          !baselineQualifiesAutoAssign &&
          collectiveExplanation.matchedRelationships.length > 1);
      const onlyCollectiveSecond =
        baselineQualifiesAutoAssign &&
        second.signals.every((s) => s.signalType === 'COLLECTIVE_GRAPH_EVIDENCE');
      if (ltMoney(delta, w.conflictMargin) && bothMeaningful && !blockedGenericMerchantAutoAssign && !onlyCollectiveSecond) {
        conflicts.push({
          candidateCategoryIds: [top.categoryId, second.categoryId],
          candidateCategoryNames: [top.categoryName, second.categoryName],
          reason: `Competing candidates "${top.categoryName}" (${top.rankingScore}) and "${second.categoryName}" (${second.rankingScore}) fall within conflictMargin (${w.conflictMargin})`,
          scoreDelta: formatMoney(delta, 4),
        });
      }
    }

    const topHasCollective = top ? top.signals.some((s) => s.signalType === 'COLLECTIVE_GRAPH_EVIDENCE') : false;
    const topBaselineScore = top ? nonCollectiveScores.get(top.categoryId) || '0.0000' : '0.0000';
    const wouldExceedAutoAssignOnlyViaCollective = Boolean(
      top && topHasCollective && gteMoney(top.rankingScore, w.autoAssignMinScore) && !gteMoney(topBaselineScore, w.autoAssignMinScore),
    );

    let recommendationStatus = 'NEEDS_REVIEW';
    let selectedCategory = null;
    let calibratedBand = 'NONE';
    let calibratedScore = '0.0000';
    let mappedDecisionStatus = 'UNKNOWN';
    let requiresUserConfirmation = true;

    if (blockedGenericMerchantAutoAssign) {
      recommendationStatus = 'NEEDS_REVIEW';
      selectedCategory = null;
      calibratedBand = 'NONE';
      calibratedScore = '0.0000';
      mappedDecisionStatus = 'UNKNOWN';
      requiresUserConfirmation = true;
    } else if (conflicts.length > 0 && top) {
      recommendationStatus = 'NEEDS_REVIEW';
      selectedCategory = null;
      calibratedBand = 'LOW';
      calibratedScore = '0.4500';
      mappedDecisionStatus = 'NEEDS_REVIEW';
      requiresUserConfirmation = true;
    } else if (top && gteMoney(top.rankingScore, w.autoAssignMinScore) && !wouldExceedAutoAssignOnlyViaCollective) {
      recommendationStatus = 'AUTO_ASSIGN';
      selectedCategory = { id: top.categoryId, slug: top.categorySlug, name: top.categoryName };
      calibratedBand = 'HIGH';
      calibratedScore = formatMoney(Decimal.min(new Decimal('0.9800'), parseMoney(top.rankingScore)), 4);
      mappedDecisionStatus = 'MATCHED';
      requiresUserConfirmation = false;
    } else if (top && (gteMoney(top.rankingScore, w.suggestMinScore) || wouldExceedAutoAssignOnlyViaCollective)) {
      recommendationStatus = 'SUGGEST';
      selectedCategory = { id: top.categoryId, slug: top.categorySlug, name: top.categoryName };
      calibratedBand = 'MEDIUM';
      calibratedScore = formatMoney(Decimal.min(new Decimal('0.7500'), parseMoney(top.rankingScore)), 4);
      mappedDecisionStatus = 'SUGGESTED';
      requiresUserConfirmation = true;
    } else {
      recommendationStatus = 'NEEDS_REVIEW';
      selectedCategory = null;
      calibratedBand = 'NONE';
      calibratedScore = '0.0000';
      mappedDecisionStatus = top ? 'NEEDS_REVIEW' : 'UNKNOWN';
      requiresUserConfirmation = true;
    }

    if (collectiveExplanation) {
      collectiveExplanation.suggestionOnlyCappedFromAutoAssign = wouldExceedAutoAssignOnlyViaCollective;
      if (conflicts.length > 0) {
        for (const c of conflicts) {
          if (!collectiveExplanation.conflictingEvidence.includes(c.reason)) {
            collectiveExplanation.conflictingEvidence.push(c.reason);
          }
        }
      }
      collectiveExplanation.finalDecisionReason =
        recommendationStatus === 'SUGGEST' && selectedCategory
          ? `Suggested "${selectedCategory.name}" using Collective Graph v${collectiveExplanation.activeGraphVersionNumber} (${collectiveExplanation.relationshipUsed}, support=${collectiveExplanation.contributorSupportBand}, mode=SUGGESTION_ONLY)`
          : recommendationStatus === 'NEEDS_REVIEW'
            ? `Manual review required due to ${collectiveExplanation.conflictingEvidence[0] || 'conflicting or insufficient evidence'}`
            : `AUTO_ASSIGN driven by higher-precedence non-collective evidence (${baselineTop ? baselineTop.categorySlug : 'unknown'}); collective graph v${collectiveExplanation.activeGraphVersionNumber} noted as supporting context`;
    }

    const evidence = top ? rankedCandidates.flatMap((c) => c.signals) : [];
    const prediction = {
      selectedCategory,
      alternativeCandidates: rankedCandidates,
      rankingScores,
      calibratedConfidence: {
        band: calibratedBand,
        score: calibratedScore,
        note: 'Deterministic ranking scores sum configured weights; calibratedConfidence reflects rule-band certainty rather than ML probability.',
      },
      evidence,
      conflicts,
      recommendationStatus,
      mappedDecisionStatus,
      requiresUserConfirmation,
      blockedGenericMerchantAutoAssign,
      recognizedMerchantId: merchantEntityId,
      recognizedMerchantName: merchantName,
      weightsUsed: w,
      collectiveIntelligence: collectiveExplanation,
    };

    if (persistEvidence !== false) {
      const now = new Date();
      await DecisionEvidence.create({
        _id: randomUUID(),
        userId,
        canonicalTransactionId: txn.id,
        sourceTransactionId: null,
        stage: 'CATEGORY_CLASSIFICATION',
        decisionMade: selectedCategory
          ? `Dynamic Intelligence ${recommendationStatus}: ${selectedCategory.name}`
          : `Dynamic Intelligence ${recommendationStatus}: Manual review required`,
        status: mappedDecisionStatus,
        evidenceUsed: {
          engine: 'DynamicCategoryIntelligence',
          recommendationStatus,
          blockedGenericMerchantAutoAssign,
          suggestedCategory: selectedCategory,
          alternativeCandidates: rankedCandidates.slice(0, 3).map((c) => ({
            categoryId: c.categoryId,
            categorySlug: c.categorySlug,
            categoryName: c.categoryName,
            rankingScore: c.rankingScore,
          })),
          rankingScores,
          conflicts,
          signalCount: evidence.length,
          signals: evidence.slice(0, 8).map((s) => ({
            signalType: s.signalType,
            categorySlug: s.categorySlug,
            contribution: s.contribution,
            patternId: s.patternId || null,
            detail: s.detail,
          })),
          ...(collectiveExplanation ? { collectiveIntelligence: collectiveExplanation } : {}),
        },
        matchingRuleId: null,
        matchingRuleVersionId: null,
        entityId: merchantEntityId,
        classificationResult: {
          selectedCategoryId: selectedCategory ? selectedCategory.id : null,
          recommendationStatus,
          calibratedConfidence: prediction.calibratedConfidence,
          ...(collectiveExplanation ? { collectiveIntelligence: collectiveExplanation } : {}),
        },
        confidenceScore: calibratedScore,
        requiresUserConfirmation,
        decidedAt: now,
      });
    }

    return prediction;
  }

  async recordCorrectionFeedback({
    userId,
    canonicalTransaction: txn,
    confirmedCategoryId,
    confirmedEventType,
    confirmedEntityId,
    timestamp,
  }) {
    const user = await User.findById(userId).lean();
    if (!user) throw new NotFoundError('User', userId);
    if (!confirmedCategoryId) return null;

    const now = timestamp || new Date();
    const tokens = extractMeaningfulTokens(txn.normalizedDescription).slice(0, 6);
    const effectiveEntityId = confirmedEntityId || txn.entityId || null;
    const patternKey = effectiveEntityId
      ? `ENT:${effectiveEntityId}|${tokens.join('_') || 'GENERIC'}`
      : `KW:${tokens.join('_') || String(txn.id).slice(0, 8)}`;

    const strengthForCount = (count) => (count >= 3 ? '1.0000' : count === 2 ? '0.7500' : '0.4500');

    const priorCorrections = await UserFeedback.find({
      userId,
      canonicalTransactionId: txn.id,
      actionType: { $in: ['CORRECT_SINGLE_TRANSACTION', 'CREATE_REUSABLE_RULE'] },
    })
      .sort({ createdAt: -1 })
      .limit(1)
      .lean();

    const latestPrior = priorCorrections[0];
    const latestPriorCategoryId =
      latestPrior && latestPrior.newState && typeof latestPrior.newState.categoryId === 'string'
        ? latestPrior.newState.categoryId
        : null;

    const existing = await UserCategoryPattern.findOne({
      userId,
      patternKey,
      categoryId: confirmedCategoryId,
    });

    if (latestPriorCategoryId === confirmedCategoryId && existing) {
      existing.lastConfirmedAt = now;
      await existing.save();
      return toApiDoc(existing);
    }

    if (latestPriorCategoryId && latestPriorCategoryId !== confirmedCategoryId) {
      const priorEntityId =
        latestPrior && latestPrior.newState && typeof latestPrior.newState.entityId === 'string'
          ? latestPrior.newState.entityId
          : effectiveEntityId;
      const oldPatternKey = priorEntityId
        ? `ENT:${priorEntityId}|${tokens.join('_') || 'GENERIC'}`
        : `KW:${tokens.join('_') || String(txn.id).slice(0, 8)}`;
      const oldPat = await UserCategoryPattern.findOne({
        userId,
        patternKey: oldPatternKey,
        categoryId: latestPriorCategoryId,
      });
      if (oldPat) {
        oldPat.confirmationCount -= 1;
        if (oldPat.confirmationCount <= 0) {
          await UserCategoryPattern.deleteOne({ _id: oldPat._id });
        } else {
          oldPat.strength = strengthForCount(oldPat.confirmationCount);
          await oldPat.save();
        }
      }
    }

    if (existing) {
      existing.confirmationCount += 1;
      existing.strength = strengthForCount(existing.confirmationCount);
      existing.lastConfirmedAt = now;
      await existing.save();
      return toApiDoc(existing);
    }

    const created = await UserCategoryPattern.create({
      _id: randomUUID(),
      userId,
      entityId: effectiveEntityId,
      patternKey,
      keywords: tokens,
      categoryId: confirmedCategoryId,
      eventType: confirmedEventType,
      confirmationCount: 1,
      strength: '0.4500',
      lastConfirmedAt: now,
      createdAt: now,
    });
    return toApiDoc(created);
  }

  async getKnowledgeCatalogueSummary() {
    const [categoriesCount, products, merchantLinksCount, productCategoryLinksCount] = await Promise.all([
      TransactionCategory.countDocuments({ scopeKey: 'GLOBAL', isActive: true }),
      KnowledgeProduct.find({ isActive: true }).lean(),
      MerchantProductLink.countDocuments({ isActive: true }),
      ProductCategoryLink.countDocuments({ isActive: true }),
    ]);

    return {
      categoriesCount,
      products: toApiDocs(products),
      merchantLinksCount,
      productCategoryLinksCount,
    };
  }
}

module.exports = {
  DynamicCategoryIntelligenceService,
  DEFAULT_SCORING_WEIGHTS,
  extractMeaningfulTokens,
};
