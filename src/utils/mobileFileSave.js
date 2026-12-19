import { saveAs } from 'file-saver';

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

/**
 * Cross-platform file saver that works on:
 * - Evorise Android Native App (saves directly to Downloads/Evorise Reports + opens native Share/Viewer)
 * - iOS & Mobile Browsers (Web Share API with file attachment when supported, or download fallback)
 * - Desktop Browsers (instant file download)
 */
export async function saveBlobFile(blob, fileName, mimeType = 'application/octet-stream') {
  const safeName = String(fileName || 'Evorise_Report.pdf').replace(/[/\\:*?"<>|]/g, '_');

  // 1. Native Android Kotlin Bridge (MediaStore.Downloads + Share/Open Chooser)
  if (typeof window !== 'undefined' && typeof window.EvoriseNative?.saveBase64File === 'function') {
    const dataUrl = await blobToBase64(blob);
    const rawResult = window.EvoriseNative.saveBase64File(safeName, mimeType, dataUrl);
    try {
      const parsed = JSON.parse(rawResult || '{}');
      if (parsed.ok) {
        return { ok: true, method: 'android-native', savedPath: parsed.savedPath || `Downloads/Evorise Reports/${safeName}` };
      }
      throw new Error(parsed.error || 'Native save failed');
    } catch (err) {
      console.warn('Native Android file save error:', err);
      throw err;
    }
  }

  // 2. iOS / Mobile Safari / Capacitor Web Share with File (when supported)
  if (typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' && typeof File !== 'undefined') {
    try {
      const file = new File([blob], safeName, { type: mimeType });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: safeName,
          files: [file],
        });
        return { ok: true, method: 'web-share', savedPath: safeName };
      }
    } catch (err) {
      // If user dismissed share sheet, do not fall through to error
      if (err?.name === 'AbortError') return { ok: true, method: 'web-share-cancelled', savedPath: safeName };
    }
  }

  // 3. Desktop / Standard Browser download
  saveAs(blob, safeName);
  return { ok: true, method: 'browser-download', savedPath: safeName };
}

export async function savePdfDocument(pdfDoc, fileName) {
  const blob = pdfDoc.output('blob');
  return saveBlobFile(blob, fileName, 'application/pdf');
}
