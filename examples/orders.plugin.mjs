export default {
  name: 'orders',
  recordKeys: ['data-order-id'],
  selectors: ['.order-action'],
  modalSelectors: ['.order-confirm'],
  maskSelectors: ['.order-loading'],
  privateSelectors: ['[data-private]']
}
