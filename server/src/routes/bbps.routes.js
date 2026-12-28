const express = require('express');
const { authenticateToken } = require('../middleware/auth.middleware');
const simulator = require('../services/bbpsSimulator.service');
const MemoryModel = require('../models/bbpsTransaction.model');
const MysqlModel = require('../models/bbpsMysql.model');

function getModel() {
  const storage = process.env.BBPS_STORAGE || 'memory';

  if (storage === 'mysql') return MysqlModel;
  if (storage === 'memory') return MemoryModel;

  throw Object.assign(
    new Error('Invalid BBPS storage configuration'),
    { statusCode: 503 }
  );
}

const router = express.Router();

router.use(authenticateToken);

// Unconfigured or production environments must never simulate payments.
router.use((req, res, next) => {
  if (
    process.env.NODE_ENV !== 'test' ||
    process.env.BBPS_PROVIDER !== 'simulator'
  ) {
    return res.status(503).json({
      success: false,
      message: 'BBPS provider is not enabled',
    });
  }

  next();
});

function handle(callback) {
  return async (req, res, next) => {
    try {
      const data = await callback(req);

      return res.status(200).json({
        success: true,
        simulated: true,
        data,
      });
    } catch (error) {
      if (!error.statusCode) return next(error);

      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }
  };
}

router.get('/operators',
  handle(() => simulator.operators)
);

router.get('/plans/:operator',
  handle(req => simulator.getPlans(req.params.operator))
);

router.get('/gas-providers',
  handle(() => simulator.gasProviders)
);

router.post('/quotes',
  handle(req => getModel().createQuote(req.user.id, req.body))
);

router.post('/transactions',
  handle(req => getModel().createTransaction(
    req.user.id,
    req.body?.quoteId
  ))
);

router.get('/transactions',
  handle(req => getModel().getHistory(req.user.id))
);

router.get('/transactions/:id',
  handle(req => getModel().getTransaction(
    req.user.id,
    req.params.id
  ))
);

router.post('/transactions/:id/reconcile',
  handle(req => getModel().reconcile(
    req.user.id,
    req.params.id
  ))
);

router.post('/transactions/:id/refund',
  handle(req => getModel().refund(
    req.user.id,
    req.params.id
  ))
);

router.get('/transactions/:id/receipt',
  handle(req => getModel().getReceipt(
    req.user.id,
    req.params.id
  ))
);

module.exports = router;
