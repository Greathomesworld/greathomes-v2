import dns from 'node:dns';
import fs from 'node:fs';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import tls from 'node:tls';
import {
  getStorageProvider,
  type StorageProvider,
} from '@/src/domain/media/storage/storageProvider';
import {
  getActiveMediaPublicBaseUrl,
  TARGET_CUSTOM_MEDIA_DOMAIN,
  VERIFIED_R2_PUBLIC_BASE_URL,
} from '@/src/lib/mediaUtils';
import {
  assertServerOnlyImagePipeline,
  IMAGE_RETRIEVAL_TIMEOUT_MS,
  MAX_INPUT_IMAGE_BYTES,
  PortfolioImageError,
  redactImageUrlForDiagnostics,
} from './portfolioImagePolicy';

export type ResolvedImageSourceType = 'r2_storage' | 'local_uploads' | 'remote_https';

export interface ResolvedImageBytes {
  readonly buffer: Buffer;
  readonly sourceType: ResolvedImageSourceType;
  readonly byteLength: number;
  readonly contentType?: string;
  readonly resolvedKey?: string;
  readonly pinnedIp?: string;
}

export interface DnsResolvedAddresses {
  readonly ipv4: readonly string[];
  readonly ipv6: readonly string[];
}

export type PortfolioImageDnsResolver = (hostname: string) => Promise<DnsResolvedAddresses>;

export type PortfolioImageHttpsRequestFn = (
  options: https.RequestOptions,
  callback: (res: import('node:http').IncomingMessage) => void
) => import('node:http').ClientRequest;

export interface PortfolioImageSourceResolverOptions {
  readonly storageProvider?: StorageProvider;
  readonly uploadsBaseDir?: string;
  readonly allowedRemoteHosts?: readonly string[];
  readonly retrievalTimeoutMs?: number;
  readonly maxInputBytes?: number;
  readonly dnsResolver?: PortfolioImageDnsResolver;
  /**
   * Optional transport override strictly for automated testing of pinned-IP and
   * TLS verification behavior. Production code always uses Node's `https.request`.
   */
  readonly httpsRequestImpl?: PortfolioImageHttpsRequestFn;
  /**
   * Controls whether verified R2 public URLs may fall back to hardened remote HTTPS
   * if the active storage provider is local (e.g. dev/preview without S3_* env vars).
   * When `storageProvider.name === 's3'`, R2 reads strictly use `storageProvider.read(key)`.
   */
  readonly allowRemoteFallbackWhenLocalStorageMisses?: boolean;
}

const EXACT_FIRST_PARTY_R2_HOSTS = new Set<string>([
  'pub-8e680bcad96e4b29adac1756755a344b.r2.dev',
  'media.greathomes.co.in',
]);

const DEFAULT_EXACT_ALLOWED_REMOTE_HOSTS: readonly string[] = [
  'pub-8e680bcad96e4b29adac1756755a344b.r2.dev',
  'media.greathomes.co.in',
  'www.greathomes.co.in',
  'greathomes.co.in',
];

function extractExactHostnameFromEnvUrl(raw: string | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (!host || host.includes('*') || isIpLiteralHostname(host)) return null;
    return host;
  } catch {
    return null;
  }
}

export function getAllowedFirstPartyRemoteHosts(
  explicitAllowedHosts?: readonly string[],
  env: NodeJS.ProcessEnv = process.env
): Set<string> {
  if (explicitAllowedHosts) {
    const set = new Set<string>();
    for (const raw of explicitAllowedHosts) {
      const host = raw.trim().toLowerCase();
      if (host && !host.includes('*') && !isIpLiteralHostname(host)) {
        set.add(host);
      }
    }
    return set;
  }

  const hosts = new Set<string>(DEFAULT_EXACT_ALLOWED_REMOTE_HOSTS);
  for (const candidate of [
    VERIFIED_R2_PUBLIC_BASE_URL,
    TARGET_CUSTOM_MEDIA_DOMAIN,
    getActiveMediaPublicBaseUrl(),
    env.MEDIA_PUBLIC_BASE_URL,
    env.S3_PUBLIC_URL,
    env.NEXT_PUBLIC_MEDIA_BASE_URL,
  ]) {
    const host = extractExactHostnameFromEnvUrl(candidate);
    if (host) hosts.add(host);
  }
  return hosts;
}

/**
 * Detects standard IPv4/IPv6 literals AND obfuscated numeric/octal/hex IPv4 literals
 * (e.g., `2130706433`, `0x7f000001`, `0177.0.0.1`, `[::1]`).
 */
