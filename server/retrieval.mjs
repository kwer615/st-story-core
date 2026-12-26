import { retrieve as run, reserve as take } from '../lib/rank-service.js';
import { createHash } from 'node:crypto';

const hash = (value) => createHash('sha256').update(value).digest('hex');
export const reserve = (key, now) => take(hash(key), now);
export const retrieve = (store, body, signal, call) => run(store, body, signal, call, hash);
