/**
 * ENX Money — Sandbox / Mock BBPS & Recharge Provider Adapter
 * Active when BILL_PAYMENT_PROVIDER=mock (development & automated QA tests).
 * Clearly tags every response with mode: 'MOCK' and simulated: true.
 */
const crypto = require('crypto');
const { BaseBillProviderAdapter, BILL_CATEGORIES } = require('./billProvider.adapter');

const INDIAN_STATES = [
  'Maharashtra',
  'Telangana',
  'Andhra Pradesh',
  'Karnataka',
  'Delhi',
  'Tamil Nadu',
  'Gujarat',
  'Uttar Pradesh',
  'Rajasthan',
  'West Bengal',
];

const OPERATORS = [
  // Mobile Recharge (Prepaid & Postpaid)
  {
    id: 'JIO',
    name: 'Reliance Jio',
    category: 'MOBILE_RECHARGE',
    type: 'PREPAID_POSTPAID',
    states: ['ALL'],
    circles: ['Maharashtra & Goa', 'Andhra Pradesh & Telangana', 'Delhi NCR', 'Karnataka', 'Pan India'],
    fields: [
      { key: 'mobileNumber', label: 'Mobile Number', type: 'tel', required: true, pattern: '^[6-9]\\d{9}$', placeholder: '10-digit Jio mobile number' },
      { key: 'rechargeType', label: 'Connection Type', type: 'select', required: true, options: ['PREPAID', 'POSTPAID'] },
    ],
  },
  {
    id: 'AIRTEL',
    name: 'Bharti Airtel',
    category: 'MOBILE_RECHARGE',
    type: 'PREPAID_POSTPAID',
    states: ['ALL'],
    circles: ['Maharashtra & Goa', 'Andhra Pradesh & Telangana', 'Delhi NCR', 'Karnataka', 'Pan India'],
    fields: [
      { key: 'mobileNumber', label: 'Mobile Number', type: 'tel', required: true, pattern: '^[6-9]\\d{9}$', placeholder: '10-digit Airtel mobile number' },
      { key: 'rechargeType', label: 'Connection Type', type: 'select', required: true, options: ['PREPAID', 'POSTPAID'] },
    ],
  },
  {
    id: 'VI',
    name: 'Vodafone Idea (Vi)',
    category: 'MOBILE_RECHARGE',
    type: 'PREPAID_POSTPAID',
    states: ['ALL'],
    circles: ['Maharashtra & Goa', 'Andhra Pradesh & Telangana', 'Delhi NCR', 'Gujarat', 'Pan India'],
    fields: [
      { key: 'mobileNumber', label: 'Mobile Number', type: 'tel', required: true, pattern: '^[6-9]\\d{9}$', placeholder: '10-digit Vi mobile number' },
      { key: 'rechargeType', label: 'Connection Type', type: 'select', required: true, options: ['PREPAID', 'POSTPAID'] },
    ],
  },
  {
    id: 'BSNL',
    name: 'BSNL Mobile',
    category: 'MOBILE_RECHARGE',
    type: 'PREPAID_POSTPAID',
    states: ['ALL'],
    circles: ['Maharashtra', 'Telangana', 'Karnataka', 'UP East', 'Pan India'],
    fields: [
      { key: 'mobileNumber', label: 'Mobile Number', type: 'tel', required: true, pattern: '^[6-9]\\d{9}$', placeholder: '10-digit BSNL mobile number' },
      { key: 'rechargeType', label: 'Connection Type', type: 'select', required: true, options: ['PREPAID', 'POSTPAID'] },
    ],
  },

  // Electricity Boards (State-based with dynamic customer parameters)
  {
    id: 'MSEDCL',
    name: 'Mahavitaran (MSEDCL)',
    category: 'ELECTRICITY',
    states: ['Maharashtra'],
    fields: [
      { key: 'consumerNumber', label: 'Consumer Number (12 digits)', type: 'text', required: true, pattern: '^[A-Za-z0-9]{6,16}$', placeholder: 'e.g. 170012345678' },
      { key: 'billingUnit', label: 'Billing Unit (BU Code)', type: 'text', required: true, pattern: '^\\d{4}$', placeholder: '4-digit BU code e.g. 4120' },
    ],
  },
  {
    id: 'ADANI_ELEC',
    name: 'Adani Electricity Mumbai',
    category: 'ELECTRICITY',
    states: ['Maharashtra'],
    fields: [
      { key: 'consumerNumber', label: 'CA Number', type: 'text', required: true, pattern: '^[A-Za-z0-9]{6,15}$', placeholder: '9 to 12 digit CA Number' },
    ],
  },
  {
    id: 'TSSPDCL',
    name: 'TSSPDCL (Southern Power Telangana)',
    category: 'ELECTRICITY',
    states: ['Telangana'],
    fields: [
      { key: 'consumerNumber', label: 'Unique Service Number (USC No)', type: 'text', required: true, pattern: '^[A-Za-z0-9]{6,16}$', placeholder: 'e.g. 110234567' },
    ],
  },
  {
    id: 'BESCOM',
    name: 'BESCOM (Bangalore Electricity)',
    category: 'ELECTRICITY',
    states: ['Karnataka'],
    fields: [
      { key: 'consumerNumber', label: 'Account ID / Customer ID', type: 'text', required: true, pattern: '^[A-Za-z0-9]{6,16}$', placeholder: '10-digit Account ID' },
    ],
  },
  {
    id: 'BSES_RAJ',
    name: 'BSES Rajdhani Power Ltd',
    category: 'ELECTRICITY',
    states: ['Delhi'],
    fields: [
      { key: 'consumerNumber', label: 'CA Number', type: 'text', required: true, pattern: '^[A-Za-z0-9]{6,15}$', placeholder: '9-digit CA Number' },
    ],
  },
  {
    id: 'TANGEDCO',
    name: 'TANGEDCO (Tamil Nadu Electricity)',
    category: 'ELECTRICITY',
    states: ['Tamil Nadu'],
    fields: [
      { key: 'consumerNumber', label: 'Consumer Service Number', type: 'text', required: true, pattern: '^[A-Za-z0-9]{6,16}$', placeholder: 'e.g. 09123456789' },
    ],
  },

  // LPG Gas Booking (separate from Piped Gas)
  {
    id: 'INDANE_LPG',
    name: 'Indane Gas (IndianOil)',
    category: 'LPG_GAS',
    states: ['ALL'],
    fields: [
      { key: 'consumerNumber', label: '17-Digit LPG ID or Registered Mobile', type: 'text', required: true, pattern: '^[A-Za-z0-9]{6,17}$', placeholder: 'LPG ID or 10-digit mobile' },
      { key: 'distributorCode', label: 'Distributor Code (Optional)', type: 'text', required: false, placeholder: 'e.g. IND4310' },
    ],
  },
  {
    id: 'BHARAT_LPG',
    name: 'Bharat Gas (BPCL)',
    category: 'LPG_GAS',
    states: ['ALL'],
    fields: [
      { key: 'consumerNumber', label: 'Registered Contact Number / LPG ID', type: 'text', required: true, pattern: '^[A-Za-z0-9]{6,17}$', placeholder: '10-digit mobile or LPG ID' },
    ],
  },
  {
    id: 'HP_LPG',
    name: 'HP Gas (HPCL)',
    category: 'LPG_GAS',
    states: ['ALL'],
    fields: [
      { key: 'consumerNumber', label: 'Consumer Number / Registered Mobile', type: 'text', required: true, pattern: '^[A-Za-z0-9]{6,17}$', placeholder: 'Consumer ID or Mobile' },
    ],
  },

  // Piped Gas Bill
  {
    id: 'MGL_PNG',
    name: 'Mahanagar Gas Ltd (Mumbai)',
    category: 'PIPED_GAS',
    states: ['Maharashtra'],
    fields: [
      { key: 'consumerNumber', label: 'CA Number', type: 'text', required: true, pattern: '^[A-Za-z0-9]{6,15}$', placeholder: '10-digit CA number' },
    ],
  },
  {
    id: 'IGL_PNG',
    name: 'Indraprastha Gas Ltd (IGL)',
    category: 'PIPED_GAS',
    states: ['Delhi', 'Uttar Pradesh'],
    fields: [
      { key: 'consumerNumber', label: 'BP Number', type: 'text', required: true, pattern: '^[A-Za-z0-9]{6,15}$', placeholder: '10-digit BP number' },
    ],
  },
  {
    id: 'ADANI_PNG',
    name: 'Adani Total Gas Ltd',
    category: 'PIPED_GAS',
    states: ['Gujarat', 'Maharashtra', 'Rajasthan'],
    fields: [
      { key: 'consumerNumber', label: 'Customer ID', type: 'text', required: true, pattern: '^[A-Za-z0-9]{6,15}$', placeholder: 'Customer ID' },
    ],
  },
  {
    id: 'BHAGYANAGAR_PNG',
    name: 'Bhagyanagar Gas Ltd',
    category: 'PIPED_GAS',
    states: ['Telangana', 'Andhra Pradesh'],
    fields: [
      { key: 'consumerNumber', label: 'CRN / Customer Number', type: 'text', required: true, pattern: '^[A-Za-z0-9]{6,15}$', placeholder: 'CRN Number' },
    ],
  },

  // Water Bill
  {
    id: 'BWSSB_WATER',
    name: 'BWSSB (Bangalore Water)',
    category: 'WATER',
    states: ['Karnataka'],
    fields: [{ key: 'consumerNumber', label: 'RR Number', type: 'text', required: true, pattern: '^[A-Za-z0-9]{5,15}$', placeholder: 'RR Number' }],
  },
  {
    id: 'HMWSSB_WATER',
    name: 'HMWSSB (Hyderabad Water)',
    category: 'WATER',
    states: ['Telangana'],
    fields: [{ key: 'consumerNumber', label: 'CAN Number', type: 'text', required: true, pattern: '^[A-Za-z0-9]{6,15}$', placeholder: '9-digit CAN Number' }],
  },
  {
    id: 'MCGM_WATER',
    name: 'BMC / MCGM Water (Mumbai)',
    category: 'WATER',
    states: ['Maharashtra'],
    fields: [{ key: 'consumerNumber', label: 'CCN Number', type: 'text', required: true, pattern: '^[A-Za-z0-9]{6,15}$', placeholder: '10-digit CCN' }],
  },

  // DTH Recharge
  {
    id: 'TATA_PLAY',
    name: 'Tata Play DTH',
    category: 'DTH',
    states: ['ALL'],
    fields: [{ key: 'consumerNumber', label: 'Subscriber ID', type: 'text', required: true, pattern: '^\\d{8,12}$', placeholder: '10-digit Subscriber ID' }],
  },
  {
    id: 'AIRTEL_DTH',
    name: 'Airtel Digital TV',
    category: 'DTH',
    states: ['ALL'],
    fields: [{ key: 'consumerNumber', label: 'Customer ID', type: 'text', required: true, pattern: '^\\d{8,12}$', placeholder: '10-digit Customer ID' }],
  },

  // Broadband & Landline
  {
    id: 'JIO_FIBER',
    name: 'JioFiber Broadband',
    category: 'BROADBAND',
    states: ['ALL'],
    fields: [{ key: 'consumerNumber', label: 'Registered Mobile / Service ID', type: 'text', required: true, pattern: '^[A-Za-z0-9]{8,16}$', placeholder: 'Service ID or Mobile' }],
  },
  {
    id: 'AIRTEL_XTREME',
    name: 'Airtel Xstream Fiber',
    category: 'BROADBAND',
    states: ['ALL'],
    fields: [{ key: 'consumerNumber', label: 'Account / Landline No with STD', type: 'text', required: true, pattern: '^[A-Za-z0-9]{8,16}$', placeholder: 'e.g. 04041234567' }],
  },
  {
    id: 'BSNL_LANDLINE',
    name: 'BSNL Landline',
    category: 'LANDLINE',
    states: ['ALL'],
    fields: [{ key: 'consumerNumber', label: 'Telephone No (with STD code)', type: 'text', required: true, pattern: '^\\d{8,13}$', placeholder: 'e.g. 02402401234' }],
  },

  // FASTag
  {
    id: 'ICICI_FASTAG',
    name: 'ICICI Bank FASTag',
    category: 'FASTAG',
    states: ['ALL'],
    fields: [{ key: 'consumerNumber', label: 'Vehicle Registration Number', type: 'text', required: true, pattern: '^[A-Za-z]{2}\\d{1,2}[A-Za-z]{1,3}\\d{4}$', placeholder: 'e.g. MH20EE1234' }],
  },
  {
    id: 'HDFC_FASTAG',
    name: 'HDFC Bank FASTag',
    category: 'FASTAG',
    states: ['ALL'],
    fields: [{ key: 'consumerNumber', label: 'Vehicle Registration Number', type: 'text', required: true, pattern: '^[A-Za-z]{2}\\d{1,2}[A-Za-z]{1,3}\\d{4}$', placeholder: 'e.g. TS09AB4567' }],
  },

  // Insurance
  {
    id: 'LIC_INSURANCE',
    name: 'Life Insurance Corporation (LIC)',
    category: 'INSURANCE',
    states: ['ALL'],
    fields: [
      { key: 'consumerNumber', label: 'Policy Number', type: 'text', required: true, pattern: '^[A-Za-z0-9]{7,15}$', placeholder: '9-digit Policy Number' },
      { key: 'dob', label: 'Date of Birth (YYYY-MM-DD)', type: 'text', required: true, pattern: '^\\d{4}-\\d{2}-\\d{2}$', placeholder: '1992-05-14' },
    ],
  },

  // Other BBPS
  {
    id: 'MUNICIPAL_TAX',
    name: 'Municipal Property Tax (BBPS)',
    category: 'OTHER_BBPS',
    states: ['ALL'],
    fields: [{ key: 'consumerNumber', label: 'Property Assessment Number', type: 'text', required: true, pattern: '^[A-Za-z0-9]{6,18}$', placeholder: 'Assessment ID' }],
  },
];

