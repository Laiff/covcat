export function add(a: number, b: number): number {
  return a + b;
}

// Divides a by b, returns 0 if b is 0
export function divide(a: number, b: number): number {
  if (b === 0) {
    return 0;
  }
  return a / b;
}
