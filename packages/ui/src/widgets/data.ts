/** Controlled normal widgets consume ordinary JSON-like data, never getters or iterators. */
export const MAX_TRANSACTION_WIDGET_ROWS = 1000;

export function isOrdinaryRecord(value: unknown): value is Record<string, unknown> {
  try {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
  } catch {
    return false;
  }
}

function descriptor(value: object, key: PropertyKey): PropertyDescriptor | undefined {
  try {
    return Object.getOwnPropertyDescriptor(value, key);
  } catch {
    return undefined;
  }
}

function ownDataDescriptor(value: object, key: PropertyKey): PropertyDescriptor | undefined {
  const found = descriptor(value, key);
  return found && Object.prototype.hasOwnProperty.call(found, 'value') ? found : undefined;
}

/** Read only an own data property; accessor properties are not inspected or invoked. */
export function readOwnData(value: object, key: PropertyKey): unknown {
  return ownDataDescriptor(value, key)?.value;
}

/** Ordinary arrays must have bounded dense own data indices and no custom iterator. */
export function readDenseTransactionRows(value: unknown): readonly unknown[] | null {
  try {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return null;
    if (descriptor(value, Symbol.iterator)) return null;
    const length = readOwnData(value, 'length');
    if (typeof length !== 'number' || !Number.isSafeInteger(length) ||
        length < 0 || length > MAX_TRANSACTION_WIDGET_ROWS) return null;
    const result: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const entry = ownDataDescriptor(value, String(index));
      if (!entry) return null;
      result.push(entry.value);
    }
    return result;
  } catch {
    return null;
  }
}
