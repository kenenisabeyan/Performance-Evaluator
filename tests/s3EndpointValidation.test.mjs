import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const {
  S3ObjectStorageAdapter,
  buildSignedS3Request,
  validateAndParseS3Endpoint,
} = await import('@/lib/storage/s3ObjectStorage');

describe('WS04-005: Hardened S3 Endpoint URL Validation Suite', () => {
  it('1. Accepts valid HTTPS origin-only and multi-segment prefix endpoints', () => {
    const rootOnly = validateAndParseS3Endpoint('https://s3.astu.edu.et');
    assert.equal(rootOnly.basePath, '');
    assert.equal(rootOnly.parsed.hostname, 's3.astu.edu.et');

    const rootSlash = validateAndParseS3Endpoint('https://s3.astu.edu.et/');
    assert.equal(rootSlash.basePath, '');

    const multiSeg = validateAndParseS3Endpoint('https://s3.astu.edu.et:9000/minio/epms/');
    assert.equal(multiSeg.basePath, '/minio/epms');
    assert.equal(multiSeg.parsed.port, '9000');

    const encodedSpace = validateAndParseS3Endpoint('https://s3.local/tenant%20one/s3');
    assert.equal(encodedSpace.basePath, '/tenant%20one/s3');

    const loopbackHttp = validateAndParseS3Endpoint('http://127.0.0.1:9000/minio/dev');
    assert.equal(loopbackHttp.basePath, '/minio/dev');
  });

  it('2. Rejects malformed percent-encoding sequences cleanly without URIError', () => {
    const malformedCases = [
      'https://s3.local/bad%ZZ',
      'https://s3.local/minio/%2',
      'https://s3.local/minio/%',
      'https://s3.local/minio/%G0/epms',
      'https://s3.local/minio/%00/epms',
    ];

    for (const url of malformedCases) {
      assert.throws(
        () => validateAndParseS3Endpoint(url),
        (err) => {
          assert.equal(err instanceof URIError, false, `Must not throw raw URIError for ${url}`);
          assert.match(err.message, /percent-encoding/i);
          assert.ok(!err.message.includes(url));
          return true;
        }
      );
    }
  });

  it('3. Rejects literal and encoded dot traversal segments (including mixed-case %2e)', () => {
    const traversalCases = [
      'https://s3.local/tenant/../admin',
      'https://s3.local/../x',
      'https://s3.local/minio/..',
      'https://s3.local/./minio',
      'https://s3.local/minio/./epms',
      'https://s3.local/%2e%2e/x',
      'https://s3.local/tenant/%2e%2e/admin',
      'https://s3.local/%2E%2e/x',
      'https://s3.local/%2e.%2E/x',
      'https://s3.local/%2e/x',
      'https://s3.local/.%2e/x',
    ];

    for (const url of traversalCases) {
      assert.throws(
        () => validateAndParseS3Endpoint(url),
        (err) => {
          assert.match(err.message, /traversal segments/i);
          assert.ok(!err.message.includes(url));
          return true;
        }
      );
    }
  });

  it('4. Rejects encoded slashes, backslashes, literal backslashes, and double-encoded separators', () => {
    const encodedSeparatorCases = [
      'https://s3.local/a%2fb',
      'https://s3.local/a%2Fb',
      'https://s3.local/a%5cb',
      'https://s3.local/a%5Cb',
    ];
    for (const url of encodedSeparatorCases) {
      assert.throws(() => validateAndParseS3Endpoint(url), /encoded separators/i);
    }

    const doubleEncodedCases = [
      'https://s3.local/%252e%252e/x',
      'https://s3.local/a%252fb',
      'https://s3.local/a%255Cb',
    ];
    for (const url of doubleEncodedCases) {
      assert.throws(() => validateAndParseS3Endpoint(url), /double-encoding/i);
    }

    const backslashCases = [
      'https://s3.local/a\\b',
      'https://s3.local/tenant\\..\\admin',
      'https://s3.local/\\minio',
    ];
    for (const url of backslashCases) {
      assert.throws(() => validateAndParseS3Endpoint(url), /traversal segments/i);
    }
  });

  it('5. Rejects URL normalization tricks, parser differentials, control chars, queries, and fragments', () => {
    assert.throws(() => validateAndParseS3Endpoint('https://s3.local//minio/epms'), /empty segments/i);
    assert.throws(() => validateAndParseS3Endpoint('https://s3.local/minio//epms'), /empty segments/i);
    assert.throws(() => validateAndParseS3Endpoint('https://s3.local/%6d%69%6e%69%6f'), /normalization encoding/i);
    assert.throws(() => validateAndParseS3Endpoint('https://s3.local/bad\npath'), /Invalid S3 endpoint URL/i);
    assert.throws(() => validateAndParseS3Endpoint('https://s3.local/bad\tpath'), /Invalid S3 endpoint URL/i);
    assert.throws(() => validateAndParseS3Endpoint('https://s3.local/bad path'), /Invalid S3 endpoint URL/i);
    assert.throws(() => validateAndParseS3Endpoint('https://s3.local\\evil.com/minio'), /Invalid S3 endpoint URL/i);

    assert.throws(() => validateAndParseS3Endpoint('https://s3.local/epms?x=1'), /query parameters or fragments/i);
    assert.throws(() => validateAndParseS3Endpoint('https://s3.local/epms#frag'), /query parameters or fragments/i);
    assert.throws(() => validateAndParseS3Endpoint('https://s3.local/epms%3Fx=1'), /query parameters or fragments/i);
    assert.throws(() => validateAndParseS3Endpoint('https://s3.local/epms%23frag'), /query parameters or fragments/i);
  });

  it('6. Enforces HTTPS, redacts embedded credentials & secrets, and preserves S3 adapter signing', async () => {
    assert.throws(() => validateAndParseS3Endpoint(''), /Invalid S3 endpoint URL/i);
    assert.throws(() => validateAndParseS3Endpoint('ftp://s3.astu.edu.et/minio'), /must use HTTPS/i);
    assert.throws(() => validateAndParseS3Endpoint('http://s3.astu.edu.et/minio'), /must use HTTPS/i);

    const secretEndpoint = 'https://akuser:TOP_SECRET_CRED_123@s3.astu.edu.et/minio/epms';
    assert.throws(
      () => validateAndParseS3Endpoint(secretEndpoint),
      (err) => {
        assert.match(err.message, /embedded credentials/i);
        assert.ok(!err.message.includes('TOP_SECRET_CRED_123'));
        assert.ok(!err.message.includes('akuser'));
        return true;
      }
    );

    const badPathWithCredSecret = 'https://s3.astu.edu.et/SUPER_SECRET_TOKEN/%ZZ';
    assert.throws(
      () => validateAndParseS3Endpoint(badPathWithCredSecret),
      (err) => {
        assert.match(err.message, /percent-encoding/i);
        assert.ok(!err.message.includes('SUPER_SECRET_TOKEN'));
        return true;
      }
    );

    // Existing S3 signed request & adapter PUT/GET remain functional for multi-segment prefixes
    let requestedUrl = null;
    const adapter = new S3ObjectStorageAdapter({
      endpoint: 'https://proxy.astu.edu.et/minio/epms/',
      region: 'us-east-1',
      bucket: 'astu-private',
      accessKeyId: 'AKIATEST',
      secretAccessKey: 'SECRETKEYTEST',
      keyPrefix: 'profiles',
      fetchImpl: async (url) => {
        requestedUrl = url;
        return new Response(null, { status: 200 });
      },
    });

    await adapter.putObject({
      storageKey: 'profiles/user-avatar.png',
      buffer: Buffer.from('pngbytes'),
      contentType: 'image/png',
    });
    assert.equal(requestedUrl, 'https://proxy.astu.edu.et/minio/epms/astu-private/profiles/user-avatar.png');

    const signed = buildSignedS3Request({
      method: 'GET',
      endpoint: 'https://proxy.astu.edu.et/minio/epms/',
      region: 'us-east-1',
      bucket: 'astu-private',
      key: 'profiles/user-avatar.png',
      accessKeyId: 'AKIATEST',
      secretAccessKey: 'SECRETKEYTEST',
    });
    assert.ok(signed.headers.authorization.startsWith('AWS4-HMAC-SHA256 '));
  });
});