function buildMobilePlans(operator) {
  const base = {
    JIO: [
      { id: 'JIO-POP-299', planCategory: 'Popular', name: 'Jio 299 True 5G', amountPaise: 29900, validity: '28 Days', data: '1.5 GB/Day', voice: 'Unlimited Calls', benefits: 'Unlimited 5G + JioTV, JioCloud' },
      { id: 'JIO-UNL-899', planCategory: 'Unlimited', name: 'Jio 899 Value 5G', amountPaise: 89900, validity: '90 Days', data: '2 GB/Day + 20GB Extra', voice: 'Unlimited Calls', benefits: 'True 5G + 100 SMS/Day' },
      { id: 'JIO-DATA-175', planCategory: 'Data', name: 'Jio 175 Entertainment Data', amountPaise: 17500, validity: '28 Days', data: '10 GB High-Speed', voice: 'Data Only', benefits: '10 OTT Apps Access' },
      { id: 'JIO-VAL-189', planCategory: 'Validity', name: 'Jio 189 Affordable', amountPaise: 18900, validity: '28 Days', data: '2 GB Total', voice: 'Unlimited Calls', benefits: '300 SMS + Jio Apps' },
      { id: 'JIO-SPL-3599', planCategory: 'Special Plans', name: 'Jio 3599 Annual 5G', amountPaise: 359900, validity: '365 Days', data: '2.5 GB/Day', voice: 'Unlimited Calls', benefits: 'Full Year 5G + Priority Care' },
    ],
    AIRTEL: [
      { id: 'AIRTEL-POP-349', planCategory: 'Popular', name: 'Airtel 349 5G Plus', amountPaise: 34900, validity: '28 Days', data: '2 GB/Day', voice: 'Unlimited Calls', benefits: 'Unlimited 5G + Xstream Play' },
      { id: 'AIRTEL-UNL-979', planCategory: 'Unlimited', name: 'Airtel 979 Truly Unlimited', amountPaise: 97900, validity: '84 Days', data: '2 GB/Day', voice: 'Unlimited Calls', benefits: 'Apollo 24x7 + Free Hellotunes' },
      { id: 'AIRTEL-DATA-161', planCategory: 'Data', name: 'Airtel 161 Data Pack', amountPaise: 16100, validity: '30 Days', data: '12 GB Data', voice: 'Data Only', benefits: 'Standalone 30-Day Data' },
      { id: 'AIRTEL-VAL-199', planCategory: 'Validity', name: 'Airtel 199 Base Saver', amountPaise: 19900, validity: '28 Days', data: '2 GB Total', voice: 'Unlimited Calls', benefits: '100 SMS/Day' },
      { id: 'AIRTEL-SPL-1798', planCategory: 'Special Plans', name: 'Airtel 1798 Netflix Pack', amountPaise: 179800, validity: '84 Days', data: '3 GB/Day', voice: 'Unlimited Calls', benefits: 'Netflix Basic Included' },
    ],
    VI: [
      { id: 'VI-POP-299', planCategory: 'Popular', name: 'Vi 299 Hero Unlimited', amountPaise: 29900, validity: '28 Days', data: '1 GB/Day', voice: 'Unlimited Calls', benefits: 'Weekend Data Rollover' },
      { id: 'VI-UNL-859', planCategory: 'Unlimited', name: 'Vi 859 Binge All Night', amountPaise: 85900, validity: '84 Days', data: '1.5 GB/Day', voice: 'Unlimited Calls', benefits: '12AM-6AM Unlimited Data' },
      { id: 'VI-DATA-151', planCategory: 'Data', name: 'Vi 151 OTT Data', amountPaise: 15100, validity: '30 Days', data: '4 GB Data', voice: 'Data Only', benefits: 'Disney+ Hotstar Mobile 3M' },
      { id: 'VI-VAL-155', planCategory: 'Validity', name: 'Vi 155 Validity Pack', amountPaise: 15500, validity: '24 Days', data: '1 GB Total', voice: 'Unlimited Calls', benefits: '300 SMS' },
      { id: 'VI-SPL-3499', planCategory: 'Special Plans', name: 'Vi 3499 Annual Hero', amountPaise: 349900, validity: '365 Days', data: '1.5 GB/Day', voice: 'Unlimited Calls', benefits: 'Binge All Night + Rollover' },
    ],
    BSNL: [
      { id: 'BSNL-POP-199', planCategory: 'Popular', name: 'BSNL 199 STV Value', amountPaise: 19900, validity: '30 Days', data: '2 GB/Day', voice: 'Unlimited Calls', benefits: '100 SMS/Day' },
      { id: 'BSNL-UNL-599', planCategory: 'Unlimited', name: 'BSNL 599 Work From Home', amountPaise: 59900, validity: '84 Days', data: '3 GB/Day', voice: 'Unlimited Calls', benefits: 'Zing + Night Data' },
      { id: 'BSNL-DATA-98', planCategory: 'Data', name: 'BSNL 98 Data Tsunami', amountPaise: 9800, validity: '22 Days', data: '2 GB/Day', voice: 'Data Only', benefits: 'High-Speed 4G Data' },
      { id: 'BSNL-VAL-107', planCategory: 'Validity', name: 'BSNL 107 Validity Extender', amountPaise: 10700, validity: '35 Days', data: '3 GB Total', voice: '200 Mins', benefits: 'BSNL Tunes Included' },
      { id: 'BSNL-SPL-2399', planCategory: 'Special Plans', name: 'BSNL 2399 Long Term', amountPaise: 239900, validity: '395 Days', data: '2 GB/Day', voice: 'Unlimited Calls', benefits: '395 Days Full Validity' },
    ],
  };

  return (base[operator] || []).map((plan) => ({
    ...plan,
    operator,
    rechargeType: 'PREPAID',
    simulated: true,
    mode: 'MOCK',
  }));
}

