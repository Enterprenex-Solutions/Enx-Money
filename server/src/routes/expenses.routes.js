const express = require('express');
const ExpensesController = require('../controllers/expenses.controller');

const { authenticateToken } = require('../middleware/auth.middleware');

const router = express.Router();
router.use(authenticateToken);
const db = require('../config/db.config');
const legacyIdempotency = require('../middleware/idempotency.middleware');

// MySQL-backed expense operations handle idempotency in the controller;
// in-memory resilience mode uses the shared idempotency middleware.
router.use((req, res, next) => {
  if (db.isConnected()) {
    return next();
  }

  return legacyIdempotency(req, res, next);
});

router.get('/summary', ExpensesController.getExpenseSummary);
router.get('/categories', ExpensesController.getCategories);
router.get('/:id', ExpensesController.getExpenseById);
router.get('/', ExpensesController.getExpenses);

router.post('/', ExpensesController.createExpense);
router.put('/:id', ExpensesController.updateExpense);
router.delete('/:id', ExpensesController.deleteExpense);

module.exports = router;
