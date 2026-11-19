import crypto from 'node:crypto';

export function id(prefix = 'id'): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export function hash(text: string): string {
  return crypto.createHash('md5').update(String(text)).digest('hex');
}
