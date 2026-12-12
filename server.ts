import 'dotenv/config';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { buildSourceCodePdf } from './server/sourcePdf.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

interface FirebaseAppletConfig {
  projectId?: string;
}

function loadFirebaseProjectId(): string {
  try {
    const raw = fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as FirebaseAppletConfig;
    return parsed.projectId || '';
  } catch {
    return '';
  }
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// --- Cryptographic Firebase ID Token Verification ---
interface CertCache {
  certs: Record<string, string>;
  expiresAtMs: number;
}

let certCache: CertCache = { certs: {}, expiresAtMs: 0 };

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < certCache.expiresAtMs && Object.keys(certCache.certs).length > 0) {
    return certCache.certs;
  }

  try {
    const res = await fetch(
      'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
      { signal: AbortSignal.timeout(10000) }
    );
    if (!res.ok) {
      if (Object.keys(certCache.certs).length > 0) {
        return certCache.certs;
      }
      throw new Error('Unable to fetch token verification certificates.');
    }

    const cacheControl = res.headers.get('cache-control') || '';
    const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
    const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
    const certs = (await res.json()) as Record<string, string>;
    certCache = {
      certs,
      expiresAtMs: now + Math.max(60, maxAgeSec) * 1000,
    };
    return certs;
  } catch (err) {
    if (Object.keys(certCache.certs).length > 0) {
      return certCache.certs;
    }
    throw err;
  }
}

interface VerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedUser> {
  const segments = token.split('.');
  if (segments.length !== 3) {
    throw new Error('Malformed authorization token.');
  }
  const [headerB64, payloadB64, sigB64] = segments;
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
    firebase?: {
      sign_in_provider?: string;
    };
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token signature algorithm.');
  }
  if (!FIREBASE_PROJECT_ID || payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('Token audience mismatch.');
  }
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
    throw new Error('Token issuer mismatch.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Session token has expired.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Invalid token issue timestamp.');
  }
  if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) {
    throw new Error('Missing token subject.');
  }
  const isGoogleProvider = payload.firebase?.sign_in_provider === 'google.com';
  if (!payload.email || (payload.email_verified !== true && !isGoogleProvider)) {
    throw new Error('Verified email account is required.');
  }

  const certs = await getFirebasePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Unknown signing key identifier.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const isValid = verifier.verify(certPem, Buffer.from(sigB64, 'base64url'));
  if (!isValid) {
    throw new Error('Invalid token signature.');
  }

  return {
    uid: payload.sub,
    email: payload.email.trim().toLowerCase(),
    emailVerified: true,
  };
}

// --- Server-Side Anti-Abuse, Rate Limiting & Access Shield ---
interface SecurityEvent {
  id: string;
  timestamp: string;
  callerIp: string;
  endpoint: string;
  action:
    | 'BLOCKED_IP'
    | 'RATE_LIMITED'
    | 'UNAUTHORIZED_ACCESS'
    | 'ALLOWLIST_DENIED'
    | 'ORIGIN_MISMATCH'
    | 'DESIGNER_UNLOCK_DENIED'
    | 'EDIT_LOCK_DENIED';
  detail: string;
}

