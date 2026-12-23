import QRCode from 'qrcode';

export async function generateUpiQrDataUrl(upiUri: string): Promise<string> {
  return QRCode.toDataURL(upiUri, {
    width: 180,
    margin: 1,
  });
}
