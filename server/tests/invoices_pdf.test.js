const PDFDocument = require('pdfkit');
const SettingsModel = require('../src/models/settings.model');
const request = require('supertest');
const app = require('../src/app');
const { createVerifiedTestUser } = require('./helpers/verifiedUser');

describe('PDF Download API Endpoints', () => {
  let createdInvoiceId;
  let createdCustomerId;
  let accessToken;
  let testUserId;

  beforeAll(async () => {
    const fixture = await createVerifiedTestUser({
      name: 'PDF Test User',
      email: 'pdf.security@example.test',
      phone: '+15550192026',
    });
    accessToken = fixture.accessToken;
    testUserId = fixture.user.id;

    // Create customer
    const custRes = await request(app)
      .post('/api/v1/customers/create')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        name: 'Venkatesh Rao',
        phone: '9876543210',
        email: 'venkatesh@example.com',
        openingBalance: 1200,
        gstin: '36AAACV1234F1Z0',
      });
    expect(custRes.status).toBe(201);
    expect(custRes.body.data.id).toBeDefined();

    if (custRes.body && custRes.body.data) {
      createdCustomerId = custRes.body.data.id;
    }

    // Add ledger entry
    if (createdCustomerId) {
      await request(app)
        .post(`/api/v1/customers/${createdCustomerId}/ledger`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          entryType: 'GAVE',
          amount: 5000,
          paymentMode: 'CASH',
          description: 'Cotton Fabric Sale',
        });
    }

    // Create invoice
    const invRes = await request(app)
      .post('/api/v1/invoices')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        customerId: createdCustomerId,
        customerName: 'Venkatesh Rao',
        customerGstin: '36AAACV1234F1Z0',
        items: [
          {
            description: 'Silk Yarn (Spool)',
            hsnCode: '5004',
            quantity: 5,
            unitPrice: 1200,
            discount: 0,
            gstRate: 18,
          },
        ],
      });
    expect(invRes.status).toBe(201);
    expect(invRes.body.data.id).toBeDefined();

    if (invRes.body && invRes.body.data) {
      createdInvoiceId = invRes.body.data.id;
    }
  });

  test('GET /api/v1/invoices/:id/pdf streams a valid uncorrupted PDF document', async () => {
    const res = await request(app)
      .get(`/api/v1/invoices/${createdInvoiceId}/pdf`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toContain('attachment; filename=');
    // Check for standard PDF magic header '%PDF'
    const isPdfHeader = res.body.slice(0, 4).toString() === '%PDF' || res.text.startsWith('%PDF');
    expect(isPdfHeader).toBe(true);
  });

  test('GET /api/v1/customers/:id/statement-pdf streams a valid uncorrupted statement PDF', async () => {
    const res = await request(app)
      .get(`/api/v1/customers/${createdCustomerId}/statement-pdf`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toContain('attachment; filename=');
    const isPdfHeader = res.body.slice(0, 4).toString() === '%PDF' || res.text.startsWith('%PDF');
    expect(isPdfHeader).toBe(true);
  });

  test('Unauthenticated customer statement download returns 401', async () => {
    await request(app)
      .get(`/api/v1/customers/${createdCustomerId}/statement-pdf`)
      .expect(401);
  });

  test('GET /api/v1/invoices/non_existent_id/pdf returns 404', async () => {
    const res = await request(app)
      .get('/api/v1/invoices/non_existent_id_99999/pdf')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(404);

    expect(res.body.success).toBe(false);
  });

  test('Invoice PDF does not include invented business details', async () => {
    const settings = await SettingsModel.getByUserId(testUserId);

    expect(settings.business.gstin).toBe('');
    expect(settings.business.businessName).toBe('');

    const spy = jest.spyOn(PDFDocument.prototype, 'text');

    try {
      await request(app)
        .get(`/api/v1/invoices/${createdInvoiceId}/pdf`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      const renderedText = spy.mock.calls
        .map(args => String(args[0])).join(' ');

      expect(renderedText).toContain('DETAILS INCOMPLETE');
      expect(renderedText).not.toContain('36AAACK1234F1Z5');
      expect(renderedText).not.toContain('Krishna Textiles');
    } finally {
      spy.mockRestore();
    }
  });

  test('Invoice PDF uses configured business identity', async () => {
    await SettingsModel.updateSection(testUserId, 'business', {
      businessName: 'Financial QA Enterprise',
      gstin: '07ABCDE1234F1Z5',
      addressLine: 'Test Business Address',
      state: 'Delhi',
      country: 'India',
    });

    const spy = jest.spyOn(PDFDocument.prototype, 'text');

    try {
      await request(app)
        .get(`/api/v1/invoices/${createdInvoiceId}/pdf`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      const renderedText = spy.mock.calls
        .map(args => String(args[0])).join(' ');

      expect(renderedText).toContain('Financial QA Enterprise');
      expect(renderedText).toContain('07ABCDE1234F1Z5');
      expect(renderedText).toContain('Test Business Address');
      expect(renderedText).not.toContain('DETAILS INCOMPLETE');
    } finally {
      spy.mockRestore();
    }
  });

  test('Unauthenticated settings access is rejected', async () => {
    await request(app)
      .get('/api/v1/settings')
      .expect(401);

    await request(app)
      .put('/api/v1/settings/business')
      .send({ businessName: 'Unauthorized Update' })
      .expect(401);
  });

});
