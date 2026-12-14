import { describe, expect, it } from 'vitest';
import { ipv4Blocked, ipv6Blocked, isBlockedIp } from '../../convex/shared/networkPolicy';

describe('shared networkPolicy IP blocklist', () => {
  it('blocks private, loopback, link-local, CGNAT, multicast, and reserved IPv4 ranges', () => {
    for (const ip of [
      '0.0.0.0',
      '0.1.2.3',
      '10.0.0.1',
      '100.64.0.1',
      '100.127.255.254',
      '127.0.0.1',
      '127.255.255.254',
      '169.254.169.254',
      '172.16.0.1',
      '172.31.255.254',
      '192.0.0.1',
      '192.0.2.1',
      '192.168.1.1',
      '198.18.0.1',
      '198.19.255.254',
      '224.0.0.1',
      '240.0.0.1',
      '255.255.255.255',
    ]) {
      expect(ipv4Blocked(ip), ip).toBe(true);
      expect(isBlockedIp(ip), ip).toBe(true);
    }

    for (const ip of ['1.1.1.1', '8.8.8.8', '93.184.216.34', '100.63.255.255', '172.32.0.1']) {
      expect(ipv4Blocked(ip), ip).toBe(false);
      expect(isBlockedIp(ip), ip).toBe(false);
    }
  });

  it('blocks loopback, unspecified, ULA, link-local, multicast, NAT64, and IPv4-mapped IPv6 ranges', () => {
    for (const ip of [
      '::',
      '0:0:0:0:0:0:0:0',
      '::1',
      '0:0:0:0:0:0:0:1',
      '[::1]',
      '::1%lo0',
      '::127.0.0.1',
      '::ffff:127.0.0.1',
      '0:0:0:0:0:ffff:127.0.0.1',
      '::ffff:7f00:1',
      '::ffff:93.184.216.34',
      '::ffff:0:10.0.0.1',
      '64:ff9b::1',
      '64:ff9b:1::1',
      '100::1',
      'fc00::1',
      'fd00::1',
      'fe80::1',
      'fe80::1%eth0',
      'febf::1',
      'fec0::1',
      'ff02::1',
    ]) {
      expect(ipv6Blocked(ip), ip).toBe(true);
      expect(isBlockedIp(ip), ip).toBe(true);
    }

    for (const ip of ['2606:4700:4700::1111', '2001:4860:4860::8888']) {
      expect(ipv6Blocked(ip), ip).toBe(false);
      expect(isBlockedIp(ip), ip).toBe(false);
    }
  });

  it('fails closed in isBlockedIp on malformed or non-IP values', () => {
    for (const value of ['', 'example.com', '127.0.0.256', '1.-1.0.0', '::gggg', '1:2:3']) {
      expect(isBlockedIp(value), value).toBe(true);
    }
    expect(ipv4Blocked('example.com')).toBe(false);
    expect(ipv6Blocked('example.com')).toBe(false);
  });
});
