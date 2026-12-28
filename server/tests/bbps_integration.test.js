const request = require('supertest');
const { randomUUID } = require('crypto');
const TokenService = require('../src/services/token.service');
const app = require('../src/app');

describe('BBPS Simulator Integration', () => {
  const base = '/api/v1/bbps';
  let userId;
  let otherUserId;
  let previousProvider;

  beforeEach(() => {
    previousProvider = process.env.BBPS_PROVIDER;
    process.env.BBPS_PROVIDER = 'simulator';

    userId = randomUUID();
    otherUserId = randomUUID();

    jest.spyOn(TokenService, 'verifyAccessToken')
      .mockImplementation(async token => {
        if (![userId, otherUserId].includes(token)) {
          throw new Error('Invalid token');
        }

        return {
          sub: token,
          role: 'user',
          email: 'bbps@example.test',
        };
      });
  });

  afterEach(() => {
    if (previousProvider === undefined) {
      delete process.env.BBPS_PROVIDER;
    } else {
      process.env.BBPS_PROVIDER = previousProvider;
    }

    jest.restoreAllMocks();
  });

  function get(path, owner = userId) {
    return request(app)
      .get(`${base}${path}`)
      .set('Authorization', `Bearer ${owner}`);
  }

  function post(path, body, owner = userId) {
    return request(app)
      .post(`${base}${path}`)
      .set('Authorization', `Bearer ${owner}`)
      .set('Idempotency-Key', randomUUID())
      .send(body);
  }

  async function mobileQuote(last = '1') {
    const res = await post('/quotes', {
      type: 'MOBILE_RECHARGE',
      operator: 'JIO',
      mobileNumber: `900000000${last}`,
      planId: 'JIO-DEMO-199',
      amountPaise: 1,
    });

    expect(res.status).toBe(200);
    return res.body.data;
  }

  test('Authentication is mandatory', async () => {
    const res = await request(app).get(`${base}/operators`);
    expect(res.status).toBe(401);
  });

  test('Invalid token is rejected', async () => {
    const res = await get('/operators', 'invalid-token');
    expect(res.status).toBe(401);
  });

  test('Simulator disabled without explicit configuration', async () => {
    delete process.env.BBPS_PROVIDER;

    const res = await get('/operators');
    expect(res.status).toBe(503);
  });

  test('Operators are available in simulator mode', async () => {
    const res = await get('/operators');

    expect(res.status).toBe(200);
    expect(res.body.simulated).toBe(true);
    expect(res.body.data.map(x => x.id))
      .toEqual(['JIO', 'AIRTEL', 'VI', 'BSNL']);
  });

  test('Operator plans are retrievable', async () => {
    const res = await get('/plans/JIO');

    expect(res.status).toBe(200);
    expect(res.body.data[0].amountPaise).toBe(19900);
    expect(res.body.data[0].simulated).toBe(true);
  });

  test('Invalid operator is rejected', async () => {
    const res = await get('/plans/INVALID');
    expect(res.status).toBe(400);
  });

  test('Backend determines amount regardless of client amount', async () => {
    const quote = await mobileQuote();
    expect(quote.amountPaise).toBe(19900);
  });

  test('Invalid mobile number is rejected', async () => {
    const res = await post('/quotes', {
      type: 'MOBILE_RECHARGE',
      operator: 'JIO',
      mobileNumber: '12345',
      planId: 'JIO-DEMO-199',
    });

    expect(res.status).toBe(400);
  });

  test('Invalid plan is rejected', async () => {
    const res = await post('/quotes', {
      type: 'MOBILE_RECHARGE',
      operator: 'JIO',
      mobileNumber: '9000000001',
      planId: 'INVALID',
    });

    expect(res.status).toBe(400);
  });

  test.each([
    ['1', 'SUCCESS'],
    ['2', 'PENDING'],
    ['3', 'FAILED'],
  ])('Recharge scenario %s returns %s', async (last, status) => {
    const quote = await mobileQuote(last);
    const res = await post('/transactions', {
      quoteId: quote.id,
    });

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe(status);
    expect(res.body.data.simulated).toBe(true);
  });

  test('Repeated quote payment returns same transaction', async () => {
    const quote = await mobileQuote();

    const first = await post('/transactions', {
      quoteId: quote.id,
    });

    const second = await post('/transactions', {
      quoteId: quote.id,
    });

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(first.body.data.id).toBe(second.body.data.id);

    const history = await get('/transactions');
    expect(history.body.data).toHaveLength(1);
  });

  test('Foreign user cannot use another user quote', async () => {
    const quote = await mobileQuote();

    const res = await post('/transactions', {
      quoteId: quote.id,
    }, otherUserId);

    expect(res.status).toBe(404);
  });

  test('Transaction details and history are isolated', async () => {
    const quote = await mobileQuote();

    const res = await post('/transactions', {
      quoteId: quote.id,
    });

    expect(res.status).toBe(200);

    const id = res.body.data.id;

    const own = await get(`/transactions/${id}`);
    expect(own.status).toBe(200);

    const foreign = await get(`/transactions/${id}`, otherUserId);
    expect(foreign.status).toBe(404);

    const history = await get('/transactions', otherUserId);
    expect(history.body.data).toHaveLength(0);
  });

  test('Gas providers can be retrieved', async () => {
    const res = await get('/gas-providers');

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(2);
  });

  test.each([
    ['DEMO001', 'SUCCESS'],
    ['DEMO002', 'PENDING'],
    ['DEMO003', 'FAILED'],
  ])('Gas bill %s returns %s', async (consumerNumber, status) => {
    const quote = await post('/quotes', {
      type: 'GAS_BILL',
      providerId: 'DEMO_LPG',
      consumerNumber,
      amountPaise: 1,
    });

    expect(quote.status).toBe(200);
    expect(quote.body.data.amountPaise).toBe(85000);

    const res = await post('/transactions', {
      quoteId: quote.body.data.id,
    });

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe(status);
    expect(res.body.data.simulated).toBe(true);
  });

  test('Invalid gas consumer is rejected', async () => {
    const res = await post('/quotes', {
      type: 'GAS_BILL',
      providerId: 'DEMO_LPG',
      consumerNumber: 'INVALID',
    });

    expect(res.status).toBe(400);
  });

  test('Unknown payment type is rejected', async () => {
    const res = await post('/quotes', {
      type: 'UNKNOWN',
    });

    expect(res.status).toBe(400);
  });

  test('Expired quote cannot be paid', async () => {
    const quote = await mobileQuote();

    const clock = jest.spyOn(Date, 'now')
      .mockReturnValue(quote.expiresAt + 1000);

    try {
      const res = await post('/transactions', {
        quoteId: quote.id,
      });

      expect(res.status).toBe(409);
    } finally {
      clock.mockRestore();
    }
  });

  async function simulatedTransaction(last = '1') {
    const quote = await mobileQuote(last);

    const result = await post('/transactions', {
      quoteId: quote.id,
    });

    expect(result.status).toBe(200);
    return result.body.data;
  }

  test('Pending transaction can be reconciled', async () => {
    const tx = await simulatedTransaction('2');

    expect(tx.status).toBe('PENDING');

    const res = await post(
      `/transactions/${tx.id}/reconcile`, {}
    );

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('SUCCESS');
    expect(res.body.data.simulated).toBe(true);
    expect(res.body.data.id).toBe(tx.id);
  });

  test('Reconciliation does not change failed transaction', async () => {
    const tx = await simulatedTransaction('3');

    const res = await post(
      `/transactions/${tx.id}/reconcile`, {}
    );

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('FAILED');
  });

  test('Repeated reconciliation remains idempotent', async () => {
    const tx = await simulatedTransaction('2');

    const first = await post(
      `/transactions/${tx.id}/reconcile`, {}
    );

    const second = await post(
      `/transactions/${tx.id}/reconcile`, {}
    );

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(first.body.data).toEqual(second.body.data);
  });

  test('Successful payment can generate simulated refund', async () => {
    const tx = await simulatedTransaction();

    const res = await post(
      `/transactions/${tx.id}/refund`, {}
    );

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('REFUNDED');
    expect(res.body.data.refund.amountPaise).toBe(19900);
    expect(res.body.data.refund.simulated).toBe(true);
  });

  test('Repeated refund does not create duplicate refund', async () => {
    const tx = await simulatedTransaction();

    const first = await post(
      `/transactions/${tx.id}/refund`, {}
    );

    const second = await post(
      `/transactions/${tx.id}/refund`, {}
    );

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);

    expect(first.body.data.refund.id)
      .toBe(second.body.data.refund.id);
  });

  test.each(['2', '3'])(
    'Pending or failed scenario %s cannot be refunded',
    async last => {
      const tx = await simulatedTransaction(last);

      const res = await post(
        `/transactions/${tx.id}/refund`, {}
      );

      expect(res.status).toBe(409);
    }
  );

  test('Successful transaction generates marked test receipt', async () => {
    const tx = await simulatedTransaction();

    const res = await get(`/transactions/${tx.id}/receipt`);

    expect(res.status).toBe(200);
    expect(res.body.data.amountPaise).toBe(19900);
    expect(res.body.data.simulated).toBe(true);
    expect(res.body.data.notice).toContain('TEST RECEIPT');
    expect(res.body.data.maskedReference).toBe('****0001');
  });

  test('Pending transaction cannot generate receipt', async () => {
    const tx = await simulatedTransaction('2');

    const res = await get(`/transactions/${tx.id}/receipt`);

    expect(res.status).toBe(409);
  });

  test('Foreign user cannot reconcile, refund or access receipt', async () => {
    const tx = await simulatedTransaction();

    for (const action of ['refund', 'reconcile']) {
      const res = await post(
        `/transactions/${tx.id}/${action}`, {}, otherUserId
      );

      expect(res.status).toBe(404);
    }

    const receipt = await get(
      `/transactions/${tx.id}/receipt`, otherUserId
    );

    expect(receipt.status).toBe(404);
  });

});
