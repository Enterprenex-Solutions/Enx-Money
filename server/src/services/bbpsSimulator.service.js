const { randomUUID } = require('crypto');

const operators = [
  { id: 'JIO', name: 'Jio' },
  { id: 'AIRTEL', name: 'Airtel' },
  { id: 'VI', name: 'Vi' },
  { id: 'BSNL', name: 'BSNL' },
];

const gasProviders = [
  { id: 'DEMO_LPG', name: 'Demo LPG Provider' },
  { id: 'DEMO_PNG', name: 'Demo Piped Gas Provider' },
];

function getPlans(operator) {
  if (!operators.some(item => item.id === operator)) {
    throw Object.assign(new Error('Invalid operator'), {
      statusCode: 400,
    });
  }

  return [
    {
      id: `${operator}-DEMO-199`,
      name: 'Demo Monthly Plan',
      amountPaise: 19900,
      validity: '28 days',
      simulated: true,
    },
    {
      id: `${operator}-DEMO-299`,
      name: 'Demo Data Plan',
      amountPaise: 29900,
      validity: '30 days',
      simulated: true,
    },
  ];
}

function fetchGasBill(providerId, consumerNumber) {
  if (!gasProviders.some(p => p.id === providerId)) {
    throw Object.assign(new Error('Invalid gas provider'), {
      statusCode: 400,
    });
  }

  if (!/^DEMO00[123]$/.test(consumerNumber)) {
    throw Object.assign(
      new Error('Use test consumer ID DEMO001, DEMO002 or DEMO003'),
      { statusCode: 400 }
    );
  }

  return {
    billId: `demo_bill_${randomUUID()}`,
    customerName: 'QA Test Customer',
    providerId,
    amountPaise: 85000,
    currency: 'INR',
    simulated: true,
  };
}

function simulatePayment(reference) {
  const status = reference.endsWith('2')
    ? 'PENDING'
    : reference.endsWith('3')
      ? 'FAILED'
      : 'SUCCESS';

  return {
    providerReference: `demo_${randomUUID()}`,
    status,
    simulated: true,
  };
}

module.exports = {
  operators,
  gasProviders,
  getPlans,
  fetchGasBill,
  simulatePayment,
};
