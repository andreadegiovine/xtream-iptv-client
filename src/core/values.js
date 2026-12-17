/** `value`, or `fallback` when it is null or undefined (what `??` does, which the TV browsers read only from Chromium 80). */
export const ifMissing = (value, fallback) => (value === null || value === undefined ? fallback : value);
