const {
  calculateExpenseGst,
  resolveTaxType,
} = require('../src/services/expenseGst.service');

describe('Expense GST Calculation', () => {
  test.each([
    [1180, 18, 'INTRASTATE', 1000, 180, 90, 90, 0],
    [1180, 18, 'INTERSTATE', 1000, 180, 0, 0, 180],
    [1000, 0, 'INTRASTATE', 1000, 0, 0, 0, 0],
    [1000, 0, 'INTERSTATE', 1000, 0, 0, 0, 0],
    [1125, 12.5, 'INTERSTATE', 1000, 125, 0, 0, 125],
    [6000, 18, 'INTRASTATE', 5084.75, 915.25, 457.63, 457.62, 0],
  ])(
    'Amount %s at %s%% GST (%s)',
    (amount, rate, type, taxable, total, cgst, sgst, igst) => {
      const result = calculateExpenseGst(amount, rate, type);

      expect(result).toEqual({
        gstRate: rate,
        taxableAmount: taxable,
        totalGst: total,
        cgst,
        sgst,
        igst,
      });

      expect(result.taxableAmount + result.totalGst)
        .toBeCloseTo(amount, 2);

      expect(result.cgst + result.sgst + result.igst)
        .toBeCloseTo(result.totalGst, 2);
    }
  );

  test.each([
    [-100, 18, 'INTERSTATE'],
    [0, 18, 'INTERSTATE'],
    [Infinity, 18, 'INTERSTATE'],
    [1000, -5, 'INTRASTATE'],
    [1000, 'abc', 'INTRASTATE'],
    [1000, null, 'INTRASTATE'],
    [1000, 101, 'INTRASTATE'],
    [1000, 18, 'UNKNOWN'],
  ])('Reject invalid input: %s, %s, %s', (amount, rate, type) => {
    expect(() => calculateExpenseGst(amount, rate, type))
      .toThrow();
  });
});

describe('Expense GST Classification', () => {
  test.each([
    [{ taxType: 'INTERSTATE' }, {}, 'INTERSTATE'],
    [{ taxType: 'INTRASTATE' }, {}, 'INTRASTATE'],
    [{ igst: 180 }, {}, 'INTERSTATE'],
    [{ cgst: 90, sgst: 90 }, {}, 'INTRASTATE'],
    [{ amount: 2000 }, { taxType: 'INTERSTATE' }, 'INTERSTATE'],
    [{ amount: 2000 }, { igst: 180 }, 'INTERSTATE'],
    [{ gstRate: 0, taxType: 'INTERSTATE', igst: 0 }, {}, 'INTERSTATE'],
    [{ amount: 2000 }, { taxType: 'INTERSTATE', igst: 0 }, 'INTERSTATE'],
    [{ taxType: 'INTRASTATE' }, { taxType: 'INTERSTATE' }, 'INTRASTATE'],
    [{ taxType: 'INTERSTATE' }, { taxType: 'INTRASTATE' }, 'INTERSTATE'],
    [{}, {}, 'INTRASTATE'],
  ])('Resolve classification case %#', (payload, existing, expected) => {
    expect(resolveTaxType(payload, existing)).toBe(expected);
  });

  test.each([
    { igst: 180, cgst: 90 },
    { igst: 180, sgst: 90 },
    { taxType: 'INTERSTATE', cgst: 90 },
    { taxType: 'INTRASTATE', igst: 180 },
    { taxType: 'UNKNOWN' },
    { igst: -180 },
    { cgst: 'invalid' },
    { sgst: null },
    { igst: true },
    { igst: Infinity },
  ])('Reject invalid GST classification case %#', (payload) => {
    expect(() => resolveTaxType(payload)).toThrow();
  });
});
