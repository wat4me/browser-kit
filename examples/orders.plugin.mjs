export default {
  name: 'orders',
  recordKeys: ['data-order-id'],
  selectors: ['.order-action'],
  modalSelectors: ['.order-confirm'],
  maskSelectors: ['.order-loading'],
  privateSelectors: ['[data-private]'],
  resolveTarget: ({target}) => target==='@approve' ? '#approve' : null,
  rankControl: ({control}) => control.keyed ? 5 : 0,
  buildLocator: ({node}) => node.evaluate(el=>el.id==='approve'?'#approve':null)
}
