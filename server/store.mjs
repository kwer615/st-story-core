import { DatabaseSync } from 'node:sqlite';
import {storyStore} from '../lib/story-store.js';

export function openStore(path) {
    const db = new DatabaseSync(path);
    db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=2500;');
    return storyStore(db);
}
