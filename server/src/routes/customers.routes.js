const express = require('express');
const CustomersController = require('../controllers/customers.controller');
const { authenticateToken } = require('../middleware/auth.middleware');

const router = express.Router();

const auth = authenticateToken;
const CustomerModel = require('../models/customer.model');

router.param('id', async (req, res, next, id) => {
  try {
    await authenticateToken(req, res, async () => {
      try {
        const customer = await CustomerModel.findById(id, req.user.id);

        if (
          !customer ||
          customer.isActive === false ||
          String(customer.userId) !== String(req.user.id)
        ) {
          return res.status(404).json({
            success: false,
            message: 'Customer not found',
          });
        }

        next();
      } catch (error) {
        next(error);
      }
    });
  } catch (error) {
    next(error);
  }
});

// Customer Management CRUD (Supports '/', '/create', '/add', '/list', '/search', etc.)
router.get(['/', '/list', '/all', '/search'], auth, CustomersController.getCustomers);
router.post(['/', '/create', '/add'], auth, CustomersController.createCustomer);
router.get(['/:id', '/details/:id'], auth, CustomersController.getCustomerById);
router.put(['/:id', '/update/:id'], auth, CustomersController.updateCustomer);
router.delete(['/:id', '/delete/:id'], auth, CustomersController.deleteCustomer);

// Khata Ledger & Reminders
router.get(['/:id/ledger', '/:id/ledger/entries'], auth, CustomersController.getCustomerLedger);
router.post(['/:id/ledger', '/:id/ledger/entries'], auth, CustomersController.addLedgerEntry);
router.get(['/:id/statement-pdf', '/:id/pdf'], auth, CustomersController.downloadStatementPdf);
router.post(['/:id/remind', '/:id/reminder'], auth, CustomersController.sendReminder);

module.exports = router;
