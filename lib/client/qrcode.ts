import QRCode from 'qrcode';

/** 完全离线生成配对二维码 SVG 字符串。 */
export async function generatePairingQrSvg(text: string): Promise<string> {
  return await QRCode.toString(text, {
    type: 'svg',
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#191816',
      light: '#FFFFFF',
    },
  });
}

/** 生成紧凑的 `ziwei-pair:<base64>` 配对字符串。 */
export function encodePairingCode(payload: {
  v?: number;
  urls: string[];
  token: string;
}): string {
  const json = JSON.stringify({
    v: payload.v ?? 1,
    urls: payload.urls,
    token: payload.token,
  });
  let base64: string;
  if (typeof TextEncoder !== 'undefined' && typeof btoa === 'function') {
    const bytes = new TextEncoder().encode(json);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    base64 = btoa(binary);
  } else {
    base64 = Buffer.from(json, 'utf8').toString('base64');
  }
  return `ziwei-pair:${base64}`;
}
