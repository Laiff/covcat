export function processOrder(order: Order): Result {
  const validated = validateOrder(order);
  if (!validated) {
    throw new ValidationError('Invalid order');
  }
  const pricing = calculatePrice(order.items);
  if (pricing.discount > 0) {
    applyDiscount(pricing);
  } else {
    pricing.discount = 0;
  }
  return fulfillOrder(order, pricing);
}