export function isIpLiteralHostname(rawHostname: string): boolean {
  if (!rawHostname || typeof rawHostname !== 'string') return true;
  const cleaned = rawHostname.trim().replace(/^\[|\]$/g, '').toLowerCase();
  if (!cleaned) return true;

  if (net.isIP(cleaned) !== 0) {
    return true;
  }

  // Single integer / hex / octal IPv4 form (e.g. 2130706433 or 0x7f000001)
  if (/^(?:0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(cleaned)) {
    return true;
  }

  // Multi-part dotted numeric/hex/octal IPv4 form (e.g. 0177.0.0.1 or 127.1)
  const parts = cleaned.split('.');
  if (
    parts.length >= 2 &&
    parts.length <= 4 &&
    parts.every((p) => /^(?:0x[0-9a-f]+|0[0-7]*|\d+)$/i.test(p))
  ) {
    return true;
  }

  // Contains colon (IPv6 fragment)
  if (cleaned.includes(':')) {
    return true;
  }

  return false;
}

function parseIpv4ToUint32(ip: string): number | null {
  if (net.isIPv4(ip) === false) return null;
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  return (((parts[0] << 24) >>> 0) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function isIpv4InCidr(ipUint32: number, baseIp: string, prefixBits: number): boolean {
  const baseUint32 = parseIpv4ToUint32(baseIp);
  if (baseUint32 === null) return false;
  const mask = prefixBits === 0 ? 0 : (~((1 << (32 - prefixBits)) - 1)) >>> 0;
  return (ipUint32 & mask) === (baseUint32 & mask);
}

/**
 * Returns true if an IPv4 address belongs to any private, loopback, link-local,
 * CGNAT, multicast, reserved, documentation, benchmarking, or metadata range.
 */
export function isBlockedIpv4Address(ip: string): boolean {
  const uint32 = parseIpv4ToUint32(ip);
  if (uint32 === null) return true;

  const blockedCidrs: ReadonlyArray<readonly [string, number]> = [
    ['0.0.0.0', 8],       // Current network / unspecified
    ['10.0.0.0', 8],      // RFC 1918 Private
    ['100.64.0.0', 10],   // RFC 6598 CGNAT
    ['127.0.0.0', 8],     // Loopback
    ['169.254.0.0', 16],  // Link-local & cloud metadata (169.254.169.254)
    ['172.16.0.0', 12],   // RFC 1918 Private
    ['192.0.0.0', 24],    // IETF Protocol Assignments
    ['192.0.2.0', 24],    // TEST-NET-1
    ['192.88.99.0', 24],  // 6to4 Relay Anycast
    ['192.168.0.0', 16],  // RFC 1918 Private
    ['198.18.0.0', 15],   // Benchmarking
    ['198.51.100.0', 24], // TEST-NET-2
    ['203.0.113.0', 24],  // TEST-NET-3
    ['224.0.0.0', 4],     // Multicast
    ['240.0.0.0', 4],     // Reserved + Limited Broadcast 255.255.255.255
  ];

  return blockedCidrs.some(([base, bits]) => isIpv4InCidr(uint32, base, bits));
}

function expandIpv6ToHextets(rawIp: string): number[] | null {
  const cleaned = rawIp.trim().replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();
  if (!net.isIPv6(cleaned)) return null;

  // Handle IPv4-embedded suffix (e.g. ::ffff:127.0.0.1)
  let normalized = cleaned;
  const lastColon = cleaned.lastIndexOf(':');
  const tail = cleaned.slice(lastColon + 1);
  if (tail.includes('.')) {
    const ipv4Num = parseIpv4ToUint32(tail);
    if (ipv4Num === null) return null;
    const hi = ((ipv4Num >>> 16) & 0xffff).toString(16);
    const lo = (ipv4Num & 0xffff).toString(16);
    normalized = `${cleaned.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const doubleColonParts = normalized.split('::');
  if (doubleColonParts.length > 2) return null;

  let groups: string[];
  if (doubleColonParts.length === 2) {
    const left = doubleColonParts[0] ? doubleColonParts[0].split(':') : [];
    const right = doubleColonParts[1] ? doubleColonParts[1].split(':') : [];
    const missing = 8 - (left.length + right.length);
    if (missing < 0) return null;
    groups = [...left, ...Array<string>(missing).fill('0'), ...right];
  } else {
    groups = normalized.split(':');
  }

  if (groups.length !== 8) return null;
  const hextets: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/i.test(g)) return null;
    hextets.push(parseInt(g, 16));
  }
  return hextets;
}

/**
 * Returns true if an IPv6 address belongs to any unspecified, loopback, ULA private,
 * link-local, site-local, multicast, NAT64, documentation, Teredo, 6to4, or blocked IPv4-mapped range.
 */
export function isBlockedIpv6Address(ip: string): boolean {
  const h = expandIpv6ToHextets(ip);
  if (!h) return true;

  // ::/128 (unspecified)
  if (h.every((v) => v === 0)) return true;

  // ::1/128 (loopback)
  if (h.slice(0, 7).every((v) => v === 0) && h[7] === 1) return true;

  // ::ffff:0:0/96 (IPv4-mapped) and ::ffff:0:0:0/96 (IPv4-translated)
  if (
    h[0] === 0 &&
    h[1] === 0 &&
    h[2] === 0 &&
    h[3] === 0 &&
    ((h[4] === 0 && h[5] === 0xffff) || (h[4] === 0xffff && h[5] === 0))
  ) {
    const embeddedIpv4 = `${(h[6] >>> 8) & 0xff}.${h[6] & 0xff}.${(h[7] >>> 8) & 0xff}.${h[7] & 0xff}`;
    return isBlockedIpv4Address(embeddedIpv4);
  }

  // 64:ff9b::/96 and 64:ff9b:1::/48 (NAT64)
  if (h[0] === 0x0064 && h[1] === 0xff9b) return true;

  // 100::/64 (discard-only)
  if (h[0] === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) return true;

  // 2001:db8::/32 (documentation)
  if (h[0] === 0x2001 && h[1] === 0x0db8) return true;

  // 2001::/32 (Teredo) and 2001:10::/28 (ORCHID) and 2001:20::/28 (ORCHIDv2)
  if (h[0] === 0x2001 && (h[1] === 0x0000 || (h[1] & 0xfff0) === 0x0010 || (h[1] & 0xfff0) === 0x0020)) {
    return true;
  }

  // 2002::/16 (6to4)
  if (h[0] === 0x2002) return true;

  // fc00::/7 (Unique Local Address — includes fd00::/8 & AWS/GCP IPv6 metadata)
  if ((h[0] & 0xfe00) === 0xfc00) return true;

  // fe80::/10 (link-local)
  if ((h[0] & 0xffc0) === 0xfe80) return true;

  // fec0::/10 (deprecated site-local)
  if ((h[0] & 0xffc0) === 0xfec0) return true;

  // ff00::/8 (multicast)
  if ((h[0] & 0xff00) === 0xff00) return true;

  return false;
}

export function isBlockedIpAddress(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) return isBlockedIpv4Address(ip);
  if (family === 6) return isBlockedIpv6Address(ip);
  return true;
}

async function defaultDnsResolver(hostname: string): Promise<DnsResolvedAddresses> {
  const [v4Res, v6Res] = await Promise.allSettled([
    dns.promises.resolve4(hostname),
    dns.promises.resolve6(hostname),
  ]);

  const ipv4 = v4Res.status === 'fulfilled' ? v4Res.value : [];
  const ipv6 = v6Res.status === 'fulfilled' ? v6Res.value : [];

  return { ipv4, ipv6 };
}

function validateSafeObjectKey(rawKey: string): string {
  if (!rawKey || typeof rawKey !== 'string') {
    throw new PortfolioImageError('INVALID_SOURCE_URL', 'Storage object key is empty.');
  }
  if (rawKey.includes('\0') || /[\x00-\x1f\x7f]/.test(rawKey) || rawKey.includes('\\')) {
    throw new PortfolioImageError('PATH_TRAVERSAL_REJECTED', 'Storage key contains forbidden characters.');
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawKey);
  } catch {
    throw new PortfolioImageError('PATH_TRAVERSAL_REJECTED', 'Storage key contains malformed URI encoding.');
  }
  if (decoded.includes('\0') || decoded.includes('\\') || decoded.includes('..') || /%2e/i.test(rawKey)) {
    throw new PortfolioImageError('PATH_TRAVERSAL_REJECTED', 'Storage key path traversal detected.');
  }
  const segments = decoded.replace(/^\/+/, '').split('/');
  if (segments.length === 0 || segments.some((s) => !s || s === '.' || s === '..')) {
    throw new PortfolioImageError('PATH_TRAVERSAL_REJECTED', 'Storage key contains invalid path segments.');
  }
  return segments.join('/');
}

/**
 * Extracts a first-party public R2 storage key from bare `media/...` keys or
 * verified first-party R2 URLs so the pipeline reads directly via `getStorageProvider().read(key)`.
 */
export function extractFirstPartyR2StorageKey(
  rawUrl: string,
  env: NodeJS.ProcessEnv = process.env
): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('media/') || trimmed.startsWith('/media/')) {
    return validateSafeObjectKey(trimmed.split('?')[0]);
  }

  if (!/^https?:\/\//i.test(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (parsed.port !== '' && parsed.port !== '443') return null;

  const hostLower = parsed.hostname.toLowerCase();
  const r2Hosts = new Set<string>(EXACT_FIRST_PARTY_R2_HOSTS);
  for (const envUrl of [
    getActiveMediaPublicBaseUrl(),
    env.MEDIA_PUBLIC_BASE_URL,
    env.S3_PUBLIC_URL,
  ]) {
    const h = extractExactHostnameFromEnvUrl(envUrl);
    if (h) r2Hosts.add(h);
  }

  if (!r2Hosts.has(hostLower)) return null;

  const cleanPath = parsed.pathname.replace(/^\/+/, '');
  if (!cleanPath) return null;
  return validateSafeObjectKey(cleanPath);
}

/**
 * Safely reads a local `/uploads/...` file while rejecting path traversal, encoded
 * traversal, null bytes, non-files, symlinks, and oversized files before buffering.
 */
async function readLocalUploadSafely(
  rawUrl: string,
  uploadsBaseDir: string,
  maxInputBytes: number
): Promise<ResolvedImageBytes> {
  const trimmed = rawUrl.trim().split('?')[0].split('#')[0];
  if (trimmed.includes('\0') || trimmed.includes('\\') || /[\x00-\x1f\x7f]/.test(trimmed)) {
    throw new PortfolioImageError(
      'PATH_TRAVERSAL_REJECTED',
      'Local upload path contains forbidden characters.'
    );
  }

  // Reject encoded traversal tokens BEFORE decoding (blocks %2e%2e, %2f, %5c, double encoding)
  if (/%2e|%2f|%5c|%00|%25/i.test(trimmed)) {
    throw new PortfolioImageError(
      'PATH_TRAVERSAL_REJECTED',
      'Encoded path traversal or escape sequence detected in local upload path.'
    );
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    throw new PortfolioImageError(
      'PATH_TRAVERSAL_REJECTED',
      'Malformed percent-encoding in local upload path.'
    );
  }

  const normalizedSlash = decoded.replace(/^\/+/, '');
  if (!normalizedSlash.startsWith('uploads/')) {
    throw new PortfolioImageError(
      'PATH_TRAVERSAL_REJECTED',
      'Local image path must reside strictly under /uploads/.'
    );
  }

  const relativePath = normalizedSlash.slice('uploads/'.length);
  const segments = relativePath.split('/');
  if (segments.length === 0 || segments.some((s) => !s || s === '.' || s === '..' || s.includes('..'))) {
    throw new PortfolioImageError(
      'PATH_TRAVERSAL_REJECTED',
      'Local upload path contains forbidden directory traversal segments.'
    );
  }

  const resolvedBase = path.resolve(uploadsBaseDir);
  const baseWithSep = resolvedBase.endsWith(path.sep) ? resolvedBase : `${resolvedBase}${path.sep}`;
  const targetPath = path.resolve(resolvedBase, ...segments);

  if (targetPath === resolvedBase || !targetPath.startsWith(baseWithSep)) {
    throw new PortfolioImageError(
      'PATH_TRAVERSAL_REJECTED',
      'Resolved local upload path escapes the uploads directory.'
    );
  }

  let realBase: string;
  try {
    realBase = await fs.promises.realpath(resolvedBase);
  } catch {
    throw new PortfolioImageError('IMAGE_NOT_FOUND', 'Local uploads directory does not exist.');
  }
  const realBaseWithSep = realBase.endsWith(path.sep) ? realBase : `${realBase}${path.sep}`;

  // Inspect each path segment with lstat to reject any intermediate or leaf symlink
  let cursor = resolvedBase;
  for (const segment of segments) {
    cursor = path.join(cursor, segment);
    let lst: fs.Stats;
    try {
      lst = await fs.promises.lstat(cursor);
    } catch {
      throw new PortfolioImageError('IMAGE_NOT_FOUND', 'Local upload image not found.');
    }
    if (lst.isSymbolicLink()) {
      throw new PortfolioImageError(
        'SYMLINK_REJECTED',
        'Symlinks are strictly forbidden inside local portfolio image paths.'
      );
    }
  }

  const realTarget = await fs.promises.realpath(targetPath);
  if (!realTarget.startsWith(realBaseWithSep)) {
    throw new PortfolioImageError(
      'PATH_TRAVERSAL_REJECTED',
      'Canonical local upload path escapes the uploads directory.'
    );
  }

  const stat = await fs.promises.stat(realTarget);
  if (!stat.isFile()) {
    throw new PortfolioImageError('INVALID_SOURCE_URL', 'Local upload target is not a regular file.');
  }
  if (stat.size <= 0) {
    throw new PortfolioImageError('INVALID_OR_CORRUPT_IMAGE', 'Local upload image file is empty.');
  }
  if (stat.size > maxInputBytes) {
    throw new PortfolioImageError(
      'IMAGE_TOO_LARGE',
      `Local upload image (${stat.size} bytes) exceeds maximum allowed input size (${maxInputBytes} bytes).`
    );
  }

  const buffer = await fs.promises.readFile(realTarget);
  if (buffer.byteLength > maxInputBytes) {
    throw new PortfolioImageError(
      'IMAGE_TOO_LARGE',
      `Local upload image exceeded maximum allowed input size (${maxInputBytes} bytes).`
    );
  }

  return {
    buffer,
    sourceType: 'local_uploads',
    byteLength: buffer.byteLength,
    resolvedKey: segments.join('/'),
  };
}

/**
 * Validates a remote URL strictly against SSRF rules (HTTPS, port 443, no IP literals,
 * no credentials, exact allowlisted first-party host) and resolves + validates ALL A & AAAA records.
 */
export async function validateAndResolveRemoteImageTarget(
  rawUrl: string,
  options: {
    allowedRemoteHosts?: readonly string[];
    dnsResolver?: PortfolioImageDnsResolver;
  } = {}
): Promise<{
  parsedUrl: URL;
  pinnedIp: string;
  pinnedFamily: 4 | 6;
  allValidatedIps: readonly string[];
}> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new PortfolioImageError('INVALID_SOURCE_URL', 'Remote image URL is malformed.');
  }

  if (parsed.protocol !== 'https:') {
    throw new PortfolioImageError(
      'INSECURE_PROTOCOL',
      `Only HTTPS image retrieval is permitted (received '${parsed.protocol}').`
    );
  }

  if (parsed.username || parsed.password) {
    throw new PortfolioImageError(
      'INVALID_SOURCE_URL',
      'Remote image URLs must not contain embedded credentials.'
    );
  }

  if (parsed.port !== '' && parsed.port !== '443') {
    throw new PortfolioImageError(
      'DISALLOWED_PORT',
      `Only HTTPS port 443 is permitted for remote image retrieval (received port '${parsed.port}').`
    );
  }

  const hostname = parsed.hostname.toLowerCase();
  if (isIpLiteralHostname(hostname)) {
    throw new PortfolioImageError(
      'IP_LITERAL_REJECTED',
      'IP-literal URLs are strictly prohibited for remote image retrieval.'
    );
  }

  const allowlist = getAllowedFirstPartyRemoteHosts(options.allowedRemoteHosts);
  if (!allowlist.has(hostname)) {
    throw new PortfolioImageError(
      'UNAPPROVED_HOST',
      `Remote image hostname '${hostname}' is not in the exact first-party allowlist.`
    );
  }

  const resolver = options.dnsResolver ?? defaultDnsResolver;
  let resolved: DnsResolvedAddresses;
  try {
    resolved = await resolver(hostname);
  } catch {
    throw new PortfolioImageError(
      'DNS_RESOLUTION_FAILED',
      `DNS resolution failed for remote image host '${hostname}'.`
    );
  }

  const ipv4 = Array.isArray(resolved.ipv4) ? resolved.ipv4 : [];
  const ipv6 = Array.isArray(resolved.ipv6) ? resolved.ipv6 : [];
  const allIps = [...ipv4, ...ipv6];

  if (allIps.length === 0) {
    throw new PortfolioImageError(
      'DNS_RESOLUTION_FAILED',
      `DNS returned no A or AAAA records for '${hostname}'.`
    );
  }

  // Every resolved A and AAAA address must pass the blocklist (fail closed if ANY is private/reserved)
  for (const addr of allIps) {
    if (isBlockedIpAddress(addr)) {
      throw new PortfolioImageError(
        'PRIVATE_OR_RESERVED_IP',
        `Resolved IP address for '${hostname}' falls within a blocked private, loopback, link-local, CGNAT, multicast, or reserved range.`
      );
    }
  }

  // Pin to the first validated IP (preferring IPv4 for broad compatibility, else validated IPv6)
  const pinnedIp = ipv4.length > 0 ? ipv4[0] : ipv6[0];
  const pinnedFamily: 4 | 6 = ipv4.length > 0 ? 4 : 6;

  return {
    parsedUrl: parsed,
    pinnedIp,
    pinnedFamily,
    allValidatedIps: allIps,
  };
}

const MAX_PINNED_HTTPS_AGENTS = 16;
const pinnedKeepAliveAgents = new Map<string, https.Agent>();

function getOrCreatePinnedHttpsAgent(hostname: string, pinnedIp: string): https.Agent {
  const agentKey = `${hostname}|${pinnedIp}|443`;
  const existing = pinnedKeepAliveAgents.get(agentKey);
  if (existing) {
    // Refresh LRU order
    pinnedKeepAliveAgents.delete(agentKey);
    pinnedKeepAliveAgents.set(agentKey, existing);
    return existing;
  }

  if (pinnedKeepAliveAgents.size >= MAX_PINNED_HTTPS_AGENTS) {
    const oldest = pinnedKeepAliveAgents.entries().next().value as
      | [string, https.Agent]
      | undefined;
    if (oldest) {
      pinnedKeepAliveAgents.delete(oldest[0]);
      try {
        oldest[1].destroy();
      } catch {
        // Ignore teardown errors
      }
    }
  }

  const agent = new https.Agent({
    keepAlive: true,
    keepAliveMsecs: 15_000,
    maxSockets: 8,
    maxFreeSockets: 4,
  });
  // Unref idle keep-alive sockets so short-lived scripts/CLI runners can exit cleanly
  agent.on('free', (socket) => {
    if (typeof (socket as { unref?: () => void }).unref === 'function') {
      (socket as { unref: () => void }).unref();
    }
  });

  pinnedKeepAliveAgents.set(agentKey, agent);
  return agent;
}

/**
 * Fetches an allowlisted remote HTTPS image using validated IP pinning:
 * - Outbound socket connects directly to the pre-validated IP via custom `lookup`
 *   so DNS is NEVER resolved a second time (eliminates DNS-rebinding TOCTOU).
 * - Preserves original hostname for TLS SNI (`servername`), `Host` header, and full
 *   X.509 certificate verification (`rejectUnauthorized: true`, `tls.checkServerIdentity`).
 * - Reuses TLS sessions/sockets strictly within an agent keyed by validated `(hostname, pinnedIp)`.
 * - Rejects HTTP redirects (3xx), enforces 8s timeout, and aborts streams exceeding 10 MB.
 */
async function fetchRemoteHttpsImagePinned(
  rawUrl: string,
  options: PortfolioImageSourceResolverOptions
): Promise<ResolvedImageBytes> {
  const timeoutMs = options.retrievalTimeoutMs ?? IMAGE_RETRIEVAL_TIMEOUT_MS;
  const maxInputBytes = options.maxInputBytes ?? MAX_INPUT_IMAGE_BYTES;

  const { parsedUrl, pinnedIp, pinnedFamily } = await validateAndResolveRemoteImageTarget(rawUrl, {
    allowedRemoteHosts: options.allowedRemoteHosts,
    dnsResolver: options.dnsResolver,
  });

  const hostname = parsedUrl.hostname;
  const pathWithQuery = `${parsedUrl.pathname || '/'}${parsedUrl.search || ''}`;

  // Custom lookup pinned exclusively to the already-validated IP address.
  // Handles both Node single-address and `{ all: true }` lookup signatures without re-querying DNS.
  const pinnedLookup = (
    _requestedHost: string,
    lookupOptions: unknown,
    callback?: (...args: unknown[]) => void
  ): void => {
    const cb = typeof lookupOptions === 'function' ? lookupOptions : callback;
    if (typeof cb !== 'function') return;
    const optsObj = typeof lookupOptions === 'object' && lookupOptions !== null
      ? (lookupOptions as { all?: boolean })
      : {};
    if (optsObj.all) {
      cb(null, [{ address: pinnedIp, family: pinnedFamily }]);
    } else {
      cb(null, pinnedIp, pinnedFamily);
    }
  };

  const usesTestWrapper = typeof options.httpsRequestImpl === 'function';
  const requestImpl = options.httpsRequestImpl ?? https.request;
  const pinnedAgent = usesTestWrapper
    ? false
    : getOrCreatePinnedHttpsAgent(hostname, pinnedIp);

  return await new Promise<ResolvedImageBytes>((resolve, reject) => {
    let settled = false;
    let totalBytes = 0;
    const chunks: Buffer[] = [];

    const finishReject = (err: PortfolioImageError) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      reject(err);
    };

    const finishResolve = (result: ResolvedImageBytes) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      resolve(result);
    };

    const reqOptions: https.RequestOptions = {
      protocol: 'https:',
      hostname,
      port: 443,
      method: 'GET',
      path: pathWithQuery,
      // Keep-alive agent is strictly scoped per (hostname, validated pinnedIp) pair
      agent: pinnedAgent,
      servername: hostname, // Explicit TLS SNI
      rejectUnauthorized: true, // NEVER disable TLS certificate validation
      checkServerIdentity: tls.checkServerIdentity,
      lookup: pinnedLookup as unknown as https.RequestOptions['lookup'],
      headers: {
        Host: hostname,
        Accept: 'image/jpeg, image/png, image/webp, image/avif',
        'User-Agent': 'GreatHomes-PortfolioPdfImageFetcher/1.0',
        ...(usesTestWrapper ? { Connection: 'close' } : {}),
      },
    };

    const req = requestImpl(reqOptions, (res) => {
      const status = res.statusCode ?? 0;

      // Strictly reject redirects (301, 302, 303, 307, 308) — never follow!
      if (status >= 300 && status < 400) {
        res.destroy();
        req.destroy();
        finishReject(
          new PortfolioImageError(
            'REDIRECT_NOT_ALLOWED',
            `Remote image server returned redirect HTTP ${status}, which is forbidden.`
          )
        );
        return;
      }

      if (status === 404 || status === 410) {
        res.destroy();
        req.destroy();
        finishReject(
          new PortfolioImageError('IMAGE_NOT_FOUND', `Remote image not found (HTTP ${status}).`)
        );
        return;
      }

      if (status < 200 || status >= 300) {
        res.destroy();
        req.destroy();
        finishReject(
          new PortfolioImageError(
            'RETRIEVAL_FAILED',
            `Remote image retrieval failed with HTTP ${status}.`
          )
        );
        return;
      }

      const contentLengthHeader = res.headers['content-length'];
      if (contentLengthHeader) {
        const declaredLength = Number(Array.isArray(contentLengthHeader) ? contentLengthHeader[0] : contentLengthHeader);
        if (Number.isFinite(declaredLength) && declaredLength > maxInputBytes) {
          res.destroy();
          req.destroy();
          finishReject(
            new PortfolioImageError(
              'IMAGE_TOO_LARGE',
              `Remote image Content-Length (${declaredLength} bytes) exceeds maximum allowed input size (${maxInputBytes} bytes).`
            )
          );
          return;
        }
      }

      res.on('data', (chunk: Buffer | Uint8Array | string) => {
        if (settled) return;
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        totalBytes += buf.byteLength;
        if (totalBytes > maxInputBytes) {
          res.destroy();
          req.destroy();
          finishReject(
            new PortfolioImageError(
              'IMAGE_TOO_LARGE',
              `Remote image stream exceeded maximum allowed input size (${maxInputBytes} bytes).`
            )
          );
          return;
        }
        chunks.push(buf);
      });

      res.on('error', (err) => {
        finishReject(
          new PortfolioImageError(
            'RETRIEVAL_FAILED',
            `Remote image response stream failed: ${err.message}`
          )
        );
      });

      res.on('end', () => {
        if (settled) return;
        if (totalBytes === 0) {
          finishReject(
            new PortfolioImageError('INVALID_OR_CORRUPT_IMAGE', 'Remote image response body was empty.')
          );
          return;
        }
        const rawContentType = res.headers['content-type'];
        const contentType = Array.isArray(rawContentType) ? rawContentType[0] : rawContentType;
        finishResolve({
          buffer: Buffer.concat(chunks, totalBytes),
          sourceType: 'remote_https',
          byteLength: totalBytes,
          contentType,
          pinnedIp,
        });
      });
    });

    const hardTimer = setTimeout(() => {
      req.destroy(new Error('Retrieval timeout'));
      finishReject(
        new PortfolioImageError(
          'RETRIEVAL_TIMEOUT',
          `Remote image retrieval timed out after ${timeoutMs} ms for ${redactImageUrlForDiagnostics(rawUrl)}.`
        )
      );
    }, timeoutMs);

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error('Socket timeout'));
      finishReject(
        new PortfolioImageError(
          'RETRIEVAL_TIMEOUT',
          `Remote image socket timed out after ${timeoutMs} ms for ${redactImageUrlForDiagnostics(rawUrl)}.`
        )
      );
    });

    req.on('error', (err: NodeJS.ErrnoException) => {
      if (settled) return;
      const errCode = String(err.code || '');
      const msg = String(err.message || '');
      const isTlsError =
        errCode.startsWith('ERR_TLS_') ||
        errCode.includes('CERT_') ||
        errCode === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' ||
        errCode === 'DEPTH_ZERO_SELF_SIGNED_CERT' ||
        errCode === 'SELF_SIGNED_CERT_IN_CHAIN' ||
        errCode === 'HOSTNAME_MISMATCH' ||
        /certificate|tls|altnames|hostname/i.test(msg);

      finishReject(
        new PortfolioImageError(
          isTlsError ? 'TLS_VERIFICATION_FAILED' : 'RETRIEVAL_FAILED',
          isTlsError
            ? `TLS certificate verification failed for '${hostname}' (${errCode || 'TLS_ERROR'}).`
            : `Remote image request failed for '${hostname}' (${errCode || 'NETWORK_ERROR'}).`
        )
      );
    });

    req.end();
  });
}

/**
 * Resolves raw image bytes from verified Great Homes sources in strict priority order:
 * 1. Local `/uploads/...` path (path-confined, symlink-rejecting).
 * 2. First-party public R2 media via `getStorageProvider().read(key)` (never constructs public URLs).
 * 3. Hardened first-party remote HTTPS fallback with exact host allowlist, DNS A/AAAA check,
 *    validated IP pinning, full TLS verification, redirect rejection, 8s timeout, and 10 MB cap.
 */
export async function resolvePortfolioImageSource(
  rawUrl: string,
  options: PortfolioImageSourceResolverOptions = {}
): Promise<ResolvedImageBytes> {
  assertServerOnlyImagePipeline('PortfolioImageSourceResolver');

  if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new PortfolioImageError('INVALID_SOURCE_URL', 'Image URL is empty or invalid.');
  }

  const trimmed = rawUrl.trim();
  const maxInputBytes = options.maxInputBytes ?? MAX_INPUT_IMAGE_BYTES;

  // Reject dangerous inline / non-file schemes immediately
  if (/^(?:data:|blob:|javascript:|file:|ftp:)/i.test(trimmed)) {
    throw new PortfolioImageError(
      'INSECURE_PROTOCOL',
      'Inline data/blob/file/ftp/javascript image URIs are not permitted.'
    );
  }

  // Source B: Local `/uploads/...` media
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('uploads/')) {
    const uploadsBaseDir =
      options.uploadsBaseDir || path.resolve(process.cwd(), 'public', 'uploads');
    return await readLocalUploadSafely(trimmed, uploadsBaseDir, maxInputBytes);
  }

  // Source A: Bare `media/...` keys or verified first-party public R2 URLs via StorageProvider.read(key)
  const isBareR2Key = trimmed.startsWith('media/') || trimmed.startsWith('/media/');
  const r2Key = extractFirstPartyR2StorageKey(trimmed);

  if (r2Key) {
    const provider = options.storageProvider ?? getStorageProvider();
    const shouldPreferStorageRead =
      isBareR2Key || provider.name === 's3' || Boolean(options.storageProvider);

    if (shouldPreferStorageRead) {
      const storageTimeoutMs = options.retrievalTimeoutMs ?? IMAGE_RETRIEVAL_TIMEOUT_MS;
      let timer: NodeJS.Timeout | undefined;
      try {
        const readBuffer = await Promise.race([
          provider.read(r2Key),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              reject(
                new PortfolioImageError(
                  'RETRIEVAL_TIMEOUT',
                  `Storage provider read timed out after ${storageTimeoutMs} ms.`
                )
              );
            }, storageTimeoutMs);
          }),
        ]);

        if (readBuffer !== null) {
          if (readBuffer.byteLength === 0) {
            throw new PortfolioImageError(
              'INVALID_OR_CORRUPT_IMAGE',
              'Image read from public storage provider was empty.'
            );
          }
          if (readBuffer.byteLength > maxInputBytes) {
            throw new PortfolioImageError(
              'IMAGE_TOO_LARGE',
              `Storage image (${readBuffer.byteLength} bytes) exceeds maximum allowed input size (${maxInputBytes} bytes).`
            );
          }
          return {
            buffer: readBuffer,
            sourceType: 'r2_storage',
            byteLength: readBuffer.byteLength,
            resolvedKey: r2Key,
          };
        }

        // Bare R2 keys or S3-backed storage never fall back to constructing remote URLs
        if (isBareR2Key || provider.name === 's3' || !options.allowRemoteFallbackWhenLocalStorageMisses) {
          throw new PortfolioImageError(
            'IMAGE_NOT_FOUND',
            `Image key not found in storage provider (${redactImageUrlForDiagnostics(r2Key)}).`
          );
        }
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
  }

  // Source C: Remote HTTPS fallback (strictly exact first-party allowlisted hosts only)
  if (/^https?:\/\//i.test(trimmed)) {
    return await fetchRemoteHttpsImagePinned(trimmed, options);
  }

  throw new PortfolioImageError(
    'INVALID_SOURCE_URL',
    `Unsupported image source location: ${redactImageUrlForDiagnostics(trimmed)}.`
  );
}
