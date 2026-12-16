export const FILE_LIMIT = 8;
export const FILE_BYTES = 32 * 1024;

export const starterFiles = [
  {
    name: 'checkout.js',
    version: 0,
    text: [
      '// Calculate the total for the sample order.',
      '',
      'export function checkout(items, discount = 0) {',
      '  const subtotal = items.reduce((sum, item) => {',
      '    return sum + item.price * item.quantity;',
      '  }, 0);',
      '',
      '  return subtotal * (1 - discount;',
      '}',
      '',
      'const order = [',
      '  { name: "Notebook", price: 12, quantity: 2 },',
      '  { name: "Pencil", price: 2, quantity: 3 }',
      '];',
      '',
      'console.log(checkout(order, 0.1));',
      '',
    ].join('\n'),
  },
  {
    name: 'sample-order.json',
    version: 0,
    text: JSON.stringify({
      items: [
        { name: 'Notebook', price: 12, quantity: 2 },
        { name: 'Pencil', price: 2, quantity: 3 },
      ],
      discount: 0.1,
      expectedTotal: 27,
    }, null, 2) + '\n',
  },
];

export function validFileName(name) {
  return typeof name === 'string' && name.length > 0 && name.length <= 100
    && name === name.trim() && name !== '.' && name !== '..'
    && !/[\\/\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(name);
}

export function validCode(text) {
  return typeof text === 'string' && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(text)
    && new TextEncoder().encode(text).length <= FILE_BYTES;
}
