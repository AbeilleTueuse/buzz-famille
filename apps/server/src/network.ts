import os from 'node:os';
import type { NetworkInfo } from '@buzz/shared';
import QRCode from 'qrcode';
import type { ServerConfig } from './config.js';

const VIRTUAL_INTERFACE_PATTERN = /vethernet|wsl|docker|hyper-v|virtualbox|vmware|loopback/i;

function isPrivateLanIpv4(address: string): boolean {
  return (
    address.startsWith('192.168.') ||
    address.startsWith('10.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(address)
  );
}

export function detectLanIp(): string {
  const interfaces = os.networkInterfaces();
  const candidates: Array<{ address: string; score: number }> = [];

  for (const [name, entries] of Object.entries(interfaces)) {
    if (!entries) {
      continue;
    }
    const isVirtual = VIRTUAL_INTERFACE_PATTERN.test(name);

    for (const entry of entries) {
      if (entry.family !== 'IPv4' || entry.internal) {
        continue;
      }
      if (entry.address.startsWith('169.254.')) {
        continue;
      }

      let score = 0;
      if (!isVirtual) {
        score += 10;
      }
      if (isPrivateLanIpv4(entry.address)) {
        score += 5;
      }
      candidates.push({ address: entry.address, score });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.address ?? '127.0.0.1';
}

export async function buildNetworkInfo(config: ServerConfig): Promise<NetworkInfo> {
  const lanIp = detectLanIp();
  const baseUrl = config.publicWebUrl
    ? config.publicWebUrl.replace(/\/+$/, '')
    : `http://${lanIp}:${config.webPort}`;

  const joinUrl = `${baseUrl}/play`;
  const tvUrl = `${baseUrl}/tv`;
  const adminUrl = `${baseUrl}/admin`;

  const [qrCodeDataUrl, qrCodeSvg] = await Promise.all([
    QRCode.toDataURL(joinUrl, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 320,
      color: { dark: '#0B132B', light: '#FFFFFF' },
    }),
    QRCode.toString(joinUrl, {
      type: 'svg',
      errorCorrectionLevel: 'M',
      margin: 2,
    }),
  ]);

  return {
    lanIp,
    serverPort: config.port,
    webPort: config.webPort,
    joinUrl,
    tvUrl,
    adminUrl,
    qrCodeDataUrl,
    qrCodeSvg,
  };
}