// --- Encrypted Original-Designer Edit Lock (AES-256-GCM + Salted Scrypt) ---
const DEFAULT_DESIGNER_EMAIL = 'theecoop1@gmail.com';
const ENV_DESIGNER_EMAIL = (process.env.ORIGINAL_DESIGNER_EMAIL || '')
  .trim()
  .replace(/^["']|["']$/g, '')
  .toLowerCase();
const AUTHORIZED_DESIGNER_EMAILS = new Set<string>(
  [DEFAULT_DESIGNER_EMAIL, ENV_DESIGNER_EMAIL].filter(Boolean)
);

function isAuthorizedDesignerEmail(email: string | undefined | null): boolean {
  if (!email) return false;
  return AUTHORIZED_DESIGNER_EMAILS.has(email.trim().toLowerCase());
}

const DESIGNER_MASTER_KEY = crypto
  .createHash('sha256')
  .update(process.env.DESIGNER_SESSION_SECRET || crypto.randomBytes(32))
  .digest();
const DESIGNER_AAD = Buffer.from('sentineltrace-designer-v1', 'utf8');

function encryptAesGcm(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', DESIGNER_MASTER_KEY, iv);
  cipher.setAAD(DESIGNER_AAD);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${encrypted.toString('base64url')}.${tag.toString('base64url')}`;
}

function decryptAesGcm(envelope: string): string {
  const parts = envelope.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted payload.');
  }
  const iv = Buffer.from(parts[0], 'base64url');
  const ciphertext = Buffer.from(parts[1], 'base64url');
  const tag = Buffer.from(parts[2], 'base64url');
  if (iv.length !== 12 || tag.length !== 16) {
    throw new Error('Invalid cryptographic frame.');
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', DESIGNER_MASTER_KEY, iv);
  decipher.setAAD(DESIGNER_AAD);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

function hashPasscodeScrypt(code: string): { salt: string; encryptedHash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(code, salt, 64).toString('hex');
  return { salt, encryptedHash: encryptAesGcm(derived) };
}

function verifyPasscodeScrypt(
  inputCode: string,
  record: { salt: string; encryptedHash: string }
): boolean {
  try {
    const expectedHex = decryptAesGcm(record.encryptedHash);
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const actualBuf = crypto.scryptSync(inputCode, record.salt, 64);
    if (expectedBuf.length !== actualBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, actualBuf);
  } catch {
    return false;
  }
}

const ENV_DESIGNER_CODE_RAW = (process.env.DESIGNER_ACCESS_CODE || '')
  .trim()
  .replace(/^["']|["']$/g, '');
const envDesignerRecord = ENV_DESIGNER_CODE_RAW ? hashPasscodeScrypt(ENV_DESIGNER_CODE_RAW) : null;
let claimedDesignerRecord: { salt: string; encryptedHash: string } | null = null;
const designerSessionEpochs = new Map<string, number>();
const designerFailureBuckets = new Map<string, number[]>();

function isDesignerCodeConfigured(): boolean {
  return envDesignerRecord !== null || claimedDesignerRecord !== null;
}

function verifyDesignerPasscode(inputCode: string): boolean {
  const activeRecord = envDesignerRecord ?? claimedDesignerRecord;
  if (!activeRecord) return false;
  return verifyPasscodeScrypt(inputCode, activeRecord);
}

function issueEncryptedDesignerToken(user: VerifiedUser): { token: string; expiresAtMs: number } {
  const expiresAtMs = Date.now() + 8 * 60 * 60 * 1000;
  const epoch = designerSessionEpochs.get(user.uid) ?? 0;
  const payload = JSON.stringify({
    uid: user.uid,
    email: user.email,
    epoch,
    exp: expiresAtMs,
  });
  return {
    token: encryptAesGcm(payload),
    expiresAtMs,
  };
}

function verifyEncryptedDesignerToken(token: string, user: VerifiedUser): boolean {
  if (!token || !isAuthorizedDesignerEmail(user.email)) return false;
  try {
    const raw = decryptAesGcm(token);
    const parsed = JSON.parse(raw) as {
      uid?: string;
      email?: string;
      epoch?: number;
      exp?: number;
    };
    const currentEpoch = designerSessionEpochs.get(user.uid) ?? 0;
    return (
      parsed.uid === user.uid &&
      isAuthorizedDesignerEmail(parsed.email) &&
      parsed.epoch === currentEpoch &&
      typeof parsed.exp === 'number' &&
      parsed.exp > Date.now()
    );
  } catch {
    return false;
  }
}

interface BlockedIpRule {
  ipAddress: string;
  reason: string;
  source: 'Manual' | 'Auto-Throttle' | 'Scam Origin';
  blockedAt: string;
  expiresAtMs: number | null;
  hitCount: number;
}

const rateBuckets = new Map<string, number[]>();
const authFailureBuckets = new Map<string, number[]>();
const blockedCallerIps = new Map<string, BlockedIpRule>();
const securityEvents: SecurityEvent[] = [];

let strictAllowlistEnabled = false;
const allowedAnalystEmails = new Set<string>();

function recordSecurityEvent(
  callerIp: string,
  endpoint: string,
  action: SecurityEvent['action'],
  detail: string
) {
  securityEvents.unshift({
    id: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    callerIp,
    endpoint,
    action,
    detail,
  });
  if (securityEvents.length > 100) {
    securityEvents.length = 100;
  }
}

function getCallerIp(req: Request): string {
  const raw = req.ip || req.socket.remoteAddress || '0.0.0.0';
  return raw.replace(/^::ffff:/, '');
}

function pruneTimestamps(list: number[], windowMs: number, now: number): number[] {
  return list.filter((ts) => now - ts < windowMs);
}

function trackAuthFailure(callerIp: string, endpoint: string) {
  if (callerIp === '127.0.0.1' || callerIp === '::1') return;
  const now = Date.now();
  const recent = pruneTimestamps(authFailureBuckets.get(callerIp) ?? [], 60_000, now);
  recent.push(now);
  authFailureBuckets.set(callerIp, recent);

  if (recent.length >= 12) {
    blockedCallerIps.set(callerIp, {
      ipAddress: callerIp,
      reason: 'Automated probing / repeated unauthorized access attempts',
      source: 'Auto-Throttle',
      blockedAt: new Date().toISOString(),
      expiresAtMs: now + 15 * 60_000,
      hitCount: 1,
    });
    recordSecurityEvent(
      callerIp,
      endpoint,
      'AUTO_QUARANTINE' as unknown as SecurityEvent['action'],
      'Auto-quarantined IP for 15 minutes after repeated failed auth probes.'
    );
  }
}

interface AuthedRequest extends Request {
  verifiedUser?: VerifiedUser;
}

function isOriginAllowed(req: Request): boolean {
  const origin = req.headers.origin;
  if (!origin) return true; // Same-origin/curl/server requests without Origin header
  try {
    const parsedOrigin = new URL(origin);
    const forwardedHost = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host || '';
    const allowedHosts = new Set<string>();
    if (forwardedHost) {
      allowedHosts.add(forwardedHost.split(',')[0].trim().toLowerCase());
    }
    if (req.hostname) {
      allowedHosts.add(req.hostname.toLowerCase());
    }
    if (process.env.APP_URL) {
      try {
        const appHost = new URL(process.env.APP_URL).host.toLowerCase();
        allowedHosts.add(appHost);
        if (appHost.startsWith('ais-dev-')) {
          allowedHosts.add(appHost.replace(/^ais-dev-/, 'ais-pre-'));
        } else if (appHost.startsWith('ais-pre-')) {
          allowedHosts.add(appHost.replace(/^ais-pre-/, 'ais-dev-'));
        }
      } catch {
        // Ignore malformed APP_URL
      }
    }
    if (allowedHosts.size === 0) return true;
    return allowedHosts.has(parsedOrigin.host.toLowerCase());
  } catch {
    return false;
  }
}

function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  next();
}

function apiDefenseMiddleware(req: Request, res: Response, next: NextFunction) {
  res.setHeader('Cache-Control', 'no-store');
  const callerIp = getCallerIp(req);

  if (req.path === '/health') {
    next();
    return;
  }

  // 1. Cross-Origin Guard
  if (!isOriginAllowed(req)) {
    recordSecurityEvent(callerIp, req.originalUrl, 'ORIGIN_MISMATCH', `Rejected cross-origin API request from ${String(req.headers.origin || 'unknown')}`);
    res.status(403).json({ error: 'Cross-origin API access denied by security policy.' });
    return;
  }

  // 2. Scammer / Attacker IP Blocklist Check
  const existingBlock = blockedCallerIps.get(callerIp);
  if (existingBlock) {
    if (existingBlock.expiresAtMs !== null && Date.now() > existingBlock.expiresAtMs) {
      blockedCallerIps.delete(callerIp);
    } else {
      existingBlock.hitCount += 1;
      recordSecurityEvent(callerIp, req.originalUrl, 'BLOCKED_IP', `Blocked access from quarantined IP (${existingBlock.reason}).`);
      res.status(403).json({
        error: 'Access denied: source IP is quarantined by the application security shield.',
      });
      return;
    }
  }

  // 3. Sliding-Window Rate Limiter (Flood / DoS Prevention)
  const now = Date.now();
  const bucketKey = `${callerIp}:${req.path}`;
  const maxPerMinute = req.path === '/analyze-campaign' ? 12 : req.path === '/ip-lookup' ? 30 : 60;
  const recent = pruneTimestamps(rateBuckets.get(bucketKey) ?? [], 60_000, now);

  if (recent.length >= maxPerMinute) {
    recordSecurityEvent(callerIp, req.originalUrl, 'RATE_LIMITED', `Exceeded ${maxPerMinute} req/min flood threshold.`);
    if (recent.length >= maxPerMinute * 2) {
      blockedCallerIps.set(callerIp, {
        ipAddress: callerIp,
        reason: 'Automated request flood / availability attack',
        source: 'Auto-Throttle',
        blockedAt: new Date().toISOString(),
        expiresAtMs: now + 15 * 60_000,
        hitCount: 1,
      });
    }
    res.setHeader('Retry-After', '60');
    res.status(429).json({
      error: 'Rate limit exceeded. Request throttled to protect service availability.',
    });
    return;
  }

  recent.push(now);
  rateBuckets.set(bucketKey, recent);
  next();
}

async function requireVerifiedAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const callerIp = getCallerIp(req);
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    recordSecurityEvent(callerIp, req.originalUrl, 'UNAUTHORIZED_ACCESS', 'Missing Bearer session token.');
    if (req.path !== '/designer/status') {
      trackAuthFailure(callerIp, req.originalUrl);
    }
    res.status(401).json({ error: 'Authentication required. Sign in with a verified Google account.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  try {
    const user = await verifyFirebaseIdToken(token);
    if (strictAllowlistEnabled && !allowedAnalystEmails.has(user.email)) {
      recordSecurityEvent(callerIp, req.originalUrl, 'ALLOWLIST_DENIED', `Rejected non-allowlisted account: ${user.email}`);
      res.status(403).json({
        error: 'Access restricted: your account is not on the authorized analyst allowlist.',
      });
      return;
    }
    req.verifiedUser = user;
    next();
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid authentication token.';
    recordSecurityEvent(callerIp, req.originalUrl, 'UNAUTHORIZED_ACCESS', msg);
    if (req.path !== '/designer/status') {
      trackAuthFailure(callerIp, req.originalUrl);
    }
    res.status(401).json({ error: msg });
  }
}

function requireDesignerEdit(req: AuthedRequest, res: Response, next: NextFunction) {
  const callerIp = getCallerIp(req);
  const user = req.verifiedUser;
  if (!user || !isAuthorizedDesignerEmail(user.email)) {
    recordSecurityEvent(
      callerIp,
      req.originalUrl,
      'EDIT_LOCK_DENIED',
      `Blocked edit attempt by non-designer account (${user?.email ?? 'unknown'}).`
    );
    res.status(403).json({
      error: 'Read-only mode: only the original designer may modify this application.',
    });
    return;
  }

  const headerToken = req.headers['x-designer-token'];
  const token = typeof headerToken === 'string' ? headerToken.trim() : '';
  if (!verifyEncryptedDesignerToken(token, user)) {
    recordSecurityEvent(
      callerIp,
      req.originalUrl,
      'EDIT_LOCK_DENIED',
      'Rejected mutation request while designer edit lock is active.'
    );
    res.status(403).json({
      error: 'Read-only mode: unlock with the encrypted original designer code first.',
    });
    return;
  }

  next();
}

// --- IP Extraction & Geolocation ---
function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 169 && b === 254) return true;
  if (a >= 224) return true;
  return false;
}

function isValidPublicIpv4(ip: string): boolean {
  const exactRegex = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
  return exactRegex.test(ip) && !isPrivateOrReservedIpv4(ip);
}

function extractPublicIps(input: string): string[] {
  const ipv4Regex = /\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b/g;
  const matches = input.match(ipv4Regex) ?? [];
  const unique: string[] = [];
  for (const ip of matches) {
    if (!isPrivateOrReservedIpv4(ip) && !unique.includes(ip)) {
      unique.push(ip);
    }
  }
  return unique;
}

const VERIFIED_AUTOMATED_PTR_SUFFIXES = [
  'sendgrid.net',
  'amazonses.com',
  'twilio.com',
  'mailgun.org',
  'postmarkapp.com',
  'sparkpostmail.com',
  'mandrillapp.com',
  'salesforce.com',
  'google.com',
  '1e100.net',
  'pagerduty.com',
  'zendesk.com',
  '.gov',
  '.edu',
  '.nhs.uk',
];

async function reverseLookupPtr(ip: string): Promise<string | null> {
  try {
    const hostnames = await Promise.race<string[]>([
      dns.reverse(ip),
      new Promise<string[]>((resolve) => setTimeout(() => resolve([]), 2000)),
    ]);
    if (Array.isArray(hostnames) && hostnames.length > 0 && typeof hostnames[0] === 'string') {
      return hostnames[0].toLowerCase().slice(0, 180);
    }
    return null;
  } catch {
    return null;
  }
}

function isVerifiedLegitimatePtr(ptrHostname: string | null): boolean {
  if (!ptrHostname) return false;
  const normalized = ptrHostname.toLowerCase().replace(/\.$/, '');
  return VERIFIED_AUTOMATED_PTR_SUFFIXES.some(
    (suffix) => normalized === suffix || normalized.endsWith(`.${suffix.replace(/^\./, '')}`) || normalized.endsWith(suffix)
  );
}

interface IpLookupResult {
  ipAddress: string;
  locationName: string;
  city: string;
  region: string;
  country: string;
  countryCode: string;
  latitude: number;
  longitude: number;
  asn: string;
  isp: string;
  org: string;
  timezone: string;
  connectionType: string;
  isHostingOrProxy: boolean;
  isLegitimateAutomatedProvider: boolean;
  ptrHostname: string | null;
  actorMode: 'Automated Bot' | 'Live Human Operator' | 'Hybrid Bot-to-Live' | 'Legitimate Automated System';
  shouldBlock: boolean;
  ipAssignmentMethod: string;
  extractedIps: string[];
}

async function lookupIpGeo(
  ip: string,
  extractedIps: string[],
  assignmentMethod: string
): Promise<IpLookupResult> {
  const ptrHostname = await reverseLookupPtr(ip);
  const isLegitimateAutomatedProvider = isVerifiedLegitimatePtr(ptrHostname);

  const hostingKeywords = [
    'digitalocean',
    'amazon',
    'aws',
    'google',
    'microsoft',
    'azure',
    'ovh',
    'hetzner',
    'linode',
    'akamai',
    'vultr',
    'choopa',
    'cloudflare',
    'hosting',
    'datacenter',
    'vps',
    'colo',
    'm247',
    'contabo',
    'server',
    'proxy',
    'vpn',
  ];

  const resolveActorAndConnection = (isHostingOrProxy: boolean) => {
    if (isLegitimateAutomatedProvider) {
      return {
        connectionType: 'Verified Transactional Notification Relay',
        actorMode: 'Legitimate Automated System' as const,
        shouldBlock: false,
      };
    }
    if (isHostingOrProxy) {
      return {
        connectionType: 'Datacenter / VoIP Relay',
        actorMode: 'Automated Bot' as const,
        shouldBlock: true,
      };
    }
    return {
      connectionType: 'Carrier / Broadband',
      actorMode: 'Live Human Operator' as const,
      shouldBlock: false,
    };
  };

  try {
    const res = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(7000),
    });
    if (res.ok) {
      const data = (await res.json()) as Record<string, unknown>;
      if (data.success === true) {
        const conn = (data.connection as Record<string, unknown> | undefined) ?? {};
        const tz = (data.timezone as Record<string, unknown> | undefined) ?? {};
        const isp = String(conn.isp || conn.org || 'Unknown ISP');
        const org = String(conn.org || isp);
        const asnNum = conn.asn ? `AS${String(conn.asn)}` : 'AS0';
        const city = String(data.city || 'Unknown City');
        const region = String(data.region || '');
        const country = String(data.country || 'Unknown');
        const countryCode = String(data.country_code || 'XX');
        const combined = `${isp} ${org} ${String(data.type || '')}`.toLowerCase();
        const isHostingOrProxy = hostingKeywords.some((kw) => combined.includes(kw));
        const modeInfo = resolveActorAndConnection(isHostingOrProxy);

        return {
          ipAddress: String(data.ip || ip),
          locationName: [city, region, countryCode].filter(Boolean).join(', '),
          city,
          region,
          country,
          countryCode,
          latitude: Number(data.latitude ?? 0),
          longitude: Number(data.longitude ?? 0),
          asn: asnNum,
          isp: isp.slice(0, 120),
          org: org.slice(0, 120),
          timezone: String(tz.id || 'UTC'),
          connectionType: modeInfo.connectionType,
          isHostingOrProxy,
          isLegitimateAutomatedProvider,
          ptrHostname,
          actorMode: modeInfo.actorMode,
          shouldBlock: modeInfo.shouldBlock,
          ipAssignmentMethod: ptrHostname ? `${assignmentMethod} + PTR (${ptrHostname})` : assignmentMethod,
          extractedIps,
        };
      }
    }
  } catch {
    // Fall through to secondary provider
  }

  const fallbackRes = await fetch(`https://ipapi.co/${encodeURIComponent(ip)}/json/`, {
    headers: { Accept: 'application/json', 'User-Agent': 'SentinelTrace/1.0' },
    signal: AbortSignal.timeout(7000),
  });
  if (!fallbackRes.ok) {
    throw new Error(`IP geolocation service returned HTTP ${fallbackRes.status}`);
  }
  const fb = (await fallbackRes.json()) as Record<string, unknown>;
  if (fb.error) {
    throw new Error(String(fb.reason || 'IP geolocation lookup failed'));
  }
  const isp = String(fb.org || 'Unknown ISP');
  const city = String(fb.city || 'Unknown City');
  const region = String(fb.region || '');
  const country = String(fb.country_name || 'Unknown');
  const countryCode = String(fb.country_code || 'XX');
  const isHostingOrProxy = hostingKeywords.some((kw) => isp.toLowerCase().includes(kw));
  const modeInfo = resolveActorAndConnection(isHostingOrProxy);

  return {
    ipAddress: String(fb.ip || ip),
    locationName: [city, region, countryCode].filter(Boolean).join(', '),
    city,
    region,
    country,
    countryCode,
    latitude: Number(fb.latitude ?? 0),
    longitude: Number(fb.longitude ?? 0),
    asn: String(fb.asn || 'AS0'),
    isp: isp.slice(0, 120),
    org: isp.slice(0, 120),
    timezone: String(fb.timezone || 'UTC'),
    connectionType: modeInfo.connectionType,
    isHostingOrProxy,
    isLegitimateAutomatedProvider,
    ptrHostname,
    actorMode: modeInfo.actorMode,
    shouldBlock: modeInfo.shouldBlock,
    ipAssignmentMethod: ptrHostname ? `${assignmentMethod} + PTR (${ptrHostname})` : assignmentMethod,
    extractedIps,
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(securityHeadersMiddleware);
  app.use(express.json({ limit: '512kb' }));

  app.use('/api', apiDefenseMiddleware);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // --- Original Designer Edit-Lock Routes (Encrypted AES-256-GCM + Salted Scrypt) ---
  app.get('/api/designer/status', requireVerifiedAuth, (req: AuthedRequest, res) => {
    const user = req.verifiedUser!;
    const headerToken = req.headers['x-designer-token'];
    const token = typeof headerToken === 'string' ? headerToken.trim() : '';
    const unlocked = verifyEncryptedDesignerToken(token, user);

    res.json({
      isOriginalDesigner: isAuthorizedDesignerEmail(user.email),
      verifiedEmail: user.email,
      codeConfigured: isDesignerCodeConfigured(),
      envConfigured: envDesignerRecord !== null,
      unlocked,
      encryptionScheme: 'AES-256-GCM + Salted Scrypt',
    });
  });

  app.post('/api/designer/claim', requireVerifiedAuth, (req: AuthedRequest, res) => {
    const callerIp = getCallerIp(req);
    const user = req.verifiedUser!;
    if (!isAuthorizedDesignerEmail(user.email)) {
      recordSecurityEvent(
        callerIp,
        req.originalUrl,
        'DESIGNER_UNLOCK_DENIED',
        `Rejected passcode claim from non-designer account (${user.email}).`
      );
      res.status(403).json({
        error: 'Only the original designer account can configure the edit passcode.',
      });
      return;
    }

    if (isDesignerCodeConfigured()) {
      res.status(409).json({
        error: 'Designer passcode is already encrypted and locked. Use Unlock instead.',
      });
      return;
    }

    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (code.length < 6 || code.length > 64) {
      res.status(400).json({ error: 'Designer access code must be between 6 and 64 characters.' });
      return;
    }

    claimedDesignerRecord = hashPasscodeScrypt(code);
    const { token, expiresAtMs } = issueEncryptedDesignerToken(user);
    res.json({
      unlocked: true,
      designerToken: token,
      expiresAtMs,
      encryptionScheme: 'AES-256-GCM + Salted Scrypt',
    });
  });

  app.post('/api/designer/unlock', requireVerifiedAuth, (req: AuthedRequest, res) => {
    const callerIp = getCallerIp(req);
    const user = req.verifiedUser!;
    if (!isAuthorizedDesignerEmail(user.email)) {
      recordSecurityEvent(
        callerIp,
        req.originalUrl,
        'DESIGNER_UNLOCK_DENIED',
        `Rejected unlock attempt by non-designer account (${user.email}).`
      );
      res.status(403).json({
        error: 'Read-only mode: only the original designer can unlock edit mode.',
      });
      return;
    }

    if (!isDesignerCodeConfigured()) {
      res.status(400).json({
        error: 'Designer access code has not been configured yet.',
      });
      return;
    }

    const now = Date.now();
    const failKey = `${callerIp}:${user.uid}`;
    const recentFailures = pruneTimestamps(designerFailureBuckets.get(failKey) ?? [], 15 * 60_000, now);
    if (recentFailures.length >= 5) {
      recordSecurityEvent(
        callerIp,
        req.originalUrl,
        'DESIGNER_UNLOCK_DENIED',
        'Designer unlock temporarily throttled after 5 incorrect attempts.'
      );
      res.status(429).json({
        error: 'Too many incorrect code attempts. Try again in 15 minutes.',
      });
      return;
    }

    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (!code || !verifyDesignerPasscode(code)) {
      recentFailures.push(now);
      designerFailureBuckets.set(failKey, recentFailures);
      recordSecurityEvent(
        callerIp,
        req.originalUrl,
        'DESIGNER_UNLOCK_DENIED',
        'Invalid original designer passcode submitted.'
      );
      res.status(401).json({ error: 'Invalid designer access code.' });
      return;
    }

    designerFailureBuckets.delete(failKey);
    const { token, expiresAtMs } = issueEncryptedDesignerToken(user);
    res.json({
      unlocked: true,
      designerToken: token,
      expiresAtMs,
      encryptionScheme: 'AES-256-GCM + Salted Scrypt',
    });
  });

  app.post('/api/designer/lock', requireVerifiedAuth, (req: AuthedRequest, res) => {
    const user = req.verifiedUser!;
    const current = designerSessionEpochs.get(user.uid) ?? 0;
    designerSessionEpochs.set(user.uid, current + 1);
    res.json({ unlocked: false });
  });

  function issuePdfDownloadTicket(user: VerifiedUser): { ticket: string; expiresAtMs: number } {
    const expiresAtMs = Date.now() + 5 * 60 * 1000;
    const epoch = designerSessionEpochs.get(user.uid) ?? 0;
    const payload = JSON.stringify({
      purpose: 'source-pdf',
      uid: user.uid,
      email: user.email,
      epoch,
      exp: expiresAtMs,
    });
    return {
      ticket: encryptAesGcm(payload),
      expiresAtMs,
    };
  }

  function verifyPdfDownloadTicket(ticket: string): boolean {
    if (!ticket) return false;
    try {
      const raw = decryptAesGcm(ticket);
      const parsed = JSON.parse(raw) as {
        purpose?: string;
        uid?: string;
        email?: string;
        epoch?: number;
        exp?: number;
      };
      if (parsed.purpose !== 'source-pdf' || !parsed.uid) return false;
      const currentEpoch = designerSessionEpochs.get(parsed.uid) ?? 0;
      return (
        isAuthorizedDesignerEmail(parsed.email) &&
        parsed.epoch === currentEpoch &&
        typeof parsed.exp === 'number' &&
        parsed.exp > Date.now()
      );
    } catch {
      return false;
    }
  }

  app.post('/api/designer/source-pdf-ticket', requireVerifiedAuth, requireDesignerEdit, (req: AuthedRequest, res) => {
    const user = req.verifiedUser!;
    const { ticket, expiresAtMs } = issuePdfDownloadTicket(user);
    const encoded = encodeURIComponent(ticket);
    res.json({
      ticket,
      expiresAtMs,
      downloadUrl: `/api/designer/source-pdf?ticket=${encoded}`,
      inlineUrl: `/api/designer/source-pdf?ticket=${encoded}&inline=1`,
    });
  });

  app.get('/api/designer/source-pdf', async (req: AuthedRequest, res, next) => {
    const ticket = typeof req.query.ticket === 'string' ? req.query.ticket.trim() : '';
    if (ticket) {
      if (!verifyPdfDownloadTicket(ticket)) {
        res.status(403).json({
          error: 'Download link expired or locked. Unlock original designer edit mode and try again.',
        });
        return;
      }
      next();
      return;
    }

    await requireVerifiedAuth(req, res, () => {
      requireDesignerEdit(req, res, next);
    });
  }, (req: AuthedRequest, res) => {
    try {
      const { pdfBuffer, fileCount, pageCount } = buildSourceCodePdf(__dirname);
      const isInline = req.query.inline === '1';
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `${isInline ? 'inline' : 'attachment'}; filename="sentineltrace-source-code.pdf"`
      );
      res.setHeader('X-Source-Files', String(fileCount));
      res.setHeader('X-Source-Pages', String(pageCount));
      res.send(pdfBuffer);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to generate source code PDF.';
      res.status(500).json({ error: msg });
    }
  });

  // --- Security Shield Management & Telemetry Routes (Authenticated) ---
  app.get('/api/security/status', requireVerifiedAuth, (req: AuthedRequest, res) => {
    const now = Date.now();
    for (const [ip, rule] of blockedCallerIps.entries()) {
      if (rule.expiresAtMs !== null && now > rule.expiresAtMs) {
        blockedCallerIps.delete(ip);
      }
    }

    res.json({
      callerIp: getCallerIp(req),
      verifiedEmail: req.verifiedUser?.email ?? '',
      authEnforcement: true,
      rateLimitActive: true,
      ssrfGuardActive: true,
      originGuardActive: true,
      strictAllowlistEnabled,
      allowedEmails: Array.from(allowedAnalystEmails),
      blockedIps: Array.from(blockedCallerIps.values()),
      recentEvents: securityEvents.slice(0, 40),
    });
  });

  app.post('/api/security/blocklist', requireVerifiedAuth, requireDesignerEdit, (req: AuthedRequest, res) => {
    const ipAddress = typeof req.body?.ipAddress === 'string' ? req.body.ipAddress.trim() : '';
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 200) : 'Blocked scammer IP';
    const sourceRaw = req.body?.source;
    const source: BlockedIpRule['source'] =
      sourceRaw === 'Scam Origin' || sourceRaw === 'Auto-Throttle' ? sourceRaw : 'Manual';

    if (!isValidPublicIpv4(ipAddress)) {
      res.status(400).json({ error: 'Provide a valid public IPv4 address to block.' });
      return;
    }

    const callerIp = getCallerIp(req);
    if (ipAddress === callerIp) {
      res.status(400).json({ error: 'Cannot block your own active session IP address.' });
      return;
    }

    const rule: BlockedIpRule = {
      ipAddress,
      reason: reason || 'Blocked scammer IP',
      source,
      blockedAt: new Date().toISOString(),
      expiresAtMs: null,
      hitCount: 0,
    };
    blockedCallerIps.set(ipAddress, rule);
    res.json({ ok: true, rule });
  });

  app.delete('/api/security/blocklist/:ip', requireVerifiedAuth, requireDesignerEdit, (req: AuthedRequest, res) => {
    const ip = typeof req.params.ip === 'string' ? req.params.ip.trim() : '';
    blockedCallerIps.delete(ip);
    res.json({ ok: true });
  });

  app.post('/api/security/sync-blocks', requireVerifiedAuth, requireDesignerEdit, (req: AuthedRequest, res) => {
    const items = Array.isArray(req.body?.blocks) ? req.body.blocks : [];
    const callerIp = getCallerIp(req);
    for (const item of items.slice(0, 100)) {
      const ip = typeof item?.ipAddress === 'string' ? item.ipAddress.trim() : '';
      const status = item?.status;
      if (!isValidPublicIpv4(ip) || ip === callerIp) continue;
      if (status === 'Blocked' && !blockedCallerIps.has(ip)) {
        blockedCallerIps.set(ip, {
          ipAddress: ip,
          reason: typeof item?.reason === 'string' ? item.reason.slice(0, 200) : 'Synced block rule',
          source: item?.source === 'Scam Origin' ? 'Scam Origin' : 'Manual',
          blockedAt: new Date().toISOString(),
          expiresAtMs: null,
          hitCount: 0,
        });
      } else if (status === 'Released') {
        blockedCallerIps.delete(ip);
      }
    }
    res.json({ ok: true, count: blockedCallerIps.size });
  });

  app.post('/api/security/allowlist', requireVerifiedAuth, requireDesignerEdit, (req: AuthedRequest, res) => {
    const callerEmail = req.verifiedUser?.email;
    if (!callerEmail) {
      res.status(401).json({ error: 'Verified analyst email required.' });
      return;
    }

    const enabled = Boolean(req.body?.strictAllowlistEnabled);
    const incomingEmails = Array.isArray(req.body?.allowedEmails) ? req.body.allowedEmails : [];

    allowedAnalystEmails.clear();
    // Always preserve current authenticated analyst so they cannot lock themselves out
    allowedAnalystEmails.add(callerEmail);
    for (const rawEmail of incomingEmails.slice(0, 25)) {
      if (typeof rawEmail === 'string') {
        const cleaned = rawEmail.trim().toLowerCase();
        if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
          allowedAnalystEmails.add(cleaned);
        }
      }
    }
    strictAllowlistEnabled = enabled;

    res.json({
      strictAllowlistEnabled,
      allowedEmails: Array.from(allowedAnalystEmails),
    });
  });

  // --- Protected Intelligence Endpoints (Authenticated & Verified) ---
  app.post('/api/ip-lookup', requireVerifiedAuth, async (req: AuthedRequest, res) => {
    try {
      const rawInput = typeof req.body?.ipOrHeader === 'string' ? req.body.ipOrHeader.trim().slice(0, 16000) : '';
      if (!rawInput) {
        res.status(400).json({ error: 'Provide an IPv4 address or raw message header text to trace.' });
        return;
      }

      const extractedIps = extractPublicIps(rawInput);
      if (extractedIps.length === 0) {
        res.status(400).json({
          error: 'No valid public IPv4 address found. Private/loopback ranges (10.x, 192.168.x, 127.x) cannot be geolocated externally.',
        });
        return;
      }

      const requestedTarget = typeof req.body?.targetIp === 'string' ? req.body.targetIp.trim() : '';
      const targetIp =
        requestedTarget && extractedIps.includes(requestedTarget)
          ? requestedTarget
          : extractedIps[extractedIps.length - 1];

      const isMultiHopHeader = /received:|x-originating-ip/i.test(rawInput) || extractedIps.length > 1;
      const assignmentMethod = isMultiHopHeader
        ? 'Multi-Hop Header Extraction + ASN/Geo Fingerprinting'
        : 'Direct Public IPv4 Geo-ASN Infrastructure Lookup';

      const result = await lookupIpGeo(targetIp, extractedIps, assignmentMethod);
      res.json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to trace IP address.';
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/analyze-campaign', requireVerifiedAuth, async (req: AuthedRequest, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error: 'GEMINI_API_KEY is not configured. Please verify your API key in Settings > Secrets.',
        });
        return;
      }

      const rawMessages = Array.isArray(req.body?.messages) ? req.body.messages : [];
      const messages = rawMessages
        .map((m: unknown) => (typeof m === 'string' ? m.trim().slice(0, 1200) : ''))
        .filter((m: string) => m.length > 0)
        .slice(0, 50);

      if (messages.length === 0) {
        res.status(400).json({ error: 'Provide at least one outbound message sample to analyze.' });
        return;
      }

      const originIp = typeof req.body?.originIp === 'string' ? req.body.originIp.trim().slice(0, 64) : 'Unspecified';
      const originLocation = typeof req.body?.originLocation === 'string' ? req.body.originLocation.trim().slice(0, 120) : 'Unspecified';
      const originConnectionType = typeof req.body?.connectionType === 'string' ? req.body.connectionType.trim().slice(0, 80) : 'Unspecified';
      const ptrHostname = typeof req.body?.ptrHostname === 'string' ? req.body.ptrHostname.trim().slice(0, 180) : 'None resolved';
      const channel = typeof req.body?.channel === 'string' ? req.body.channel.trim().slice(0, 32) : 'Mixed';

      const prompt = [
        `Analyze the following batch of ${messages.length} outbound messages originating from a single tracked location/IP.`,
        `Assigned Origin IP: ${originIp}`,
        `Origin Location: ${originLocation}`,
        `Network Infrastructure Type: ${originConnectionType}`,
        `Reverse DNS PTR Hostname: ${ptrHostname}`,
        `Messaging Channel: ${channel}`,
        '',
        'Determine:',
        '1. Whether these messages represent a coordinated fraud/scam campaign, phishing, suspicious mass solicitation, or a LEGITIMATE AUTOMATED SYSTEM / legitimate outreach.',
        '2. CRITICAL SAFE-AUTOMATION RULE: Automated repetition alone is NOT fraud. If the messages are benign transactional or opt-in notifications (e.g., clinic/medical appointment reminders, verified shipping/bank/2FA alerts with Reply C / Reply STOP opt-out, official callback phone numbers, zero phishing lookalike links, zero credential harvesting, and zero unsolicited payment/crypto requests), classify verdict as "Legitimate", actorMode as "Legitimate Automated System", shouldBlock as false, blockDecision as "Do Not Block", and riskScore <= 20.',
        '3. Otherwise classify actorMode as "Automated Bot", "Live Human Operator", or "Hybrid Bot-to-Live" based on template slot substitution, cadence uniformity, and infrastructure type.',
        '4. Assign the originating IP address and explicitly note the delivery method used by the sender (e.g., Opt-In Clinic Reminder Gateway, Verified Transactional SMS API, SMPP Bulk SMS Gateway, SIP/VoIP Auto-Dialer, Telegram Bot API, Manual Operator Session) AND the forensic detection method used to classify it.',
        '5. The repeated conversational script/template across the messages, replacing per-recipient dynamic tokens with placeholders like [NAME], [URL], [PHONE], [AMOUNT], or [WALLET].',
        '6. Concrete indicators of compromise (URLs, domains, phone numbers, crypto wallets, payment handles), bot/live behavioral indicators, and any legitimacy signals.',
        '7. A plain-language protective advisory (for legitimate systems, explicitly state "Do Not Block — verified legitimate automated notification system").',
        '',
        'Messages:',
        ...messages.map((m: string, idx: number) => `${idx + 1}. ${m}`),
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'You are a senior Trust & Safety fraud analyst specializing in mass-messaging scam detection, distinguishing malicious bots from legitimate automated notification systems, pig-butchering script clustering, and victim protection. Never recommend blocking a legitimate automated notification system.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              verdict: {
                type: Type.STRING,
                enum: ['Confirmed Scam', 'High-Risk Phishing', 'Suspicious Mass', 'Legitimate'],
              },
              riskScore: {
                type: Type.INTEGER,
                description: 'Fraud/scam risk score from 0 to 100 based on template repetition and social engineering indicators.',
              },
              scamType: {
                type: Type.STRING,
                description: 'Short category like Investment / Pig Butchering, Delivery Smishing, Bank OTP Phishing, Task / Job Scam, Impersonation, or Legitimate Automated Notifications.',
              },
              clusterName: {
                type: Type.STRING,
                description: 'Concise descriptive name for this repeated conversation script cluster.',
              },
              canonicalTemplate: {
                type: Type.STRING,
                description: 'Canonical repeated message template with [VARIABLE] placeholders for swapped tokens.',
              },
              similarityPct: {
                type: Type.INTEGER,
                description: 'Estimated structural/lexical similarity percentage (0-100) across the message batch.',
              },
              conversationStage: {
                type: Type.STRING,
                enum: ['Initial Hook', 'Trust & Rapport', 'Urgency Escalation', 'Payment / Credential Trap'],
              },
              actorMode: {
                type: Type.STRING,
                enum: [
                  'Automated Bot',
                  'Live Human Operator',
                  'Hybrid Bot-to-Live',
                  'Legitimate Automated System',
                ],
                description:
                  'Classification of whether the transaction is executed by a malicious automated bot, a live human operator, a hybrid bot-to-live handoff, or a legitimate automated notification system.',
              },
              shouldBlock: {
                type: Type.BOOLEAN,
                description: 'False when the sender is a legitimate automated system or benign outreach; true for confirmed scam or high-risk phishing.',
              },
              blockDecision: {
                type: Type.STRING,
                enum: ['Block & Warn', 'Review Required', 'Do Not Block'],
                description: 'Explicit mitigation policy decision: Do Not Block for legitimate automated systems.',
              },
              legitimacySignals: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Signals supporting legitimacy (e.g., opt-out keyword Reply STOP/C, no credential/payment ask, official callback number).',
              },
              assignedIp: {
                type: Type.STRING,
                description: 'The IPv4 address assigned to this transaction origin.',
              },
              deliveryMethod: {
                type: Type.STRING,
                description: 'Specific transmission method used by the sender (e.g., Opt-In Clinic Reminder Gateway, SMPP Bulk SMS Gateway, SIP/VoIP Auto-Dialer, Telegram Bot API, Manual Operator Session).',
              },
              detectionMethod: {
                type: Type.STRING,
                description: 'Forensic method used to determine Live vs. Bot vs. Legitimate Automated System and assign the IP.',
              },
              botIndicators: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Up to 6 concrete signals proving whether this is Automated Bot, Live Human Operator, Hybrid, or Legitimate Automated System.',
              },
              iocs: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Up to 10 extracted URLs, domains, phone numbers, handles, or crypto addresses.',
              },
              psychologicalTriggers: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Detected manipulation tactics such as Artificial Urgency, Wrong-Number Rapport, Fake Authority, or Guaranteed Returns.',
              },
              explanation: {
                type: Type.STRING,
                description: 'Concise forensic rationale explaining why the campaign was classified this way.',
              },
              protectionAdvisory: {
                type: Type.STRING,
                description: 'Clear protective warning and mitigation advice, or Do Not Block guidance for legitimate systems.',
              },
            },
            required: [
              'verdict',
              'riskScore',
              'scamType',
              'clusterName',
              'canonicalTemplate',
              'similarityPct',
              'conversationStage',
              'actorMode',
              'shouldBlock',
              'blockDecision',
              'legitimacySignals',
              'assignedIp',
              'deliveryMethod',
              'detectionMethod',
              'botIndicators',
              'iocs',
              'psychologicalTriggers',
              'explanation',
              'protectionAdvisory',
            ],
          },
        },
      });

      const rawText = response.text;
      if (!rawText) {
        res.status(502).json({ error: 'Analysis model returned an empty response.' });
        return;
      }

      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      // Enforce deterministic Do-Not-Block policy for Legitimate / Legitimate Automated System verdicts
      if (parsed.verdict === 'Legitimate' || parsed.actorMode === 'Legitimate Automated System') {
        parsed.verdict = 'Legitimate';
        parsed.actorMode = 'Legitimate Automated System';
        parsed.shouldBlock = false;
        parsed.blockDecision = 'Do Not Block';
      } else if (parsed.verdict === 'Confirmed Scam' || parsed.verdict === 'High-Risk Phishing') {
        parsed.shouldBlock = true;
        parsed.blockDecision = 'Block & Warn';
      }
      res.json(parsed);
    } catch (error) {
      const status =
        typeof (error as { status?: number })?.status === 'number'
          ? (error as { status: number }).status
          : 500;
      const message = error instanceof Error ? error.message : 'Failed to analyze message campaign.';
      res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
    }
  });

  app.post('/api/intelligence-report', requireVerifiedAuth, async (req: AuthedRequest, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error: 'GEMINI_API_KEY is not configured. Please verify your API key in Settings > Secrets.',
        });
        return;
      }

      const scopeLabel = typeof req.body?.scopeLabel === 'string' ? req.body.scopeLabel.slice(0, 140) : 'Full Workspace';
      const originsInput = Array.isArray(req.body?.origins) ? req.body.origins.slice(0, 25) : [];
      const clustersInput = Array.isArray(req.body?.clusters) ? req.body.clusters.slice(0, 25) : [];
      const alertsInput = Array.isArray(req.body?.alerts) ? req.body.alerts.slice(0, 25) : [];
      const blockedIpsCount = Number(req.body?.blockedIpsCount ?? 0);

      if (originsInput.length === 0) {
        res.status(400).json({ error: 'At least one tracked origin is required to synthesize an executive report.' });
        return;
      }

      const compactOrigins = originsInput.map((o: Record<string, unknown>) => ({
        label: String(o.label ?? '').slice(0, 100),
        ip: String(o.ipAddress ?? '').slice(0, 64),
        location: String(o.locationName ?? '').slice(0, 100),
        asn: String(o.asn ?? '').slice(0, 40),
        isp: String(o.isp ?? '').slice(0, 80),
        actorMode: String(o.actorMode ?? ''),
        method: String(o.transactionMethod ?? '').slice(0, 120),
        recipientsReached: Number(o.recipientsReached ?? 0),
        riskScore: Number(o.riskScore ?? 0),
        verdict: String(o.verdict ?? ''),
        status: String(o.status ?? ''),
        iocs: Array.isArray(o.iocs) ? o.iocs.slice(0, 5) : [],
      }));

      const compactClusters = clustersInput.map((c: Record<string, unknown>) => ({
        name: String(c.clusterName ?? '').slice(0, 100),
        stage: String(c.conversationStage ?? ''),
        similarity: Number(c.similarityScore ?? 0),
        recipients: Number(c.uniqueRecipients ?? 0),
      }));

      const verifiedSafeCount = compactOrigins.filter(
        (o: { status: string; actorMode: string }) =>
          o.status === 'Verified Safe' || o.actorMode === 'Legitimate Automated System'
      ).length;

      const prompt = [
        `Generate a formal Trust & Safety Threat Intelligence Report briefing for scope: ${scopeLabel}.`,
        `Active mitigation alerts: ${alertsInput.length}, Active ingress IP blocks: ${blockedIpsCount}, Verified Safe / Legitimate Automated Systems (Do Not Block): ${verifiedSafeCount}.`,
        '',
        'Origins Data:',
        JSON.stringify(compactOrigins),
        '',
        'Script Clusters Data:',
        JSON.stringify(compactClusters),
        '',
        'Synthesize:',
        '1. executiveSummary: Concise 2-3 sentence operational overview covering total exposure, dominant scam vectors, verified legitimate automated systems excluded from blocking, and protection posture.',
        '2. attributionAssessment: Assessment of Live vs. Bot vs. Legitimate Automated System operations, hosting/VoIP infrastructure patterns, and assigned IP origins.',
        '3. crossOriginPatterns: Up to 5 concrete correlations across scripts, infrastructure ASNs, or IOCs.',
        '4. recommendedActions: Up to 5 prioritized takedown, carrier escalation, and victim protection actions (explicitly do NOT recommend blocking any origin marked Verified Safe or Legitimate Automated System).',
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'You are a principal cyber-fraud intelligence analyst writing a concise, factual threat briefing grounded strictly in the provided telemetry.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              executiveSummary: { type: Type.STRING },
              attributionAssessment: { type: Type.STRING },
              crossOriginPatterns: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              recommendedActions: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: [
              'executiveSummary',
              'attributionAssessment',
              'crossOriginPatterns',
              'recommendedActions',
            ],
          },
        },
      });

      const rawText = response.text;
      if (!rawText) {
        res.status(502).json({ error: 'Report synthesis returned an empty response.' });
        return;
      }

      res.json(JSON.parse(rawText));
    } catch (error) {
      const status =
        typeof (error as { status?: number })?.status === 'number'
          ? (error as { status: number }).status
          : 500;
      const message = error instanceof Error ? error.message : 'Failed to synthesize intelligence report.';
      res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
    }
  });

  app.post('/api/recipient-warning', requireVerifiedAuth, requireDesignerEdit, async (req: AuthedRequest, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error: 'GEMINI_API_KEY is not configured. Please verify your API key in Settings > Secrets.',
        });
        return;
      }

      const originsInput = Array.isArray(req.body?.origins) ? req.body.origins.slice(0, 15) : [];
      if (originsInput.length === 0) {
        res.status(400).json({ error: 'Select at least one bot scam or phishing origin to draft a recipient alert.' });
        return;
      }

      const compact = originsInput.map((o: Record<string, unknown>) => ({
        label: String(o.label ?? '').slice(0, 100),
        ip: String(o.ipAddress ?? '').slice(0, 64),
        channel: String(o.channel ?? 'Mixed').slice(0, 32),
        scamType: String(o.scamType ?? '').slice(0, 80),
        verdict: String(o.verdict ?? '').slice(0, 40),
        actorMode: String(o.actorMode ?? '').slice(0, 40),
        repeatedScript: String(o.repeatedScript ?? '').slice(0, 300),
        iocs: Array.isArray(o.iocs) ? o.iocs.slice(0, 4) : [],
      }));

      const prompt = [
        'Draft a clear, plain-language protective alert to send directly to people who received automated bot scam or phishing messages from the following tracked origins.',
        'The alert MUST clearly explain WHY recipients must NOT reply (e.g., replying confirms an active number to the bot, escalates hybrid bot threads to live scammers, or exposes OTP codes/passwords/payment details on phishing traps) and what safe actions to take instead.',
        'Keep alertMessage concise (<= 750 characters) so it works across SMS, WhatsApp, and email alerts.',
        '',
        'Bot Scam & Phishing Origins:',
        JSON.stringify(compact),
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'You are a Trust & Safety consumer protection specialist writing urgent, calm, easy-to-follow security alerts for everyday people targeted by bot scams and phishing.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              alertTitle: {
                type: Type.STRING,
                description: 'Short urgent alert headline (max 90 chars).',
              },
              alertMessage: {
                type: Type.STRING,
                description: 'Ready-to-send recipient warning message (max 750 chars) stating what happened and why not to reply.',
              },
              whyNotReplyReasons: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '3 to 4 concise bullet reasons explaining why replying puts the recipient at risk.',
              },
              recommendedSafeSteps: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '2 to 3 immediate safe actions for recipients (e.g., block sender, do not click links, verify via official site).',
              },
            },
            required: ['alertTitle', 'alertMessage', 'whyNotReplyReasons', 'recommendedSafeSteps'],
          },
        },
      });

      const rawText = response.text;
      if (!rawText) {
        res.status(502).json({ error: 'Warning generator returned an empty response.' });
        return;
      }
      res.json(JSON.parse(rawText));
    } catch (error) {
      const status =
        typeof (error as { status?: number })?.status === 'number'
          ? (error as { status: number }).status
          : 500;
      const message = error instanceof Error ? error.message : 'Failed to generate recipient warning.';
      res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) {
          next();
          return;
        }
        const patchedCode = result.code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR WebSocket disabled */'
          )
          .replace(
            'else throw new SendBeforeConnectError("send was called before connect");',
            'else return;'
          )
          .replace(
            'else throw new SendBeforeConnectError("invoke was called before connect");',
            'else return;'
          );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.send(patchedCode);
      } catch {
        next();
      }
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SentinelTrace server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
