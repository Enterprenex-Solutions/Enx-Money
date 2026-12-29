/**
 * ENX Money — Sandbox / Mock BBPS & Recharge Provider Adapter
 * Active when BILL_PAYMENT_PROVIDER=mock (development & automated QA tests).
 * Clearly tags every response with mode: 'MOCK' and simulated: true.
 */
const crypto = require('crypto');
const { BaseBillProviderAdapter, BILL_CATEGORIES, maskAccountReference } = require('./billProvider.adapter');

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

  // LPG Gas Booking (separate from Piped Gas — distinct provider-specific input fields)
  {
    id: 'INDANE_LPG',
    name: 'Indane Gas (IndianOil)',
    category: 'LPG_GAS',
    states: ['ALL'],
    fields: [
      { key: 'consumerNumber', label: '17-Digit Indane LPG ID', type: 'text', required: true, pattern: '^[A-Za-z0-9]{6,17}$', placeholder: 'e.g. 7000123456789012' },
      { key: 'distributorCode', label: 'Indane Distributor Code (Optional)', type: 'text', required: false, placeholder: 'e.g. IND4310' },
    ],
  },
  {
    id: 'BHARAT_LPG',
    name: 'Bharat Gas (BPCL)',
    category: 'LPG_GAS',
    states: ['ALL'],
    fields: [
      { key: 'consumerNumber', label: 'BPCL Consumer Number', type: 'text', required: true, pattern: '^[A-Za-z0-9]{6,17}$', placeholder: 'e.g. 88123456' },
      { key: 'mobileNumber', label: 'Registered Mobile Number', type: 'tel', required: true, pattern: '^[6-9]\\d{9}$', placeholder: '10-digit registered mobile' },
    ],
  },
  {
    id: 'HP_LPG',
    name: 'HP Gas (HPCL)',
    category: 'LPG_GAS',
    states: ['ALL'],
    fields: [
      { key: 'consumerNumber', label: 'HP Gas Consumer ID', type: 'text', required: true, pattern: '^[A-Za-z0-9]{6,17}$', placeholder: 'e.g. HP9012345' },
      { key: 'dealerCode', label: 'HPCL Distributor ID (Optional)', type: 'text', required: false, placeholder: 'e.g. HPC2209' },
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
  {
    id: 'DISH_TV',
    name: 'Dish TV',
    category: 'DTH',
    states: ['ALL'],
    fields: [{ key: 'consumerNumber', label: 'Viewing Card (VC) / Registered Mobile', type: 'text', required: true, pattern: '^\\d{8,12}$', placeholder: '11-digit VC Number' }],
  },
  {
    id: 'SUN_DIRECT',
    name: 'Sun Direct DTH',
    category: 'DTH',
    states: ['ALL'],
    fields: [{ key: 'consumerNumber', label: 'Smart Card Number', type: 'text', required: true, pattern: '^\\d{8,12}$', placeholder: '11-digit Smart Card No' }],
  },

  // Data Card Recharge
  {
    id: 'JIOFI_DATACARD',
    name: 'JioFi Data Card',
    category: 'DATA_CARD',
    states: ['ALL'],
    fields: [{ key: 'consumerNumber', label: 'JioFi / MSISDN Number', type: 'tel', required: true, pattern: '^[A-Za-z0-9]{8,15}$', placeholder: '10-digit JioFi Number' }],
  },
  {
    id: 'AIRTEL_DATACARD',
    name: 'Airtel 4G Hotspot / Data Card',
    category: 'DATA_CARD',
    states: ['ALL'],
    fields: [{ key: 'consumerNumber', label: 'Data Card Number', type: 'tel', required: true, pattern: '^[A-Za-z0-9]{8,15}$', placeholder: '10-digit Airtel Data Card No' }],
  },
  {
    id: 'VI_DATACARD',
    name: 'Vi MiFi Data Card',
    category: 'DATA_CARD',
    states: ['ALL'],
    fields: [{ key: 'consumerNumber', label: 'Vi Data Card Number', type: 'tel', required: true, pattern: '^[A-Za-z0-9]{8,15}$', placeholder: '10-digit Vi Data Card No' }],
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
    name: 'Airtel Xstream Fiber / Broadband',
    category: 'BROADBAND',
    states: ['ALL'],
    fields: [{ key: 'consumerNumber', label: 'Account / Landline No with STD', type: 'text', required: true, pattern: '^[A-Za-z0-9]{8,16}$', placeholder: 'e.g. 04041234567' }],
  },
  {
    id: 'BSNL_BROADBAND',
    name: 'BSNL Broadband / Bharat Fiber',
    category: 'BROADBAND',
    states: ['ALL'],
    fields: [{ key: 'consumerNumber', label: 'BB Account Number / Telephone with STD', type: 'text', required: true, pattern: '^[A-Za-z0-9]{8,16}$', placeholder: 'e.g. 02402401234' }],
  },
  {
    id: 'ACT_FIBERNET',
    name: 'ACT Fibernet',
    category: 'BROADBAND',
    states: ['ALL'],
    fields: [
      { key: 'consumerNumber', label: 'ACT Account No / User ID', type: 'text', required: true, pattern: '^[A-Za-z0-9]{6,16}$', placeholder: 'e.g. ACT10293847' },
      { key: 'mobileNumber', label: 'Registered Mobile (Optional)', type: 'tel', required: false, pattern: '^[6-9]\\d{9}$', placeholder: '10-digit mobile' },
    ],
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
  {
    id: 'HDFC_LIFE',
    name: 'HDFC Life Insurance',
    category: 'INSURANCE',
    states: ['ALL'],
    fields: [
      { key: 'consumerNumber', label: 'Policy Number', type: 'text', required: true, pattern: '^[A-Za-z0-9]{7,15}$', placeholder: '8 to 12 digit Policy Number' },
      { key: 'dob', label: 'Date of Birth (YYYY-MM-DD)', type: 'text', required: true, pattern: '^\\d{4}-\\d{2}-\\d{2}$', placeholder: '1990-08-22' },
    ],
  },

  // Loan Repayment
  {
    id: 'BAJAJ_FINSERV',
    name: 'Bajaj Finance Ltd (Bajaj Finserv)',
    category: 'LOAN_REPAYMENT',
    states: ['ALL'],
    fields: [
      { key: 'consumerNumber', label: 'Loan Account Number (LAN)', type: 'text', required: true, pattern: '^[A-Za-z0-9]{6,18}$', placeholder: 'e.g. BFL90812345' },
    ],
  },
  {
    id: 'HDFC_LOANS',
    name: 'HDFC Bank Retail Loans',
    category: 'LOAN_REPAYMENT',
    states: ['ALL'],
    fields: [
      { key: 'consumerNumber', label: 'Loan Account Number', type: 'text', required: true, pattern: '^[A-Za-z0-9]{6,18}$', placeholder: 'e.g. HDFC88901234' },
    ],
  },
  {
    id: 'SBI_LOANS',
    name: 'State Bank of India (Loans)',
    category: 'LOAN_REPAYMENT',
    states: ['ALL'],
    fields: [
      { key: 'consumerNumber', label: 'Loan Account Number', type: 'text', required: true, pattern: '^[A-Za-z0-9]{6,18}$', placeholder: 'e.g. SBI3012345678' },
    ],
  },

  // Credit Card Bill Payment (Only last 4 digits + registered mobile - never collect full 16-digit PAN)
  {
    id: 'HDFC_CARD',
    name: 'HDFC Bank Credit Card (BBPS)',
    category: 'CREDIT_CARD',
    states: ['ALL'],
    fields: [
      { key: 'consumerNumber', label: 'Card Last 4 Digits', type: 'tel', required: true, pattern: '^\\d{4}$', placeholder: '4-digit card ending e.g. 4821' },
      { key: 'mobileNumber', label: 'Registered Mobile Number', type: 'tel', required: true, pattern: '^[6-9]\\d{9}$', placeholder: '10-digit registered mobile' },
    ],
  },
  {
    id: 'SBI_CARD',
    name: 'SBI Credit Card',
    category: 'CREDIT_CARD',
    states: ['ALL'],
    fields: [
      { key: 'consumerNumber', label: 'Card Last 4 Digits', type: 'tel', required: true, pattern: '^\\d{4}$', placeholder: '4-digit card ending e.g. 7390' },
      { key: 'mobileNumber', label: 'Registered Mobile Number', type: 'tel', required: true, pattern: '^[6-9]\\d{9}$', placeholder: '10-digit registered mobile' },
    ],
  },
  {
    id: 'ICICI_CARD',
    name: 'ICICI Bank Credit Card',
    category: 'CREDIT_CARD',
    states: ['ALL'],
    fields: [
      { key: 'consumerNumber', label: 'Card Last 4 Digits', type: 'tel', required: true, pattern: '^\\d{4}$', placeholder: '4-digit card ending e.g. 9104' },
      { key: 'mobileNumber', label: 'Registered Mobile Number', type: 'tel', required: true, pattern: '^[6-9]\\d{9}$', placeholder: '10-digit registered mobile' },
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
      { id: 'JIO-POP-299', planCategory: 'Popular', name: 'Jio 299 True 5G', amountPaise: 29900, validity: '28 Days', dailyData: '1.5 GB/Day', totalData: '42 GB', calling: 'Unlimited Calls', sms: '100 SMS/Day', benefits: 'Unlimited 5G + JioTV, JioCloud' },
      { id: 'JIO-UNL-899', planCategory: 'Unlimited', name: 'Jio 899 Value 5G', amountPaise: 89900, validity: '90 Days', dailyData: '2 GB/Day', totalData: '180 GB + 20 GB Bonus', calling: 'Unlimited Calls', sms: '100 SMS/Day', benefits: 'True 5G Unlimited + JioCinema' },
      { id: 'JIO-DATA-175', planCategory: 'Data', name: 'Jio 175 Entertainment Data', amountPaise: 17500, validity: '28 Days', dailyData: 'No daily cap', totalData: '10 GB High-Speed', calling: 'Data Only Pack', sms: '0 SMS', benefits: '10 OTT Apps Access' },
      { id: 'JIO-VAL-189', planCategory: 'Validity', name: 'Jio 189 Affordable', amountPaise: 18900, validity: '28 Days', dailyData: 'No daily cap', totalData: '2 GB Total', calling: 'Unlimited Calls', sms: '300 SMS', benefits: 'Budget Calling & Data' },
      { id: 'JIO-ANN-3599', planCategory: 'Annual', name: 'Jio 3599 Annual 5G', amountPaise: 359900, validity: '365 Days', dailyData: '2.5 GB/Day', totalData: '912.5 GB', calling: 'Unlimited Calls', sms: '100 SMS/Day', benefits: 'Full Year True 5G + Priority Care' },
      { id: 'JIO-TOP-100', planCategory: 'Top-up', name: 'Jio ₹100 Talktime Top-Up', amountPaise: 10000, validity: 'Unlimited', dailyData: 'N/A', totalData: 'Talktime ₹81.75', calling: 'Standard Tariff', sms: 'Standard', benefits: 'Core Balance Top-Up' },
      { id: 'JIO-SPL-1049', planCategory: 'Special Plans', name: 'Jio 1049 OTT Prime Combo', amountPaise: 104900, validity: '84 Days', dailyData: '2 GB/Day', totalData: '168 GB', calling: 'Unlimited Calls', sms: '100 SMS/Day', benefits: 'SonyLIV + Zee5 Included' },
    ],
    AIRTEL: [
      { id: 'AIRTEL-POP-349', planCategory: 'Popular', name: 'Airtel 349 5G Plus', amountPaise: 34900, validity: '28 Days', dailyData: '2 GB/Day', totalData: '56 GB', calling: 'Unlimited Calls', sms: '100 SMS/Day', benefits: 'Unlimited 5G + Xstream Play' },
      { id: 'AIRTEL-UNL-979', planCategory: 'Unlimited', name: 'Airtel 979 Truly Unlimited', amountPaise: 97900, validity: '84 Days', dailyData: '2 GB/Day', totalData: '168 GB', calling: 'Unlimited Calls', sms: '100 SMS/Day', benefits: 'Apollo 24x7 + Free Hellotunes' },
      { id: 'AIRTEL-DATA-161', planCategory: 'Data', name: 'Airtel 161 Data Pack', amountPaise: 16100, validity: '30 Days', dailyData: 'No daily cap', totalData: '12 GB Total', calling: 'Data Only Pack', sms: '0 SMS', benefits: 'Standalone 30-Day Data Booster' },
      { id: 'AIRTEL-VAL-199', planCategory: 'Validity', name: 'Airtel 199 Base Saver', amountPaise: 19900, validity: '28 Days', dailyData: 'No daily cap', totalData: '2 GB Total', calling: 'Unlimited Calls', sms: '100 SMS/Day', benefits: 'Hellotunes + Wynk Music' },
      { id: 'AIRTEL-ANN-3599', planCategory: 'Annual', name: 'Airtel 3599 1-Year 5G', amountPaise: 359900, validity: '365 Days', dailyData: '2 GB/Day', totalData: '730 GB', calling: 'Unlimited Calls', sms: '100 SMS/Day', benefits: '365 Days Unlimited 5G' },
      { id: 'AIRTEL-TOP-100', planCategory: 'Top-up', name: 'Airtel ₹100 Standard Top-Up', amountPaise: 10000, validity: 'Unlimited', dailyData: 'N/A', totalData: 'Talktime ₹81.75', calling: 'Main Account Balance', sms: 'Standard', benefits: 'International Roaming Compatible' },
      { id: 'AIRTEL-SPL-1798', planCategory: 'Special Plans', name: 'Airtel 1798 Netflix Pack', amountPaise: 179800, validity: '84 Days', dailyData: '3 GB/Day', totalData: '252 GB', calling: 'Unlimited Calls', sms: '100 SMS/Day', benefits: 'Netflix Basic Included' },
    ],
    VI: [
      { id: 'VI-POP-299', planCategory: 'Popular', name: 'Vi 299 Hero Unlimited', amountPaise: 29900, validity: '28 Days', dailyData: '1 GB/Day', totalData: '28 GB', calling: 'Unlimited Calls', sms: '100 SMS/Day', benefits: 'Weekend Data Rollover' },
      { id: 'VI-UNL-859', planCategory: 'Unlimited', name: 'Vi 859 Binge All Night', amountPaise: 85900, validity: '84 Days', dailyData: '1.5 GB/Day', totalData: '126 GB', calling: 'Unlimited Calls', sms: '100 SMS/Day', benefits: '12AM-6AM Unlimited Free Data' },
      { id: 'VI-DATA-151', planCategory: 'Data', name: 'Vi 151 OTT Data', amountPaise: 15100, validity: '30 Days', dailyData: 'No daily cap', totalData: '4 GB Total', calling: 'Data Only Pack', sms: '0 SMS', benefits: 'Disney+ Hotstar Mobile 3M' },
      { id: 'VI-VAL-155', planCategory: 'Validity', name: 'Vi 155 Validity Pack', amountPaise: 15500, validity: '24 Days', dailyData: 'No daily cap', totalData: '1 GB Total', calling: 'Unlimited Calls', sms: '300 SMS', benefits: 'Starter Calling Pack' },
      { id: 'VI-ANN-3499', planCategory: 'Annual', name: 'Vi 3499 Annual Hero', amountPaise: 349900, validity: '365 Days', dailyData: '1.5 GB/Day', totalData: '547.5 GB', calling: 'Unlimited Calls', sms: '100 SMS/Day', benefits: 'Binge All Night + Data Rollover' },
      { id: 'VI-TOP-100', planCategory: 'Top-up', name: 'Vi ₹100 Balance Top-Up', amountPaise: 10000, validity: 'Unlimited', dailyData: 'N/A', totalData: 'Talktime ₹81.75', calling: 'Core Balance', sms: 'Standard', benefits: 'Pay-as-you-go Balance' },
      { id: 'VI-SPL-499', planCategory: 'Special Plans', name: 'Vi 499 Vi Movies & TV', amountPaise: 49900, validity: '28 Days', dailyData: '3 GB/Day', totalData: '84 GB', calling: 'Unlimited Calls', sms: '100 SMS/Day', benefits: 'Hotstar Mobile + Data Delight' },
    ],
    BSNL: [
      { id: 'BSNL-POP-199', planCategory: 'Popular', name: 'BSNL 199 STV Value', amountPaise: 19900, validity: '30 Days', dailyData: '2 GB/Day', totalData: '60 GB', calling: 'Unlimited Calls', sms: '100 SMS/Day', benefits: 'All-India Roaming Free' },
      { id: 'BSNL-UNL-599', planCategory: 'Unlimited', name: 'BSNL 599 Work From Home', amountPaise: 59900, validity: '84 Days', dailyData: '3 GB/Day', totalData: '252 GB', calling: 'Unlimited Calls', sms: '100 SMS/Day', benefits: 'Zing + Free Night Data' },
      { id: 'BSNL-DATA-98', planCategory: 'Data', name: 'BSNL 98 Data Tsunami', amountPaise: 9800, validity: '22 Days', dailyData: '2 GB/Day', totalData: '44 GB', calling: 'Data Only Pack', sms: '0 SMS', benefits: 'High-Speed 4G Data' },
      { id: 'BSNL-VAL-107', planCategory: 'Validity', name: 'BSNL 107 Validity Extender', amountPaise: 10700, validity: '35 Days', dailyData: 'No daily cap', totalData: '3 GB Total', calling: '200 Mins', sms: '100 SMS', benefits: 'BSNL Tunes Included' },
      { id: 'BSNL-ANN-2399', planCategory: 'Annual', name: 'BSNL 2399 Long Term', amountPaise: 239900, validity: '395 Days', dailyData: '2 GB/Day', totalData: '790 GB', calling: 'Unlimited Calls', sms: '100 SMS/Day', benefits: '395 Days Full Validity' },
      { id: 'BSNL-TOP-100', planCategory: 'Top-up', name: 'BSNL ₹100 Talktime', amountPaise: 10000, validity: 'Unlimited', dailyData: 'N/A', totalData: 'Talktime ₹81.75', calling: 'Core Talktime', sms: 'Standard', benefits: 'Full Main Balance Credit' },
      { id: 'BSNL-SPL-397', planCategory: 'Special Plans', name: 'BSNL 397 Special 150D', amountPaise: 39700, validity: '150 Days', dailyData: '2 GB/Day (30D)', totalData: '60 GB', calling: 'Unlimited Calls (30D)', sms: '100 SMS/Day', benefits: 'Long Incoming Validity Saver' },
    ],
  };

  return (base[operator] || []).map((plan) => ({
    ...plan,
    data: `${plan.dailyData} (${plan.totalData})`,
    voice: plan.calling,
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

  _enrichBillerMeta(op) {
    const isRechargeCat = ['MOBILE_RECHARGE', 'DTH', 'DATA_CARD'].includes(op.category);
    const lookupSupported = op.id !== 'MUNICIPAL_TAX';
    return {
      ...op,
      billerId: op.id,
      billerName: op.name,
      customerLookupSupported: lookupSupported,
      billFetchSupported: !isRechargeCat,
      rechargeSupported: isRechargeCat || op.category === 'FASTAG',
      paymentSupported: true,
    };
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
      operators: list.map((op) => this._enrichBillerMeta(op)),
      states: INDIAN_STATES,
      mode: 'MOCK',
      simulated: true,
    };
  }

  async getBillerMetadata(billerId) {
    const id = String(billerId || '').trim().toUpperCase();
    const op = OPERATORS.find((item) => item.id === id);
    if (!op) {
      const err = new Error(`Biller metadata not found for ${billerId}`);
      err.statusCode = 404;
      throw err;
    }
    return {
      biller: this._enrichBillerMeta(op),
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
    const supported = [
      'JIO', 'AIRTEL', 'VI', 'BSNL',
      'TATA_PLAY', 'AIRTEL_DTH', 'DISH_TV', 'SUN_DIRECT',
      'JIOFI_DATACARD', 'AIRTEL_DATACARD', 'VI_DATACARD',
    ];
    if (!supported.includes(op)) {
      const err = new Error(`Unsupported recharge operator: ${operator}`);
      err.statusCode = 400;
      throw err;
    }

    if (['JIOFI_DATACARD', 'AIRTEL_DATACARD', 'VI_DATACARD'].includes(op)) {
      return {
        operator: op,
        rechargeType: 'DATA_CARD',
        categories: ['Popular', 'Data', 'Validity'],
        plans: [
          { id: `${op}-249`, planCategory: 'Popular', name: 'Work From Anywhere 30GB', amountPaise: 24900, validity: '30 Days', dailyData: 'No daily cap', totalData: '30 GB High-Speed', calling: 'Data Only', sms: '0 SMS', benefits: 'High-Speed 4G/5G Hotspot Data' },
          { id: `${op}-499`, planCategory: 'Data', name: 'Power Stream 75GB', amountPaise: 49900, validity: '56 Days', dailyData: 'No daily cap', totalData: '75 GB High-Speed', calling: 'Data Only', sms: '0 SMS', benefits: 'Carry-Forward Unused Data' },
          { id: `${op}-999`, planCategory: 'Validity', name: 'Quarter Heavy User 200GB', amountPaise: 99900, validity: '90 Days', dailyData: 'No daily cap', totalData: '200 GB High-Speed', calling: 'Data Only', sms: '0 SMS', benefits: 'Multi-Device Wi-Fi Hotspot' },
        ].map((p) => ({ ...p, data: p.totalData, voice: p.calling, operator: op, simulated: true, mode: 'MOCK' })),
        mode: 'MOCK',
        simulated: true,
      };
    }

    if (['TATA_PLAY', 'AIRTEL_DTH', 'DISH_TV', 'SUN_DIRECT'].includes(op)) {
      return {
        operator: op,
        rechargeType: 'DTH',
        categories: ['Popular', 'Unlimited', 'Annual', 'Special Plans'],
        plans: [
          { id: `${op}-299`, planCategory: 'Popular', name: 'Family Hindi HD', amountPaise: 29900, validity: '30 Days', dailyData: 'N/A', totalData: '185+ Channels', calling: 'HD Set-Top Box', sms: 'Instant Activation', benefits: '185+ Channels + Kids & News' },
          { id: `${op}-499`, planCategory: 'Unlimited', name: 'Mega Sports & Kids HD', amountPaise: 49900, validity: '30 Days', dailyData: 'N/A', totalData: '260+ Channels', calling: 'HD + 4K Sports', sms: 'Instant Activation', benefits: '260+ Channels + Sports HD' },
          { id: `${op}-3299`, planCategory: 'Annual', name: 'Annual Hindi Super Saver', amountPaise: 329900, validity: '365 Days', dailyData: 'N/A', totalData: '220+ Channels', calling: '1 Month Bonus', sms: 'No Lock-In', benefits: 'Full Year DTH Entertainment' },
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
          { id: `${op}-POST-499`, planCategory: 'Popular', name: `${op} Postpaid Bill (Sample)`, amountPaise: 49900, validity: 'Monthly', dailyData: '2.5 GB/Day', totalData: '75 GB Rollover', calling: 'Unlimited Calls', sms: '100 SMS/Day', data: '75 GB Rollover', voice: 'Unlimited Calls', benefits: 'Standard Postpaid Billing + OTT' },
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
      categories: ['Popular', 'Unlimited', 'Data', 'Validity', 'Annual', 'Top-up', 'Special Plans'],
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

    const hasConsumerField = (biller.fields || []).some((f) => f.key === 'consumerNumber');
    for (const field of biller.fields || []) {
      const isPrimaryField =
        field.key === 'consumerNumber' ||
        (field.key === 'mobileNumber' && field.required && !hasConsumerField);
      const fallbackVal = isPrimaryField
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

    const enriched = this._enrichBillerMeta(biller);
    const nameSupported = enriched.customerLookupSupported;
    const customerName = nameSupported ? 'Sandbox Verified Account Holder (Mock)' : null;
    const verificationMessage = nameSupported
      ? 'Customer account verified via Sandbox BBPS Adapter (Mock).'
      : 'Customer name verification is not supported by this provider. Please verify your account details before continuing.';

    let lpgBookingInfo;
    if (biller.category === 'LPG_GAS') {
      const lpgByProvider = {
        INDANE_LPG: {
          cylinderType: 'Indane 14.2 Kg Domestic Refill',
          distributorName: 'Indane Urban Gas Agency (Sandbox)',
          bookingEligible: true,
          estimatedDelivery: 'Within 2-3 Days',
          connectionStatus: 'ACTIVE',
        },
        BHARAT_LPG: {
          cylinderType: 'Bharatgas 14.2 Kg Domestic Cylinder',
          distributorName: 'BPCL City Distributors (Sandbox)',
          bookingEligible: true,
          estimatedDelivery: 'Within 48 Hours',
          connectionStatus: 'ACTIVE',
        },
        HP_LPG: {
          cylinderType: 'HP Gas 14.2 Kg Refill Booking',
          distributorName: 'HPCL Highway Gas Kendra (Sandbox)',
          bookingEligible: true,
          estimatedDelivery: 'Within 2-4 Days',
          connectionStatus: 'ACTIVE',
        },
      };
      lpgBookingInfo = lpgByProvider[biller.id] || {
        cylinderType: '14.2 Kg Domestic Refill',
        distributorName: `${biller.name} Agency`,
        bookingEligible: true,
        estimatedDelivery: 'Within 2-3 Days',
        connectionStatus: 'ACTIVE',
      };
    }

    return {
      valid: true,
      verificationStatus: 'CUSTOMER_VERIFIED',
      category: biller.category,
      billerId: biller.id,
      billerName: biller.name,
      accountReference: primaryVal,
      maskedAccountRef: maskAccountReference(primaryVal),
      customerName,
      customerLookupSupported: enriched.customerLookupSupported,
      nameVerificationSupported: nameSupported,
      verificationMessage,
      connectionStatus: nameSupported ? 'ACTIVE' : 'UNVERIFIED_NAME',
      billingAddress: ['ELECTRICITY', 'WATER', 'PIPED_GAS', 'BROADBAND'].includes(biller.category)
        ? 'Verified Service Address on File (Sandbox Masked)'
        : undefined,
      lpgBookingInfo,
      fastagAccountInfo: biller.category === 'FASTAG'
        ? {
            tagStatus: 'ACTIVE',
            currentBalancePaise: 21500,
            vehicleClass: 'Car / Jeep / Van (Class 4)',
          }
        : undefined,
      dthAccountInfo: biller.category === 'DTH'
        ? {
            accountStatus: 'ACTIVE',
            currentPack: 'Base HD Pack (Sandbox)',
            nextRechargeDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
          }
        : undefined,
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
      LPG_GAS: 90300,      // ₹903.00 (14.2 Kg Cylinder)
      PIPED_GAS: 64200,    // ₹642.00
      WATER: 42000,        // ₹420.00
      BROADBAND: 94200,    // ₹942.00
      LANDLINE: 53000,     // ₹530.00
      FASTAG: 50000,       // ₹500.00
      INSURANCE: 425000,   // ₹4,250.00
      LOAN_REPAYMENT: 685000, // ₹6,850.00 EMI
      CREDIT_CARD: 1245000,   // ₹12,450.00 Statement Total Due
      OTHER_BBPS: 120000,  // ₹1,200.00
    };

    const amountPaise = payload.customAmountPaise
      ? Number(payload.customAmountPaise)
      : (categoryAmounts[biller.category] || 85000);

    const due = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const billDate = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    const billingPeriodStart = new Date(Date.now() - 33 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    return {
      billId: `BILL-${biller.id}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      billNumber: `INV/${new Date().getFullYear()}/${ref.slice(-4).toUpperCase()}78`,
      customerName: validated.customerName,
      nameVerificationSupported: validated.nameVerificationSupported,
      verificationMessage: validated.verificationMessage,
      connectionStatus: validated.connectionStatus,
      billingAddress: validated.billingAddress,
      consumerNumber: validated.maskedAccountRef,
      maskedAccountRef: validated.maskedAccountRef,
      billerId: biller.id,
      billerName: biller.name,
      category: biller.category,
      billDate: billDate.toISOString().split('T')[0],
      dueDate: due.toISOString().split('T')[0],
      billingPeriod: `${billingPeriodStart} to ${billDate.toISOString().split('T')[0]}`,
      billAmountPaise: amountPaise,
      outstandingAmountPaise: amountPaise,
      convenienceFeePaise: 0,
      amountPaise,
      currency: 'INR',
      partialPayAllowed: biller.category === 'FASTAG' || biller.category === 'CREDIT_CARD',
      lpgBookingInfo: validated.lpgBookingInfo,
      fastagAccountInfo: validated.fastagAccountInfo,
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
