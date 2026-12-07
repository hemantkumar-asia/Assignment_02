const path = require('node:path');
process.env.MONGO_URI = 'mongodb://localhost:27017/smartspend_mern_test';
process.env.NODE_ENV = 'test';
process.env.AUTH_SECRET = 'mern-test-secret-0123456789';
process.env.COLLECTIVE_PSEUDONYM_SECRET = 'mern-collective-secret-0123456789';

const request = require('supertest');
const XLSX = require('xlsx');
const { connectDB, disconnectDB, mongoose } = require('../config/db');
const { seedSystemData } = require('../scripts/seed');
const { createApp } = require('../app');

let app;
let authToken;
let userId;
let bankAccountId;
let ccAccountId;

describe('SmartSpend MERN MVC API Integration Suite', () => {
  beforeAll(async () => {
    await connectDB(process.env.MONGO_URI);
    await mongoose.connection.dropDatabase();
    await seedSystemData();
    app = createApp();
  });

  afterAll(async () => {
    await disconnectDB();
  });

  it('serves /health with MongoDB MERN metadata', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.database).toBe('mongodb');
    expect(res.body.data.architecture).toBe('mern-mvc');
  });

  it('registers, logs in, and enforces JWT + x-user-id anti-spoofing', async () => {
    const unauth = await request(app).get('/api/accounts');
    expect(unauth.status).toBe(401);

    const reg = await request(app)
      .post('/api/auth/register')
      .send({
        email: 'mern.tester@example.com',
        displayName: 'MERN Tester',
        password: 'StrongPassword#2026',
      });
    expect(reg.status).toBe(201);
    expect(reg.body.data.token).toBeTruthy();
    userId = reg.body.data.user.id;
    authToken = reg.body.data.token;

    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({
        email: 'mern.tester@example.com',
        password: 'StrongPassword#2026',
      });
    expect(loginRes.status).toBe(200);
    authToken = loginRes.body.data.token;

    const me = await request(app)
      .get('/api/users/me')
      .set('Authorization', `Bearer ${authToken}`);
    expect(me.status).toBe(200);
    expect(me.body.data.email).toBe('mern.tester@example.com');

    const spoof = await request(app)
      .get('/api/accounts')
      .set('Authorization', `Bearer ${authToken}`)
      .set('x-user-id', '00000000-0000-0000-0000-000000000999');
    expect(spoof.status).toBe(403);
  });

  it('completes onboarding and creates primary account + financial preferences in MongoDB', async () => {
    const pre = await request(app)
      .get('/api/onboarding')
      .set('Authorization', `Bearer ${authToken}`);
    expect(pre.status).toBe(200);
    expect(pre.body.data.completed).toBe(false);

    const done = await request(app)
      .post('/api/onboarding')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        defaultCurrency: 'INR',
        defaultSegment: 'SALARIED',
        sameAccountDateWindowDays: 2,
        crossSourceDateWindowDays: 3,
        financialContext: {
          salaryFrequency: 'MONTHLY',
          hasRegularIncome: true,
          tracksReimbursements: true,
        },
        primaryAccount: {
          name: 'HDFC Savings Main',
          accountType: 'BANK_SAVINGS',
          providerCode: 'HDFC',
          externalAccountRef: 'HDFC-MERN-001',
          maskedNumber: 'XXXX1234',
        },
      });
    expect(done.status).toBe(201);
    expect(done.body.data.completed).toBe(true);
    expect(done.body.data.createdAccount.name).toBe('HDFC Savings Main');
    bankAccountId = done.body.data.createdAccount.id;

    const ccAcc = await request(app)
      .post('/api/accounts')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        name: 'ICICI Amazon Pay Card',
        accountType: 'CREDIT_CARD',
        providerCode: 'ICICI',
        externalAccountRef: 'ICICI-CC-002',
        currency: 'INR',
      });
    expect(ccAcc.status).toBe(201);
    ccAccountId = ccAcc.body.data.id;
  });

  it('previews and uploads CSV statements idempotently via Multer + MongoDB', async () => {
    const csvContent = [
      'Date,Description,Debit,Credit,Reference',
      '2026-11-01,UPI/SWIGGY/ORDER-101/FOOD,450.00,,UTR100001',
      '2026-11-02,UPI/UBER/RIDE-202/CAB,220.00,,UTR100002',
      '2026-11-03,NEFT/ACME CORP/MONTHLY SALARY,,50000.00,NEFT900001',
    ].join('\n');

    const previewRes = await request(app)
      .post('/api/statements/preview')
      .set('Authorization', `Bearer ${authToken}`)
      .field('accountId', bankAccountId)
      .field('sourceType', 'BANK_CSV')
      .attach('file', Buffer.from(csvContent, 'utf8'), {
        filename: 'nov-statement.csv',
        contentType: 'text/csv',
      });
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.data.validCount).toBe(3);
    expect(previewRes.body.data.isDuplicateDocument).toBe(false);

    const upload1 = await request(app)
      .post('/api/statements/upload')
      .set('Authorization', `Bearer ${authToken}`)
      .field('accountId', bankAccountId)
      .field('sourceType', 'BANK_CSV')
      .attach('file', Buffer.from(csvContent, 'utf8'), {
        filename: 'nov-statement.csv',
        contentType: 'text/csv',
      });
    expect(upload1.status).toBe(201);
    expect(upload1.body.data.parsedCount).toBe(3);
    expect(upload1.body.data.job.status).toBe('COMPLETED');

    const upload2 = await request(app)
      .post('/api/statements/upload')
      .set('Authorization', `Bearer ${authToken}`)
      .field('accountId', bankAccountId)
      .field('sourceType', 'BANK_CSV')
      .attach('file', Buffer.from(csvContent, 'utf8'), {
        filename: 'nov-statement.csv',
        contentType: 'text/csv',
      });
    expect(upload2.status).toBe(201);
    expect(upload2.body.data.isDuplicateDocument).toBe(true);

    const docs = await request(app)
      .get('/api/documents')
      .set('Authorization', `Bearer ${authToken}`);
    expect(docs.status).toBe(200);
    expect(docs.body.data.length).toBe(1);
    expect(docs.body.data[0].hasStoredFile).toBe(true);
  });

  it('handles parent-child category filtering, bulk correction to INCOME, and net-spend reconciliation', async () => {
    const catRes = await request(app)
      .get('/api/categories')
      .set('Authorization', `Bearer ${authToken}`);
    expect(catRes.status).toBe(200);

    const foodParent = catRes.body.data.find((c) => c.slug === 'food');
    const incomeParent = catRes.body.data.find((c) => c.slug === 'income');
    expect(foodParent).toBeTruthy();
    expect(incomeParent).toBeTruthy();

    // Filter by Food & Dining parent should match Swiggy (categorized under food-delivery child!)
    const foodTxns = await request(app)
      .get(`/api/transactions?categoryId=${foodParent.id}`)
      .set('Authorization', `Bearer ${authToken}`);
    expect(foodTxns.status).toBe(200);
    expect(foodTxns.body.data.some((t) => t.originalDescription.includes('SWIGGY'))).toBe(true);

    // Add a refund and check net spend decreases accordingly
    const buy = await request(app)
      .post('/api/transactions')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        accountId: bankAccountId,
        sourceType: 'MANUAL_ENTRY',
        description: 'AMAZON ELECTRONICS PURCHASE',
        date: '2026-11-05',
        amount: '1000.00',
        direction: 'DEBIT',
        currency: 'INR',
      });
    expect(buy.status).toBe(201);
    const buyId = buy.body.data.canonicalTransaction.id;

    const refund = await request(app)
      .post('/api/transactions')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        accountId: bankAccountId,
        sourceType: 'MANUAL_ENTRY',
        description: 'AMAZON REFUND REVERSAL',
        date: '2026-11-07',
        amount: '300.00',
        direction: 'CREDIT',
        currency: 'INR',
      });
    expect(refund.status).toBe(201);

    await request(app)
      .post('/api/reconciliation/run')
      .set('Authorization', `Bearer ${authToken}`)
      .send({});

    const rels = await request(app)
      .get('/api/relationships')
      .set('Authorization', `Bearer ${authToken}`);
    expect(rels.status).toBe(200);
    const refundRel = rels.body.data.find((r) => r.targetCanonicalId === buyId);
    expect(refundRel).toBeTruthy();
    if (refundRel.status === 'SUGGESTED') {
      await request(app)
        .post(`/api/relationships/${refundRel.id}/confirm`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ notes: 'Confirmed partial refund' });
    }

    const netSpendBeforeBulk = await request(app)
      .get('/api/summary/net-spend')
      .set('Authorization', `Bearer ${authToken}`);
    expect(netSpendBeforeBulk.status).toBe(200);
    // 450 (Swiggy) + 220 (Uber) + (1000 - 300) = 1370.00
    expect(netSpendBeforeBulk.body.data.INR).toBe('1370.00');

    // Bulk convert UBER ride into INCOME + salary/income category with overrideConfirmed=true -> excludes from net spend!
    const allTxns = await request(app)
      .get('/api/transactions')
      .set('Authorization', `Bearer ${authToken}`);
    const uberTxn = allTxns.body.data.find((t) => t.originalDescription.includes('UBER'));
    expect(uberTxn).toBeTruthy();

    const bulkRes = await request(app)
      .post('/api/transactions/bulk-correct')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        transactionIds: [uberTxn.id],
        eventType: 'INCOME',
        categoryId: incomeParent.id,
        overrideConfirmed: true,
        notes: 'Test income reclassification',
      });
    expect(bulkRes.status).toBe(200);
    expect(bulkRes.body.data.updatedCount).toBe(1);
    expect(bulkRes.body.data.updatedTransactions[0].isExcludedFromSpend).toBe(true);

    const netSpendAfterBulk = await request(app)
      .get('/api/summary/net-spend')
      .set('Authorization', `Bearer ${authToken}`);
    expect(netSpendAfterBulk.body.data.INR).toBe('1150.00');
  });

  it('supports rule lifecycle, versioning, dynamic intelligence prediction, and CSV/XLSX exports', async () => {
    const pred = await request(app)
      .post('/api/categories/intelligence/predict')
      .set('Authorization', `Bearer ${authToken}`)
      .send({ description: 'UPI ZOMATO DINNER ORDER' });
    expect(pred.status).toBe(200);
    expect(pred.body.data.selectedCategory.slug).toBe('food-delivery');

    const catRes = await request(app)
      .get('/api/categories')
      .set('Authorization', `Bearer ${authToken}`);
    const shoppingParent = catRes.body.data.find((c) => c.slug === 'shopping');

    const ruleCreate = await request(app)
      .post('/api/rules')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        name: 'Coffee Roasters Rule',
        scope: 'USER_SPECIFIC',
        priority: 20,
        conditions: { descriptionIncludes: ['BLUE TOKAI'] },
        targetCategoryId: shoppingParent.id,
        targetEventType: 'EXPENSE',
      });
    expect(ruleCreate.status).toBe(201);
    const ruleId = ruleCreate.body.data.id;

    const rulePatch = await request(app)
      .patch(`/api/rules/${ruleId}`)
      .set('Authorization', `Bearer ${authToken}`)
      .send({ priority: 10, changeNote: 'Boost priority' });
    expect(rulePatch.status).toBe(200);
    expect(rulePatch.body.data.currentVersion).toBe(2);

    const versions = await request(app)
      .get(`/api/rules/${ruleId}/versions`)
      .set('Authorization', `Bearer ${authToken}`);
    expect(versions.status).toBe(200);
    expect(versions.body.data.length).toBe(2);

    const csvExport = await request(app)
      .get('/api/transactions/export?format=csv')
      .set('Authorization', `Bearer ${authToken}`);
    expect(csvExport.status).toBe(200);
    expect(csvExport.text).toContain('SWIGGY');

    const xlsxExport = await request(app)
      .get('/api/transactions/export?format=xlsx')
      .set('Authorization', `Bearer ${authToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(xlsxExport.status).toBe(200);
    const wb = XLSX.read(xlsxExport.body, { type: 'buffer' });
    expect(wb.SheetNames).toContain('Transactions');
  });

  it('detects potential duplicates and resolves reject/confirm cleanly via MongoDB', async () => {
    const first = await request(app)
      .post('/api/transactions')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        accountId: bankAccountId,
        sourceType: 'MANUAL_ENTRY',
        description: 'STARBUCKS COFFEE MUMBAI',
        date: '2026-11-10',
        amount: '350.00',
        direction: 'DEBIT',
        currency: 'INR',
      });
    expect(first.status).toBe(201);

    const dup = await request(app)
      .post('/api/transactions')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        accountId: bankAccountId,
        sourceType: 'MANUAL_ENTRY',
        description: 'STARBUCKS COFFEE MUMBAI OUTLET',
        date: '2026-11-12',
        amount: '350.00',
        direction: 'DEBIT',
        currency: 'INR',
      });
    expect(dup.status).toBe(201);
    expect(dup.body.data.identification.decision).toBe('POTENTIAL_DUPLICATE');

    const pending = await request(app)
      .get('/api/duplicates')
      .set('Authorization', `Bearer ${authToken}`);
    expect(pending.status).toBe(200);
    expect(pending.body.data.length).toBe(1);
    const linkId = pending.body.data[0].link.id;

    const rejected = await request(app)
      .post(`/api/duplicates/${linkId}/reject`)
      .set('Authorization', `Bearer ${authToken}`)
      .send({ notes: 'Two separate coffee visits' });
    expect(rejected.status).toBe(200);
    expect(rejected.body.data.link.linkStatus).toBe('REJECTED');
    expect(rejected.body.data.canonicalTransaction.id).not.toBe(first.body.data.canonicalTransaction.id);

    const consent = await request(app)
      .put('/api/categories/collective/consent')
      .set('Authorization', `Bearer ${authToken}`)
      .send({ optedIn: true, reason: 'Opt-in test' });
    expect(consent.status).toBe(200);
    expect(consent.body.data.consent.optedIn).toBe(true);
  });

  it('matches DEBIT reversals, rejects without stale active links, blocks false-positive transfers, and allocates CC FIFO settlements', async () => {
    // 1. DEBIT reversal sharing numeric IMPS ref with earlier DEBIT
    const origImps = await request(app)
      .post('/api/transactions')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        accountId: bankAccountId,
        sourceType: 'MANUAL_ENTRY',
        description: 'IMPS-818616336097-SUMIT DAS 0000818616336097',
        date: '2026-11-15',
        amount: '2000.00',
        direction: 'DEBIT',
        currency: 'INR',
      });
    expect(origImps.status).toBe(201);

    const revImps = await request(app)
      .post('/api/transactions')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        accountId: bankAccountId,
        sourceType: 'MANUAL_ENTRY',
        description: 'REV-IMPS-818616336097-SUMIT DAS 0000818616336097',
        date: '2026-11-15',
        amount: '2000.00',
        direction: 'DEBIT',
        currency: 'INR',
      });
    expect(revImps.status).toBe(201);

    const runRes = await request(app)
      .post('/api/reconciliation/run')
      .set('Authorization', `Bearer ${authToken}`)
      .send({});
    expect(runRes.status).toBe(200);

    const activeRels1 = await request(app)
      .get('/api/relationships')
      .set('Authorization', `Bearer ${authToken}`);
    const revRel = activeRels1.body.data.find(
      (r) =>
        r.relationshipType === 'REVERSAL' &&
        (r.sourceCanonicalId === revImps.body.data.canonicalTransaction.id ||
          r.targetCanonicalId === revImps.body.data.canonicalTransaction.id),
    );
    expect(revRel).toBeTruthy();

    // Confirm reversal -> marks target REVERSED; then reject -> restores POSTED and hides from active relationships
    const confRev = await request(app)
      .post(`/api/relationships/${revRel.id}/confirm`)
      .set('Authorization', `Bearer ${authToken}`)
      .send({});
    expect(confRev.status).toBe(200);
    expect(confRev.body.data.status).toBe('VERIFIED');

    const rejRev = await request(app)
      .post(`/api/relationships/${revRel.id}/reject`)
      .set('Authorization', `Bearer ${authToken}`)
      .send({ notes: 'Test revert lifecycle' });
    expect(rejRev.status).toBe(200);
    expect(rejRev.body.data.status).toBe('UNKNOWN');

    const activeRelsAfterReject = await request(app)
      .get('/api/relationships')
      .set('Authorization', `Bearer ${authToken}`);
    expect(activeRelsAfterReject.body.data.some((r) => r.id === revRel.id)).toBe(false);

    // 2. Unrelated same-amount transactions within 2 days across accounts must NOT auto-link as transfer
    const spend750 = await request(app)
      .post('/api/transactions')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        accountId: bankAccountId,
        sourceType: 'MANUAL_ENTRY',
        description: 'LOCAL PHARMACY STORE PAYMENT',
        date: '2026-11-18',
        amount: '750.00',
        direction: 'DEBIT',
        currency: 'INR',
      });
    expect(spend750.status).toBe(201);

    const credit750 = await request(app)
      .post('/api/transactions')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        accountId: ccAccountId,
        sourceType: 'MANUAL_ENTRY',
        description: 'CASHBACK REWARD CREDIT',
        date: '2026-11-19',
        amount: '750.00',
        direction: 'CREDIT',
        currency: 'INR',
      });
    expect(credit750.status).toBe(201);

    const relsNoFalseTransfer = await request(app)
      .get('/api/relationships')
      .set('Authorization', `Bearer ${authToken}`);
    expect(
      relsNoFalseTransfer.body.data.some(
        (r) =>
          (r.sourceCanonicalId === spend750.body.data.canonicalTransaction.id ||
            r.targetCanonicalId === credit750.body.data.canonicalTransaction.id) &&
          r.relationshipType === 'INTERNAL_TRANSFER',
      ),
    ).toBe(false);

    // 3. CC settlement FIFO partial allocation
    const ccExp1 = await request(app)
      .post('/api/transactions')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        accountId: ccAccountId,
        sourceType: 'CREDIT_CARD_STATEMENT',
        description: 'APPLE STORE INDIA CARD',
        date: '2026-11-20',
        amount: '5000.00',
        direction: 'DEBIT',
        currency: 'INR',
      });
    expect(ccExp1.status).toBe(201);

    const ccSettle = await request(app)
      .post('/api/transactions')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        accountId: bankAccountId,
        sourceType: 'BANK_CSV',
        description: 'CREDIT CARD BILL PAYMENT AUTOPAY',
        date: '2026-11-22',
        amount: '3000.00',
        direction: 'DEBIT',
        currency: 'INR',
      });
    expect(ccSettle.status).toBe(201);

    const ccSettleRels = await request(app)
      .get(`/api/transactions/${ccExp1.body.data.canonicalTransaction.id}/relationships`)
      .set('Authorization', `Bearer ${authToken}`);
    expect(ccSettleRels.status).toBe(200);
    expect(
      ccSettleRels.body.data.some(
        (r) =>
          r.sourceCanonicalId === ccSettle.body.data.canonicalTransaction.id &&
          r.relationshipType === 'PARTIAL_SETTLEMENT',
      ),
    ).toBe(true);
  });

  it('supports Transactions page pagination, sortBy, direction, paymentMethod, PENDING_REVIEW, date boundaries, and summary meta', async () => {
    const page1 = await request(app)
      .get('/api/transactions?page=1&limit=2&sortBy=AMOUNT_DESC')
      .set('Authorization', `Bearer ${authToken}`);
    expect(page1.status).toBe(200);
    expect(page1.body.data.length).toBe(2);
    expect(page1.body.meta.page).toBe(1);
    expect(page1.body.meta.total).toBeGreaterThan(4);
    expect(page1.body.meta.totalPages).toBeGreaterThan(2);
    expect(Number(page1.body.meta.creditTotal)).toBeGreaterThan(0);
    expect(Number(page1.body.meta.debitTotal)).toBeGreaterThan(0);
    expect(typeof page1.body.meta.needsReviewCount).toBe('number');
    expect(Number(page1.body.data[0].amount)).toBeGreaterThanOrEqual(Number(page1.body.data[1].amount));

    const page2 = await request(app)
      .get('/api/transactions?page=2&limit=2&sortBy=AMOUNT_DESC')
      .set('Authorization', `Bearer ${authToken}`);
    expect(page2.status).toBe(200);
    expect(page2.body.meta.page).toBe(2);
    expect(page2.body.data[0].id).not.toBe(page1.body.data[0].id);

    const creditsOnly = await request(app)
      .get('/api/transactions?direction=CREDIT&limit=50')
      .set('Authorization', `Bearer ${authToken}`);
    expect(creditsOnly.status).toBe(200);
    expect(creditsOnly.body.data.length).toBeGreaterThan(0);
    expect(creditsOnly.body.data.every((t) => t.direction === 'CREDIT')).toBe(true);

    const pendingReview = await request(app)
      .get('/api/transactions?status=PENDING_REVIEW&limit=50')
      .set('Authorization', `Bearer ${authToken}`);
    expect(pendingReview.status).toBe(200);
    expect(
      pendingReview.body.data.every((t) =>
        ['NEEDS_REVIEW', 'SUGGESTED', 'UNKNOWN'].includes(t.status),
      ),
    ).toBe(true);

    const sameDay = await request(app)
      .get('/api/transactions?fromDate=2026-11-15&toDate=2026-11-15')
      .set('Authorization', `Bearer ${authToken}`);
    expect(sameDay.status).toBe(200);
    expect(sameDay.body.data.length).toBeGreaterThan(0);

    const bulkCheck = await request(app)
      .post('/api/transactions/bulk-correct')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        transactionIds: [page1.body.data[0].id],
        eventType: 'EXPENSE',
        overrideConfirmed: true,
      });
    expect(bulkCheck.status).toBe(200);
    expect(bulkCheck.body.data.requestedCount).toBe(1);
    expect(Array.isArray(bulkCheck.body.data.updatedIds)).toBe(true);
    expect(Array.isArray(bulkCheck.body.data.skipped)).toBe(true);
  });

  it('verifies accounts linking, preferences, entities/aliases, rules reclassify/conflicts, intelligence & feedback APIs', async () => {
    const linkAcc = await request(app)
      .post('/api/accounts/relationships')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        sourceAccountId: bankAccountId,
        targetAccountId: ccAccountId,
        relationshipType: 'CREDIT_CARD_AUTOPAY_BANK',
      });
    expect(linkAcc.status).toBe(201);

    const prefPut = await request(app)
      .put('/api/preferences/enginePreferences')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        value: {
          defaultCurrency: 'INR',
          sameAccountDateWindowDays: 2,
          crossSourceDateWindowDays: 4,
        },
      });
    expect(prefPut.status).toBe(200);

    const entCreate = await request(app)
      .post('/api/entities')
      .set('Authorization', `Bearer ${authToken}`)
      .send({ entityType: 'MERCHANT', canonicalName: 'Blue Bottle Roasters' });
    expect(entCreate.status).toBe(201);

    const aliasAdd = await request(app)
      .post(`/api/entities/${entCreate.body.data.id}/aliases`)
      .set('Authorization', `Bearer ${authToken}`)
      .send({ aliasRaw: 'BLUE BOTTLE COFFEE', matchType: 'NORMALIZED' });
    expect(aliasAdd.status).toBe(201);

    const entList = await request(app)
      .get('/api/entities?q=BOTTLE')
      .set('Authorization', `Bearer ${authToken}`);
    expect(entList.status).toBe(200);
    expect(entList.body.data.some((e) => e.id === entCreate.body.data.id)).toBe(true);

    const rulesRes = await request(app)
      .get('/api/rules')
      .set('Authorization', `Bearer ${authToken}`);
    const userRule = rulesRes.body.data.find((r) => r.userId !== null);
    expect(userRule).toBeTruthy();

    const reclassify = await request(app)
      .post(`/api/rules/${userRule.id}/reclassify`)
      .set('Authorization', `Bearer ${authToken}`)
      .send({ includeConfirmed: false });
    expect(reclassify.status).toBe(200);
    expect(typeof reclassify.body.data.evaluated).toBe('number');
    expect(typeof reclassify.body.data.updated).toBe('number');
    expect(typeof reclassify.body.data.skippedConfirmed).toBe('number');

    const conflicts = await request(app)
      .get('/api/rules/conflicts')
      .set('Authorization', `Bearer ${authToken}`);
    expect(conflicts.status).toBe(200);

    const catalogue = await request(app)
      .get('/api/categories/intelligence/catalogue')
      .set('Authorization', `Bearer ${authToken}`);
    expect(catalogue.status).toBe(200);
    expect(catalogue.body.data.categoriesCount).toBeGreaterThan(0);

    const collectiveVers = await request(app)
      .get('/api/categories/collective/versions')
      .set('Authorization', `Bearer ${authToken}`);
    expect(collectiveVers.status).toBe(200);

    const fbRes = await request(app)
      .get('/api/feedback')
      .set('Authorization', `Bearer ${authToken}`);
    expect(fbRes.status).toBe(200);
    expect(Array.isArray(fbRes.body.data)).toBe(true);
  });
});
