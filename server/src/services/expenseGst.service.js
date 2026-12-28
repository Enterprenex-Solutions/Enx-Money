/**
 * GST-inclusive expense calculation.
 * Tax classification must be supplied by the caller.
 * This service does not determine legal place of supply.
 */

function invalid(message) {
  return Object.assign(new Error(message), { statusCode: 400 });
}

function calculateExpenseGst(amount, gstRate, taxType = 'INTRASTATE') {
  const gross = Number(amount);

  if (!Number.isFinite(gross) || gross <= 0) {
    throw invalid('Invalid expense amount');
  }

  if (
    gstRate === null ||
    gstRate === undefined ||
    String(gstRate).trim() === '' ||
    typeof gstRate === 'boolean'
  ) {
    throw invalid('GST rate is required');
  }

  const rate = Number(gstRate);

  if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
    throw invalid('Invalid GST rate');
  }

  if (!['INTRASTATE', 'INTERSTATE'].includes(taxType)) {
    throw invalid('Invalid GST tax classification');
  }

  const grossPaise = Math.round(gross * 100);

  if (!Number.isSafeInteger(grossPaise) || grossPaise <= 0) {
    throw invalid('Invalid expense amount precision');
  }

  const taxablePaise = Math.round(
    grossPaise / (1 + rate / 100)
  );

  const gstPaise = grossPaise - taxablePaise;

  const cgstPaise = taxType === 'INTRASTATE'
    ? Math.round(gstPaise / 2)
    : 0;

  const sgstPaise = taxType === 'INTRASTATE'
    ? gstPaise - cgstPaise
    : 0;

  const igstPaise = taxType === 'INTERSTATE'
    ? gstPaise
    : 0;

  return {
    gstRate: rate,
    taxableAmount: taxablePaise / 100,
    totalGst: gstPaise / 100,
    cgst: cgstPaise / 100,
    sgst: sgstPaise / 100,
    igst: igstPaise / 100,
  };
}

function resolveTaxType(payload = {}, existing = {}) {
  const explicit = payload.taxType;

  for (const field of ['cgst', 'sgst', 'igst']) {
    if (payload[field] !== undefined) {
      const value = payload[field];

      if (
        value === null ||
        !['number', 'string'].includes(typeof value) ||
        String(value).trim() === '' ||
        !Number.isFinite(Number(value)) ||
        Number(value) < 0
      ) {
        throw invalid('Invalid GST component: ' + field);
      }
    }
  }

  const hasIgst = Number(payload.igst || 0) > 0;
  const hasLocalTax =
    Number(payload.cgst || 0) > 0 ||
    Number(payload.sgst || 0) > 0;

  if (hasIgst && hasLocalTax) {
    throw invalid('IGST cannot be combined with CGST or SGST');
  }

  if (explicit !== undefined) {
    if (!['INTRASTATE', 'INTERSTATE'].includes(explicit)) {
      throw invalid('Invalid GST tax classification');
    }

    if (
      (explicit === 'INTERSTATE' && hasLocalTax) ||
      (explicit === 'INTRASTATE' && hasIgst)
    ) {
      throw invalid('GST components conflict with tax classification');
    }

    return explicit;
  }

  if (hasIgst) return 'INTERSTATE';
  if (hasLocalTax) return 'INTRASTATE';

  if (['INTRASTATE', 'INTERSTATE'].includes(existing.taxType)) {
    return existing.taxType;
  }

  if (Number(existing.igst || 0) > 0) {
    return 'INTERSTATE';
  }

  return 'INTRASTATE';
}

module.exports = {
  calculateExpenseGst,
  resolveTaxType,
};
