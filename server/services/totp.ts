import crypto from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (let i = 0; i < buffer.length; i++) {
    value = (value << 8) | buffer[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const output: number[] = [];

  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

export function generateTotpSecret(byteLength = 20): string {
  return base32Encode(crypto.randomBytes(byteLength));
}

export function buildOtpAuthUri(params: {
  secret: string;
  accountName: string;
  issuer?: string;
}): string {
  const issuer = params.issuer || 'ExamShield Pro';
  const label = encodeURIComponent(`${issuer}:${params.accountName}`);
  const query = new URLSearchParams({
    secret: params.secret,
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30',
  });
  return `otpauth://totp/${label}?${query.toString()}`;
}

export function computeTotpCode(secret: string, timeMs = Date.now(), stepSeconds = 30): string {
  const key = base32Decode(secret);
  const counter = Math.floor(timeMs / 1000 / stepSeconds);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter));

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  return String(binary % 1_000_000).padStart(6, '0');
}

export function constantTimeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyTotpCode(
  secret: string,
  submittedCode: string,
  options?: { timeMs?: number; window?: number; stepSeconds?: number }
): boolean {
  const normalized = submittedCode.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized)) return false;

  const timeMs = options?.timeMs ?? Date.now();
  const window = options?.window ?? 1;
  const stepSeconds = options?.stepSeconds ?? 30;

  let matched = false;
  for (let delta = -window; delta <= window; delta++) {
    const candidate = computeTotpCode(secret, timeMs + delta * stepSeconds * 1000, stepSeconds);
    if (constantTimeStringEqual(normalized, candidate)) {
      matched = true;
    }
  }
  return matched;
}

export function hashOneTimeCode(code: string): string {
  const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

export function verifyHashedOneTimeCode(submitted: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !submitted) return false;
  const candidateHash = hashOneTimeCode(submitted);
  return constantTimeStringEqual(candidateHash, storedHash);
}

export function generateRecoveryCodes(count = 8): { plain: string[]; hashes: string[] } {
  const plain: string[] = [];
  const hashes: string[] = [];
  for (let i = 0; i < count; i++) {
    const partA = crypto.randomBytes(2).toString('hex').toUpperCase();
    const partB = crypto.randomBytes(2).toString('hex').toUpperCase();
    const code = `RC-${partA}-${partB}`;
    plain.push(code);
    hashes.push(hashOneTimeCode(code));
  }
  return { plain, hashes };
}

export function consumeRecoveryCode(
  hashes: string[] | undefined,
  submittedCode: string
): { valid: boolean; remainingHashes: string[] } {
  if (!hashes || hashes.length === 0 || !submittedCode.trim()) {
    return { valid: false, remainingHashes: hashes || [] };
  }
  const candidateHash = hashOneTimeCode(submittedCode);
  let matchedIndex = -1;
  for (let i = 0; i < hashes.length; i++) {
    if (constantTimeStringEqual(candidateHash, hashes[i])) {
      matchedIndex = i;
    }
  }
  if (matchedIndex === -1) {
    return { valid: false, remainingHashes: hashes };
  }
  const remainingHashes = hashes.filter((_, idx) => idx !== matchedIndex);
  return { valid: true, remainingHashes };
}