class MockBbpsProviderAdapter extends BaseBillProviderAdapter {
  constructor() {
    super('MOCK_BBPS_SANDBOX');
  }

  getMode() {
    return 'MOCK';
  }

  isConfigured() {
    return true;
  }

  async getCategories() {
    return BILL_CATEGORIES;
  }

  async getOperators({ category, state, search } = {}) {
    let list = OPERATORS;
    if (category) {
      const normalizedCat = String(category).trim().toUpperCase();
      list = list.filter((op) => op.category === normalizedCat);
    }
    if (state && state !== 'ALL') {
      const normalizedState = String(state).trim().toLowerCase();
      list = list.filter(
        (op) => op.states.includes('ALL') || op.states.some((s) => s.toLowerCase() === normalizedState)
      );
    }
    if (search) {
      const q = String(search).trim().toLowerCase();
      list = list.filter((op) => op.name.toLowerCase().includes(q) || op.id.toLowerCase().includes(q));
    }

    return {
      operators: list,
      states: INDIAN_STATES,
      mode: 'MOCK',
      simulated: true,
    };
  }

  async detectOperator(mobileNumber) {
    const clean = String(mobileNumber || '').replace(/\D/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(clean)) {
      const err = new Error('Please enter a valid 10-digit Indian mobile number.');
      err.statusCode = 400;
      throw err;
    }

    const prefix = clean.slice(0, 2);
    let operator = 'JIO';
    let circle = 'Maharashtra & Goa';

    if (['98', '99', '97', '70'].includes(prefix)) {
      operator = 'AIRTEL';
      circle = 'Delhi NCR';
    } else if (['96', '95', '91', '88'].includes(prefix)) {
      operator = 'VI';
      circle = 'Maharashtra & Goa';
    } else if (['94', '89'].includes(prefix)) {
      operator = 'BSNL';
      circle = 'Telangana';
    } else {
      operator = 'JIO';
      circle = 'Pan India';
    }

    const opInfo = OPERATORS.find((o) => o.id === operator);
    return {
      mobileNumber: clean,
      operator,
      operatorName: opInfo ? opInfo.name : operator,
      circle,
      rechargeType: 'PREPAID',
      mode: 'MOCK',
      simulated: true,
    };
  }

