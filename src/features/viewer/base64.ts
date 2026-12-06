export function decodeBase64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function isConflictError(err: unknown): boolean {
  if (typeof err === 'object' && err !== null) {
    const code = (err as { code?: unknown }).code;
    if (code === 'CONFLICT') return true;
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string' && /conflict|modified outside/i.test(msg)) {
      return true;
    }
  }
  if (err instanceof Error && /conflict|modified outside/i.test(err.message)) {
    return true;
  }
  if (typeof err === 'string' && /conflict|modified outside/i.test(err)) {
    return true;
  }
  return false;
}
