import crypto from 'crypto';
import cache from '../lib/cache.js';

const KNOWN_INSECURE_SECRETS = new Set([
  'super_secret_jwt_key_school_crm_platform_2026',
  'super_secret_jwt_key',
  'changeme',
  'secret',
  'jwt_secret',
  'default_secret',
  'REPLACE_WITH_MIN_32_CHAR_RANDOM_SECRET_HEX',
  'your_jwt_secret_here',
  'change_me_in_production'
]);

function matchesPlaceholderPattern(secret) {
  const lower = String(secret || '').trim().toLowerCase();
  return (
    KNOWN_INSECURE_SECRETS.has(String(secret || '').trim()) ||
    KNOWN_INSECURE_SECRETS.has(lower) ||
    lower.startsWith('replace_with_') ||
    lower.startsWith('your_')
  );
}

// Ephemeral fallback ONLY for local/test environments when JWT_SECRET is absent.
// Never uses the historical compromised repo string.
let devEphemeralSecret = null;
let hasWarnedAboutSecret = false;

const trackedAuthCacheKeys = new Set();

export function isProductionEnv() {
  return (process.env.NODE_ENV || '').trim().toLowerCase() === 'production';
}

export function isInsecureSecretValue(secret) {
  if (!secret || typeof secret !== 'string') return true;
  const trimmed = secret.trim();
  if (trimmed.length < 32) return true;
  return matchesPlaceholderPattern(trimmed);
}

export function validateSecurityConfig() {
  const configured = (process.env.JWT_SECRET || '').trim();
  const prod = isProductionEnv();

  if (prod) {
    if (!configured) {
      throw new Error('[SECURITY FATAL] JWT_SECRET is required in production mode.');
    }
    if (matchesPlaceholderPattern(configured)) {
      throw new Error('[SECURITY FATAL] Refusing to start in production with a known compromised default JWT_SECRET.');
    }
    if (configured.length < 32) {
      throw new Error('[SECURITY FATAL] JWT_SECRET must be at least 32 characters in production mode.');
    }
    return { ok: true, mode: 'production' };
  }

  if (!configured || matchesPlaceholderPattern(configured) || configured.length < 32) {
    if (!hasWarnedAboutSecret) {
      hasWarnedAboutSecret = true;
      console.warn('[SECURITY WARNING] JWT_SECRET is missing, weak (<32 chars), or uses a known insecure default. Using a development secret.');
    }
    return { ok: false, mode: 'development-warning' };
  }

  return { ok: true, mode: 'development' };
}

export function getJwtSecret() {
  const configured = (process.env.JWT_SECRET || '').trim();
  const prod = isProductionEnv();

  if (prod) {
    if (!configured || matchesPlaceholderPattern(configured) || configured.length < 32) {
      throw new Error('[SECURITY FATAL] Invalid or missing JWT_SECRET in production.');
    }
    return configured;
  }

  // Reject the known leaked repo secret even in development so forged tokens
  // signed with the historical public string are never accepted.
  if (configured && !matchesPlaceholderPattern(configured) && configured.length >= 16) {
    return configured;
  }

  if (!devEphemeralSecret) {
    devEphemeralSecret = crypto.randomBytes(48).toString('hex');
  }
  return devEphemeralSecret;
}

export function getJwtExpiresIn() {
  return (process.env.JWT_EXPIRES_IN || '').trim() || '1d';
}

export function getAuthCacheKey(userId) {
  return `auth:user:${userId}`;
}

export function setCachedAuthUser(userId, payload, ttlMs = 60_000) {
  const key = getAuthCacheKey(userId);
  trackedAuthCacheKeys.add(key);
  cache.set(key, payload, ttlMs);
}

export function getCachedAuthUser(userId) {
  return cache.get(getAuthCacheKey(userId));
}

export function invalidateUserAuthCache(userId) {
  if (!userId) return;
  const key = getAuthCacheKey(userId);
  trackedAuthCacheKeys.delete(key);
  cache.del(key);
}

export function invalidateAllAuthCache() {
  for (const key of trackedAuthCacheKeys) {
    cache.del(key);
  }
  trackedAuthCacheKeys.clear();
}