  async getRechargePlans({ operator, rechargeType = 'PREPAID', planCategory } = {}) {
    const op = String(operator || '').trim().toUpperCase();
    if (!['JIO', 'AIRTEL', 'VI', 'BSNL', 'TATA_PLAY', 'AIRTEL_DTH'].includes(op)) {
      const err = new Error(`Unsupported recharge operator: ${operator}`);
      err.statusCode = 400;
      throw err;
    }

    if (['TATA_PLAY', 'AIRTEL_DTH'].includes(op)) {
      return {
        operator: op,
        rechargeType: 'DTH',
        categories: ['Popular', 'Unlimited', 'Special Plans'],
        plans: [
          { id: `${op}-299`, planCategory: 'Popular', name: 'Family Hindi HD', amountPaise: 29900, validity: '30 Days', benefits: '185+ Channels' },
          { id: `${op}-499`, planCategory: 'Unlimited', name: 'Mega Sports & Kids HD', amountPaise: 49900, validity: '30 Days', benefits: '260+ Channels + Sports HD' },
        ].map((p) => ({ ...p, operator: op, simulated: true, mode: 'MOCK' })),
        mode: 'MOCK',
        simulated: true,
      };
    }

    const type = String(rechargeType || 'PREPAID').trim().toUpperCase();
    if (type === 'POSTPAID') {
      return {
        operator: op,
        rechargeType: 'POSTPAID',
        categories: ['Popular'],
        plans: [
          { id: `${op}-POST-499`, planCategory: 'Popular', name: `${op} Postpaid Bill (Sample)`, amountPaise: 49900, validity: 'Monthly', data: '75 GB Rollover', voice: 'Unlimited', benefits: 'Standard Postpaid Billing' },
        ],
        mode: 'MOCK',
        simulated: true,
      };
    }

    let plans = buildMobilePlans(op);
    if (planCategory && planCategory !== 'ALL') {
      const catLower = String(planCategory).trim().toLowerCase();
      plans = plans.filter((p) => p.planCategory.toLowerCase() === catLower);
    }

    return {
      operator: op,
      rechargeType: 'PREPAID',
      categories: ['Popular', 'Unlimited', 'Data', 'Validity', 'Special Plans'],
      plans,
      mode: 'MOCK',
      simulated: true,
    };
  }

