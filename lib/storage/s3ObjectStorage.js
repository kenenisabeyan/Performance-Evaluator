import crypto from 'node:crypto';
import path from 'node:path';
import { Readable } from 'node:stream';

function hmacSha256(key, data, encoding = undefined) {
  const h = crypto.createHmac('sha256', key).update(data, 'utf8');
  return encoding ? h.digest(encoding) : h.digest();
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function encodeRfc3986(str) {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/**
 * Validates S3 endpoint configuration strictly before and after URL parsing:
 * - Rejects whitespace/control chars, missing/invalid scheme, authority confusion,
 *   embedded credentials, query parameters, fragments, and parser differentials.
 * - Rejects malformed percent-encoding, double-encoding (`%25`), encoded dots (`%2e`),
 *   literal `.` / `..` segments, encoded separators (`%2f`, `%5c`, `%3f`, `%23`),
 *   empty segments (`//`), and backslashes on the raw path BEFORE `new URL()` normalizes.
 * - Requires HTTPS unless `allowInsecureHttp` is explicitly enabled or target is loopback dev.
 * - Never echoes secrets or raw sensitive URL strings in thrown errors.
 */
export function validateAndParseS3Endpoint(endpoint, { allowInsecureHttp = false } = {}) {
  const trimmed = typeof endpoint === 'string' ? endpoint.trim() : '';
  if (!trimmed || /[\x00-\x1F\x7F\s]/.test(trimmed)) {
    throw new Error('Invalid S3 endpoint URL');
  }

  const rawMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\/([^/?#]*)(.*)$/.exec(trimmed);
  if (!rawMatch) {
    throw new Error('Invalid S3 endpoint URL');
  }

  const rawScheme = rawMatch[1].toLowerCase();
  const rawAuthority = rawMatch[2];
  const rawTail = rawMatch[3] || '';

  if (rawScheme !== 'https' && rawScheme !== 'http') {
    throw new Error('S3 endpoint must use HTTPS');
  }
  if (!rawAuthority) {
    throw new Error('S3 endpoint must include a valid host');
  }
  if (rawAuthority.includes('@')) {
    throw new Error('S3 endpoint must not contain embedded credentials');
  }
  if (rawAuthority.includes('\\')) {
    throw new Error('Invalid S3 endpoint URL');
  }
  if (rawTail.includes('?') || rawTail.includes('#')) {
    throw new Error('S3 endpoint must not contain query parameters or fragments');
  }
  if (rawTail.includes('\\')) {
    throw new Error('S3 endpoint base path contains invalid traversal segments');
  }
  if (/%(?![0-9a-fA-F]{2})/.test(rawTail)) {
    throw new Error('S3 endpoint base path contains invalid percent-encoding');
  }
  if (/%25/i.test(rawTail)) {
    throw new Error('S3 endpoint base path contains prohibited double-encoding');
  }
  if (/%(?:2f|5c)/i.test(rawTail)) {
    throw new Error('S3 endpoint base path contains invalid encoded separators');
  }
  if (/%(?:3f|23)/i.test(rawTail)) {
    throw new Error('S3 endpoint must not contain query parameters or fragments');
  }
  if (/%(?:0[0-9a-f]|1[0-9a-f]|7f)/i.test(rawTail)) {
    throw new Error('S3 endpoint base path contains invalid percent-encoding');
  }
  if (/%2e/i.test(rawTail) || rawTail.includes('..')) {
    throw new Error('S3 endpoint base path contains invalid traversal segments');
  }
  if (rawTail.includes('//')) {
    throw new Error('S3 endpoint base path contains invalid empty segments');
  }

  const expectedRawPath = rawTail === '' || rawTail === '/' ? '' : rawTail.replace(/\/+$/, '');
  if (expectedRawPath) {
    const rawSegments = expectedRawPath.slice(1).split('/');
    for (const seg of rawSegments) {
      if (!seg || seg === '.' || seg === '..') {
        throw new Error('S3 endpoint base path contains invalid traversal segments');
      }
      let decoded;
      try {
        decoded = decodeURIComponent(seg);
      } catch {
        throw new Error('S3 endpoint base path contains invalid percent-encoding');
      }
      if (!decoded || decoded === '.' || decoded === '..' || decoded.includes('/') || decoded.includes('\\')) {
        throw new Error('S3 endpoint base path contains invalid traversal segments');
      }
      if (encodeRfc3986(decoded).toLowerCase() !== seg.toLowerCase()) {
        throw new Error('S3 endpoint base path contains unsafe normalization encoding');
      }
    }
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid S3 endpoint URL');
  }

  const isLoopback = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(parsed.hostname.toLowerCase());
  const allowHttp =
    Boolean(allowInsecureHttp) ||
    String(process.env.S3_ALLOW_INSECURE_HTTP || '').toLowerCase() === 'true' ||
    isLoopback;

  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && allowHttp)) {
    throw new Error('S3 endpoint must use HTTPS');
  }
  if (!parsed.host || !parsed.hostname) {
    throw new Error('S3 endpoint must include a valid host');
  }
  if (parsed.username || parsed.password) {
    throw new Error('S3 endpoint must not contain embedded credentials');
  }
  if (parsed.search || parsed.hash) {
    throw new Error('S3 endpoint must not contain query parameters or fragments');
  }

  const parsedPath = (parsed.pathname || '/') === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
  if (parsedPath !== expectedRawPath) {
    throw new Error('S3 endpoint base path failed normalization verification');
  }

  const encodedBasePath = parsedPath
    ? parsedPath
        .split('/')
        .filter(Boolean)
        .map((seg) => encodeRfc3986(decodeURIComponent(seg)))
        .join('/')
    : '';
  const basePath = encodedBasePath ? `/${encodedBasePath}` : '';

  return {
    parsed,
    basePath,
  };
}

/**
 * Computes AWS Signature Version 4 headers using Node's built-in crypto so ASTU-EPMS
 * requires zero heavyweight S3 SDK runtime dependencies and works with AWS S3, MinIO, R2, and Ceph RGW.
 */
export function buildSignedS3Request({
  method,
  endpoint,
  region,
  bucket,
  key,
  accessKeyId,
  secretAccessKey,
  forcePathStyle = true,
  allowInsecureHttp = false,
  body = null,
  extraHeaders = {},
  now = new Date(),
}) {
  if (!bucket || !String(bucket).trim()) {
    throw new Error('S3 bucket is required');
  }
  const cleanKey = String(key || '').replace(/^\/+/, '');
  if (!cleanKey) {
    throw new Error('S3 object key is required');
  }

  const { parsed: parsedEndpoint, basePath } = validateAndParseS3Endpoint(endpoint, {
    allowInsecureHttp,
  });
  const encodedKeyPath = cleanKey
    .split('/')
    .map((seg) => encodeRfc3986(seg))
    .join('/');

  let hostHeader = parsedEndpoint.host;
  let canonicalUri = `${basePath}/${encodeRfc3986(bucket)}/${encodedKeyPath}`;
  if (!forcePathStyle) {
    hostHeader = `${bucket}.${parsedEndpoint.host}`;
    canonicalUri = `${basePath}/${encodedKeyPath}`;
  }

  const targetUrl = `${parsedEndpoint.protocol}//${hostHeader}${canonicalUri}`;
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = body ? sha256Hex(body) : sha256Hex('');

  const headersMap = {
    host: hostHeader,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  for (const [k, v] of Object.entries(extraHeaders || {})) {
    if (v !== undefined && v !== null) {
      headersMap[k.toLowerCase()] = String(v).trim();
    }
  }

  const sortedHeaderNames = Object.keys(headersMap).sort();
  const canonicalHeaders = sortedHeaderNames.map((k) => `${k}:${headersMap[k]}\n`).join('');
  const signedHeaders = sortedHeaderNames.join(';');

  const canonicalRequest = [
    method.toUpperCase(),
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = hmacSha256(kSigning, stringToSign, 'hex');

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return {
    url: targetUrl,
    headers: {
      ...headersMap,
      authorization,
    },
  };
}

export function getS3ConfigStatus(env = process.env) {
  const required = ['S3_ENDPOINT', 'S3_REGION', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'];
  const missing = required.filter((k) => !String(env[k] || '').trim());
  return {
    configured: missing.length === 0,
    missing,
  };
}

export class S3ObjectStorageAdapter {
  constructor(options = {}) {
    const env = options.env || process.env;
    const status = getS3ConfigStatus(env);
    if (!options.endpoint && !status.configured) {
      throw new Error(
        `ObjectStorageAdapter is incomplete (ACT-02): missing ${status.missing.join(', ')}`
      );
    }

    this.providerName = 'object_storage';
    this.endpoint = options.endpoint || env.S3_ENDPOINT;
    this.allowInsecureHttp =
      options.allowInsecureHttp ?? String(env.S3_ALLOW_INSECURE_HTTP || '').toLowerCase() === 'true';
    validateAndParseS3Endpoint(this.endpoint, { allowInsecureHttp: this.allowInsecureHttp });
    this.region = options.region || env.S3_REGION || 'us-east-1';
    this.bucket = options.bucket || env.S3_BUCKET;
    this.accessKeyId = options.accessKeyId || env.S3_ACCESS_KEY_ID;
    this.secretAccessKey = options.secretAccessKey || env.S3_SECRET_ACCESS_KEY;
    this.forcePathStyle =
      options.forcePathStyle ?? String(env.S3_FORCE_PATH_STYLE || 'true') !== 'false';
    this.keyPrefix = String(options.keyPrefix ?? env.S3_KEY_PREFIX ?? 'evidence').replace(
      /^\/+|\/+$/g,
      ''
    );
    const parsedTimeout = Number(options.requestTimeoutMs ?? env.S3_REQUEST_TIMEOUT_MS ?? 30_000);
    this.requestTimeoutMs = Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? parsedTimeout : 30_000;
    this.fetchImpl = options.fetchImpl || globalThis.fetch;
  }

  buildStorageKey({ assignmentId, ext }) {
    const safePrefix = String(assignmentId || 'misc').replace(/[^a-zA-Z0-9_-]/g, '');
    const safeExt = String(ext || 'bin').replace(/[^a-zA-Z0-9]/g, '');
    const base = `${safePrefix}/${crypto.randomUUID()}.${safeExt}`;
    return this.keyPrefix ? `${this.keyPrefix}/${base}` : base;
  }

  sanitizeKey(storageKey) {
    const cleaned = path.posix.normalize(String(storageKey || '').replace(/\\/g, '/')).replace(/^\/+/, '');
    if (!cleaned || cleaned === '.' || cleaned.includes('..')) {
      throw new Error('Invalid object storage key');
    }
    return cleaned;
  }

  async putObject({ storageKey, buffer, contentType = 'application/octet-stream', timeoutMs = null }) {
    const key = this.sanitizeKey(storageKey);
    const bodyBuf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
    const req = buildSignedS3Request({
      method: 'PUT',
      endpoint: this.endpoint,
      region: this.region,
      bucket: this.bucket,
      key,
      accessKeyId: this.accessKeyId,
      secretAccessKey: this.secretAccessKey,
      forcePathStyle: this.forcePathStyle,
      allowInsecureHttp: this.allowInsecureHttp,
      body: bodyBuf,
      extraHeaders: {
        'content-type': contentType,
        'x-amz-acl': 'private',
      },
    });

    const effectiveTimeoutMs = Number(timeoutMs || this.requestTimeoutMs || 30_000);
    const res = await this.fetchImpl(req.url, {
      method: 'PUT',
      headers: req.headers,
      body: bodyBuf,
      redirect: 'error',
      signal: AbortSignal.timeout(effectiveTimeoutMs),
    });
    if (!res.ok) {
      throw new Error(`S3 putObject failed with HTTP ${res.status}`);
    }
    return { storageProvider: this.providerName, storageKey: key };
  }

  async headObject({ storageKey, timeoutMs = null }) {
    const key = this.sanitizeKey(storageKey);
    const req = buildSignedS3Request({
      method: 'HEAD',
      endpoint: this.endpoint,
      region: this.region,
      bucket: this.bucket,
      key,
      accessKeyId: this.accessKeyId,
      secretAccessKey: this.secretAccessKey,
      forcePathStyle: this.forcePathStyle,
      allowInsecureHttp: this.allowInsecureHttp,
    });

    const effectiveTimeoutMs = Number(timeoutMs || this.requestTimeoutMs || 30_000);
    const res = await this.fetchImpl(req.url, {
      method: 'HEAD',
      headers: req.headers,
      redirect: 'error',
      signal: AbortSignal.timeout(effectiveTimeoutMs),
    });
    if (res.status === 404) {
      return { exists: false, sizeBytes: 0 };
    }
    if (!res.ok) {
      throw new Error(`S3 headObject failed with HTTP ${res.status}`);
    }
    return {
      exists: true,
      sizeBytes: Number(res.headers.get('content-length') || 0),
    };
  }

  async getObjectStream({ storageKey, timeoutMs = null }) {
    const key = this.sanitizeKey(storageKey);
    const req = buildSignedS3Request({
      method: 'GET',
      endpoint: this.endpoint,
      region: this.region,
      bucket: this.bucket,
      key,
      accessKeyId: this.accessKeyId,
      secretAccessKey: this.secretAccessKey,
      forcePathStyle: this.forcePathStyle,
      allowInsecureHttp: this.allowInsecureHttp,
    });

    const effectiveTimeoutMs = Number(timeoutMs || this.requestTimeoutMs || 30_000);
    const res = await this.fetchImpl(req.url, {
      method: 'GET',
      headers: req.headers,
      redirect: 'error',
      signal: AbortSignal.timeout(effectiveTimeoutMs),
    });
    if (!res.ok || !res.body) {
      throw new Error(`S3 getObjectStream failed with HTTP ${res.status}`);
    }
    const stream =
      typeof res.body.getReader === 'function' ? res.body : Readable.toWeb(res.body);
    return {
      stream,
      sizeBytes: Number(res.headers.get('content-length') || 0),
    };
  }

  async deleteObject({ storageKey, timeoutMs = null }) {
    const key = this.sanitizeKey(storageKey);
    const req = buildSignedS3Request({
      method: 'DELETE',
      endpoint: this.endpoint,
      region: this.region,
      bucket: this.bucket,
      key,
      accessKeyId: this.accessKeyId,
      secretAccessKey: this.secretAccessKey,
      forcePathStyle: this.forcePathStyle,
      allowInsecureHttp: this.allowInsecureHttp,
    });

    const effectiveTimeoutMs = Number(timeoutMs || this.requestTimeoutMs || 30_000);
    const res = await this.fetchImpl(req.url, {
      method: 'DELETE',
      headers: req.headers,
      redirect: 'error',
      signal: AbortSignal.timeout(effectiveTimeoutMs),
    });
    if (!res.ok && res.status !== 204 && res.status !== 404) {
      throw new Error(`S3 deleteObject failed with HTTP ${res.status}`);
    }
  }
}
