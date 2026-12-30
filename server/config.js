import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import 'dotenv/config';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function loadModels() {
  const real = path.join(ROOT, 'config/models.json');
  const example = path.join(ROOT, 'config/models.example.json');
  const file = fs.existsSync(real) ? real : example;
  const { models } = readJson(file);
  if (!Array.isArray(models) || models.length === 0) {
    throw new Error(`No hay modelos definidos en ${file}`);
  }
  return models;
}

/** Prompt único de la operación. Se versiona por hash para poder auditar qué versión se usó. */
export function loadPrompt() {
  const file = path.join(ROOT, 'config/prompt.txt');
  if (!fs.existsSync(file)) return null;
  const text = fs.readFileSync(file, 'utf8').trim();
  if (!text) return null;
  const version = crypto.createHash('sha256').update(text).digest('hex').slice(0, 12);
  return { text, version };
}

/** Criterios de revisión automática. null = todavía no definidos (revisión humana). */
export function loadQualityCriteria() {
  const file = path.join(ROOT, 'config/quality.json');
  if (!fs.existsSync(file)) return null;
  const q = readJson(file);
  return Array.isArray(q.criteria) && q.criteria.length ? q : null;
}

const driveMode = process.env.DRIVE_MODE === 'mock' ? 'mock' : 'drive';

export const config = {
  root: ROOT,
  dataDir: path.join(ROOT, 'data'),
  port: Number(process.env.PORT || 3000),
  baseUrl: (process.env.BASE_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, ''),
  appPassword: process.env.APP_PASSWORD || '',
  sessionSecret: process.env.SESSION_SECRET || '',
  driveMode,
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
  },
  higgsfield: {
    enabled: process.env.HIGGSFIELD_ENABLED === 'true',
    // En modo demo se simula la generación para poder probar el flujo completo.
    // GENERATION_MODE=simulado permite probar con Drive real todo el flujo
    // (aprobar, sustituir, archivar) sin gastar créditos de Higgsfield.
    simulate: driveMode === 'mock' || process.env.GENERATION_MODE === 'simulado',
    maxAttempts: Number(process.env.GENERATION_MAX_ATTEMPTS || 3),
    keyId: process.env.HF_API_KEY_ID || '',
    keySecret: process.env.HF_API_KEY_SECRET || '',
    modelPath: process.env.HIGGSFIELD_MODEL_PATH || '',
    params: (() => {
      try { return JSON.parse(process.env.HIGGSFIELD_PARAMS || '{}'); } catch { return {}; }
    })(),
  },
  models: loadModels(),
};

export function assertSafeConfig() {
  if (config.driveMode === 'mock') return;
  const missing = [];
  if (!config.appPassword) missing.push('APP_PASSWORD');
  if (!config.sessionSecret || config.sessionSecret.length < 32) missing.push('SESSION_SECRET (mín. 32 caracteres)');
  if (!config.google.clientId) missing.push('GOOGLE_CLIENT_ID');
  if (!config.google.clientSecret) missing.push('GOOGLE_CLIENT_SECRET');
  if (missing.length) {
    throw new Error(`Faltan variables en .env: ${missing.join(', ')}. Mira .env.example.`);
  }
}