  async validateAccount({ category, billerId, operator, customerParams = {}, accountReference } = {}) {
    const cat = String(category || '').trim().toUpperCase();
    const id = String(billerId || operator || '').trim().toUpperCase();
    const biller = OPERATORS.find((op) => op.id === id && (!cat || op.category === cat));

    if (!biller) {
      const err = new Error('Selected biller or operator is invalid for this category.');
      err.statusCode = 400;
      throw err;
    }

    const primaryVal = String(
      accountReference ||
      customerParams.mobileNumber ||
      customerParams.consumerNumber ||
      ''
    ).trim();

    if (!primaryVal || /INVALID/i.test(primaryVal) || primaryVal === '0000000000') {
      const err = new Error('Invalid customer account or consumer number.');
      err.statusCode = 400;
      throw err;
    }

    for (const field of biller.fields || []) {
      const fallbackVal =
        field.key === 'mobileNumber' || field.key === 'consumerNumber'
          ? primaryVal
          : field.key === 'rechargeType'
            ? 'PREPAID'
            : '';
      const val = String(customerParams[field.key] ?? fallbackVal).trim();
      if (field.required && !val) {
        const err = new Error(`${field.label} is required.`);
        err.statusCode = 400;
        throw err;
      }
      if (val && field.pattern) {
        const regex = new RegExp(field.pattern);
        if (!regex.test(val)) {
          const err = new Error(`Invalid ${field.label}.`);
          err.statusCode = 400;
          throw err;
        }
      }
    }

    return {
      valid: true,
      category: biller.category,
      billerId: biller.id,
      billerName: biller.name,
      accountReference: primaryVal,
      mode: 'MOCK',
      simulated: true,
    };
  }

