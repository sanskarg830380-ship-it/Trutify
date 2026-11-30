import net from 'net';
import dns from 'dns/promises';

/**
 * Checks whether an IPv4 address belongs to a private, loopback, or reserved range.
 *
 * @param {string} ip
 * @returns {boolean}
 */
export function isPrivateIPv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => isNaN(p) || p < 0 || p > 255)) {
    return true; // Malformed IPv4 treated as unsafe
  }

  const [a, b, c, d] = parts;

  // 0.0.0.0/8 (Current network)
  if (a === 0) return true;

  // 10.0.0.0/8 (Private network)
  if (a === 10) return true;

  // 127.0.0.0/8 (Loopback)
  if (a === 127) return true;

  // 100.64.0.0/10 (Carrier-grade NAT)
  if (a === 100 && b >= 64 && b <= 127) return true;

  // 169.254.0.0/16 (Link-local / Cloud metadata: e.g. 169.254.169.254)
  if (a === 169 && b === 254) return true;

  // 172.16.0.0/12 (Private network: 172.16.0.0 - 172.31.255.255)
  if (a === 172 && b >= 16 && b <= 31) return true;

  // 192.0.0.0/24 (IETF protocol assignments)
  if (a === 192 && b === 0 && c === 0) return true;

  // 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 0 && c === 2) return true;

  // 192.168.0.0/16 (Private network)
  if (a === 192 && b === 168) return true;

  // 198.18.0.0/15 (Benchmarking)
  if (a === 198 && (b === 18 || b === 19)) return true;

  // 198.51.100.0/24 (TEST-NET-2)
  if (a === 198 && b === 51 && c === 100) return true;

  // 203.0.113.0/24 (TEST-NET-3)
  if (a === 203 && b === 0 && c === 113) return true;

  // 224.0.0.0/4 (Multicast) and 240.0.0.0/4 (Reserved)
  if (a >= 224) return true;

  // Broadcast
  if (a === 255 && b === 255 && c === 255 && d === 255) return true;

  return false;
}

/**
 * Checks whether an IPv6 address belongs to a private, loopback, or reserved range.
 *
 * @param {string} ip
 * @returns {boolean}
 */
export function isPrivateIPv6(ip) {
  const normalized = ip.toLowerCase().trim();

  // Loopback (::1) and Unspecified (::)
  if (normalized === '::1' || normalized === '::' || normalized === '0:0:0:0:0:0:0:1' || normalized === '0:0:0:0:0:0:0:0') {
    return true;
  }

  // IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
  if (normalized.startsWith('::ffff:')) {
    const v4Part = normalized.replace('::ffff:', '');
    if (net.isIPv4(v4Part)) {
      return isPrivateIPv4(v4Part);
    }
    return true;
  }

  // Unique local addresses (fc00::/7 -> fc.. or fd..)
  if (/^f[cd][0-9a-f]{2}:/i.test(normalized)) {
    return true;
  }

  // Link-local addresses (fe80::/10 -> fe8.., fe9.., fea.., feb..)
  if (/^fe[89ab][0-9a-f]:/i.test(normalized)) {
    return true;
  }

  // Multicast (ff00::/8 -> ff..)
  if (/^ff[0-9a-f]{2}:/i.test(normalized)) {
    return true;
  }

  // Documentation prefix (2001:db8::/32)
  if (normalized.startsWith('2001:db8:') || normalized.startsWith('2001:0db8:')) {
    return true;
  }

  return false;
}

/**
 * Determines whether any IP address (IPv4 or IPv6) is in a private/reserved block.
 *
 * @param {string} ip
 * @returns {boolean}
 */
export function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    return isPrivateIPv4(ip);
  }
  if (net.isIPv6(ip)) {
    return isPrivateIPv6(ip);
  }
  return true; // Non-standard IP string treated as unsafe
}

/**
 * Validates whether a given URL is safe to fetch (guards against SSRF).
 * Checks protocol, credentials, reserved hostname patterns, and resolves DNS to detect private IP targets.
 *
 * @param {string} urlString
 * @param {object} options Optional configuration overrides (e.g. custom dnsLookup for unit testing)
 * @returns {Promise<{ valid: boolean, parsedUrl: URL, resolvedIps: string[] }>}
 * @throws {Error} if the URL fails SSRF safety checks.
 */
export async function validateUrlSafety(urlString, options = {}) {
  if (!urlString || typeof urlString !== 'string') {
    const error = new Error('A valid URL string is required.');
    error.code = 'INVALID_URL';
    throw error;
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(urlString.trim());
  } catch (err) {
    const error = new Error(`Malformed URL: ${err.message}`);
    error.code = 'INVALID_URL';
    throw error;
  }

  // 1. Protocol check (HTTP / HTTPS only)
  if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
    const error = new Error(`Forbidden protocol "${parsedUrl.protocol}". Only http: and https: are permitted.`);
    error.code = 'FORBIDDEN_PROTOCOL';
    throw error;
  }

  // 2. Reject credentials in URL (e.g. http://user:pass@example.com)
  if (parsedUrl.username || parsedUrl.password) {
    const error = new Error('URLs containing basic authentication credentials are not permitted.');
    error.code = 'SSRF_CREDENTIALS_DISALLOWED';
    throw error;
  }

  const hostname = parsedUrl.hostname.toLowerCase();

  // 3. Reject empty hostname
  if (!hostname) {
    const error = new Error('URL hostname cannot be empty.');
    error.code = 'INVALID_URL';
    throw error;
  }

  // 4. Reject common internal hostname patterns
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.lan') ||
    hostname.endsWith('.corp') ||
    hostname.endsWith('.home')
  ) {
    const error = new Error(`Access to local/internal hostname "${hostname}" is blocked.`);
    error.code = 'SSRF_BLOCKED';
    throw error;
  }

  // 5. If hostname is directly an IP literal
  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) {
      const error = new Error(`Access to private/loopback IP address "${hostname}" is blocked.`);
      error.code = 'SSRF_BLOCKED';
      throw error;
    }
    return { valid: true, parsedUrl, resolvedIps: [hostname] };
  }

  // 6. Resolve DNS to ensure domain does not point to private/loopback IPs (e.g. nip.io or local DNS)
  let resolvedAddresses = [];
  const lookupFn = options.dnsLookup || ((h) => dns.lookup(h, { all: true }));
  try {
    const results = await lookupFn(hostname, { all: true });
    resolvedAddresses = Array.isArray(results) ? results.map((r) => r.address) : [results.address];
  } catch (dnsErr) {
    const error = new Error(`Failed to resolve domain "${hostname}": ${dnsErr.message}`);
    error.code = 'DNS_RESOLUTION_FAILED';
    throw error;
  }

  if (!resolvedAddresses || resolvedAddresses.length === 0) {
    const error = new Error(`No DNS records found for host "${hostname}".`);
    error.code = 'DNS_RESOLUTION_FAILED';
    throw error;
  }

  // Check every resolved IP address
  for (const resolvedIp of resolvedAddresses) {
    if (isPrivateIp(resolvedIp)) {
      const error = new Error(
        `Domain "${hostname}" resolves to private/loopback IP "${resolvedIp}". Request blocked by SSRF defense.`
      );
      error.code = 'SSRF_BLOCKED';
      throw error;
    }
  }

  return { valid: true, parsedUrl, resolvedIps: resolvedAddresses };
}
