const request = require('supertest');
const app = require('../src/app');
const { createVerifiedTestUser } = require('./helpers/verifiedUser');

describe('PDF Download API Endpoints', () => {
  let createdInvoiceId;
  let createdCustomerId;
  let accessToken;

  beforeAll(async () => {
    const fixture = await createVerifiedTestUser({
      name: 'PDF Test User',
      email: 'pdf.security@example.test',
      phone: '+15550192026',
    });
    accessToken = fixture.accessToken;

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
});
