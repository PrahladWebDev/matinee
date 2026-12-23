// Run by the deploy before the new version goes live: can this server start it at all?
import mongoose from 'mongoose';
import { config } from './config.js';

try {
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 8000 });
  await mongoose.connection.db.admin().ping();
  console.log('Preflight ok: Node', process.version);
  process.exit(0);
} catch (e) { console.error('Preflight failed:', e.message); process.exit(1); }
