const db = require('../config/db.config');

const customerFields = {
  id: 'id',
  userId: 'user_id',
  name: 'name',
  phone: 'phone',
  email: 'email',
  companyName: 'company_name',
  country: 'country',
  countryCode: 'country_code',
  state: 'state',
  stateCode: 'state_code',
  district: 'district',
  city: 'city',
  mandal: 'mandal',
  pincode: 'pincode',
  addressLine: 'address_line',
  landmark: 'landmark',
  address: 'address',
  gstin: 'gstin',
  category: 'category',
  openingBalance: 'opening_balance',
  currentBalance: 'current_balance',
  creditLimit: 'credit_limit',
  blockOnCreditBreach: 'block_on_credit_breach',
  notes: 'notes',
  tags: 'tags',
  isActive: 'is_active',
  createdAt: 'created_at',
  updatedAt: 'updated_at',
};

async function query(sql, params, connection = null) {
  if (connection) {
    const [rows] = await connection.query(sql, params);
    return rows;
  }

  return db.query(sql, params);
}

function isoDate(value) {
  return value ? new Date(value).toISOString() : null;
}

function sqlDate(value) {
  return isoDate(value)?.slice(0, 19).replace('T', ' ') ?? null;
}

function pack(key, value) {
  if (key === 'tags') return JSON.stringify(value ?? []);
  if (key === 'createdAt' || key === 'updatedAt') {
    return sqlDate(value);
  }
  return value ?? null;
}

function mapCustomer(row) {
  const customer = {};

  for (const [key, column] of Object.entries(customerFields)) {
    customer[key] = row[column];
  }

  for (const key of ['openingBalance', 'currentBalance', 'creditLimit']) {
    customer[key] = Number(customer[key]);
  }

  customer.blockOnCreditBreach = Boolean(customer.blockOnCreditBreach);
  customer.isActive = Boolean(customer.isActive);

  customer.tags = Array.isArray(customer.tags)
    ? customer.tags
    : JSON.parse(customer.tags || '[]');

  customer.createdAt = isoDate(customer.createdAt);
  customer.updatedAt = isoDate(customer.updatedAt);

  return customer;
}

function mapLedger(row) {
  return {
    id: row.id,
    userId: row.user_id,
    customerId: row.customer_id,
    entryType: row.entry_type,
    amount: Number(row.amount),
    balanceAfter: Number(row.balance_after),
    paymentMode: row.payment_mode,
    description: row.description || '',
    invoiceNumber: row.reference_type === 'INVOICE'
      ? row.reference_id || ''
      : '',
    entryDate: isoDate(row.entry_date || row.created_at).slice(0, 10),
    createdAt: isoDate(row.created_at),
  };
}

async function findAll(userId, connection = null) {
  if (!userId) return [];

  const rows = await query(
    'SELECT * FROM customers WHERE user_id = ? AND is_active = 1',
    [userId],
    connection
  );

  return rows.map(mapCustomer);
}

async function findById(id, userId, connection = null, lock = false) {
  if (!userId) return null;

  const rows = await query(
    `SELECT * FROM customers
     WHERE id = ? AND user_id = ? AND is_active = 1
     ${lock ? 'FOR UPDATE' : ''}`,
    [id, userId],
    connection
  );

  return rows.length ? mapCustomer(rows[0]) : null;
}

async function insert(customer, connection) {
  const fields = Object.entries(customerFields);

  await query(
    `INSERT INTO customers (${fields.map(x => x[1]).join(', ')})
     VALUES (${fields.map(() => '?').join(', ')})`,
    fields.map(([key]) => pack(key, customer[key])),
    connection
  );
}

async function update(customer, connection) {
  const fields = Object.entries(customerFields).filter(
    ([key]) => !['id', 'userId', 'createdAt'].includes(key)
  );

  await query(
    `UPDATE customers
     SET ${fields.map(x => `${x[1]} = ?`).join(', ')}
     WHERE id = ? AND user_id = ?`,
    [
      ...fields.map(([key]) => pack(key, customer[key])),
      customer.id,
      customer.userId,
    ],
    connection
  );
}

async function insertLedger(entry, connection) {
  await query(
    `INSERT INTO khata_entries (
       id, user_id, customer_id, entry_type, amount,
       balance_after, payment_mode, description,
       reference_id, reference_type, entry_date, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      entry.id,
      entry.userId,
      entry.customerId,
      entry.entryType,
      entry.amount,
      entry.balanceAfter,
      entry.paymentMode,
      entry.description || '',
      entry.invoiceNumber || null,
      entry.invoiceNumber ? 'INVOICE' : 'MANUAL',
      entry.entryDate,
      sqlDate(entry.createdAt),
    ],
    connection
  );
}

async function getLedger(userId, customerId = null, connection = null) {
  if (!userId) return [];

  const rows = await query(
    `SELECT * FROM khata_entries
     WHERE user_id = ? AND customer_id IS NOT NULL
     ${customerId ? 'AND customer_id = ?' : ''}
     ORDER BY entry_date DESC, created_at DESC, id DESC`,
    customerId ? [userId, customerId] : [userId],
    connection
  );

  return rows.map(mapLedger);
}

module.exports = {
  findAll,
  findById,
  insert,
  update,
  insertLedger,
  getLedger,
};