  async fetchBill(payload = {}) {
    const validated = await this.validateAccount(payload);
    const biller = OPERATORS.find((op) => op.id === validated.billerId);
    const ref = validated.accountReference;

    const categoryAmounts = {
      ELECTRICITY: 148500, // ₹1,485.00
      LPG_GAS: 90300,      // ₹903.00
      PIPED_GAS: 64200,    // ₹642.00
      WATER: 42000,        // ₹420.00
      BROADBAND: 94200,    // ₹942.00
      LANDLINE: 53000,     // ₹530.00
      FASTAG: 50000,       // ₹500.00
      INSURANCE: 425000,   // ₹4,250.00
      OTHER_BBPS: 120000,  // ₹1,200.00
    };

    const amountPaise = payload.customAmountPaise
      ? Number(payload.customAmountPaise)
      : (categoryAmounts[biller.category] || 85000);

    const due = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const billDate = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);

    return {
      billId: `BILL-${biller.id}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      billNumber: `INV/${new Date().getFullYear()}/${ref.slice(-4).toUpperCase()}78`,
      customerName: 'Ramesh Sharma (Sandbox)',
      billerId: biller.id,
      billerName: biller.name,
      category: biller.category,
      billDate: billDate.toISOString().split('T')[0],
      dueDate: due.toISOString().split('T')[0],
      amountPaise,
      currency: 'INR',
      partialPayAllowed: biller.category === 'FASTAG',
      mode: 'MOCK',
      simulated: true,
    };
  }

  async executeBillPayment(txPayload = {}) {
    const ref = String(txPayload.rawAccountRef || txPayload.maskedAccountRef || '');
    const hint = String(txPayload.simulateOutcome || '').toUpperCase();

    let status = 'SUCCESS';
    let message = 'Bill payment settled with BBPS central unit.';

    if (hint === 'FAILED' || /FAIL|9000000003|DEMO003/i.test(ref)) {
      status = 'FAILED';
      message = 'Biller host rejected transaction or account temporarily unavailable.';
    } else if (hint === 'PENDING' || hint === 'PROCESSING' || /PEND|9000000002|DEMO002/i.test(ref)) {
      status = 'PROCESSING';
      message = 'Payment collected; awaiting final BBPS biller confirmation.';
    }

    return {
      status,
      providerTxRef: `BBPS_MOCK_${crypto.randomUUID().slice(0, 12).toUpperCase()}`,
      providerResponseRef: `NPCI_${Date.now()}`,
      message,
      mode: 'MOCK',
      simulated: true,
    };
  }

  async checkStatus(providerTxRef) {
    return {
      providerTxRef,
      status: 'SUCCESS',
      providerResponseRef: `NPCI_RECON_${Date.now()}`,
      message: 'Biller confirmed settlement on reconciliation check.',
      mode: 'MOCK',
      simulated: true,
    };
  }

  async initiateRefund(txPayload = {}, reason = 'Bill settlement failed') {
    return {
      refundRef: `RFND_${crypto.randomUUID().slice(0, 10).toUpperCase()}`,
      refundStatus: 'REFUNDED',
      amountPaise: txPayload.amountPaise,
      reason,
      mode: 'MOCK',
      simulated: true,
    };
  }

  verifyWebhookSignature(rawBody, headers = {}) {
    const secret = (process.env.BBPS_WEBHOOK_SECRET || 'enx_bbps_sandbox_webhook_secret').trim();
    const signature = String(headers['x-bbps-signature'] || headers['x-webhook-signature'] || '').trim();
    if (!rawBody || !/^[a-fA-F0-9]{64}$/.test(signature)) return false;

    const expected = crypto.createHmac('sha256', secret).update(rawBody).digest();
    const received = Buffer.from(signature, 'hex');
    return expected.length === received.length && crypto.timingSafeEqual(expected, received);
  }
}

module.exports = MockBbpsProviderAdapter;
