import { getApps, initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

if (getApps().length === 0) {
  try {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    initializeApp({ credential: cert(serviceAccount) });
  } catch (error) {
    console.error('Firebase Admin initialization error:', error);
  }
}

// Canonical release manifest synced from repository HEAD
const RELEASE_MANIFEST = {
  latestVersion: '5.0.0',
  minRequiredVersion: '4.9.0',
  forceUpdate: false,
  androidApkUrl: 'https://raw.githubusercontent.com/ns1546/evo-workspace-apple/main/releases/Evorise-Workspace.apk',
  iosIpaUrl: 'https://github.com/ns1546/ev-workspace/actions',
  fallbackUrl: 'https://evorise-workspace.netlify.app',
  releaseNotes: [
    '• Real closed-app & lock-screen push notifications with app icon badges (zero duplicates)',
    '• WhatsApp & Web voice/video calling upgraded with TURN relays for 4G/5G ↔ Wi-Fi',
    '• Google-grade Executive PDF, Word (.docx) & Sheets (.csv) reports saving directly to mobile Downloads',
    '• Redesigned Google Material 3 Clients & Services UI, full-height mobile viewport & persistent Homepage Update Pill',
  ].join('\n'),
};

export const handler = async (event) => {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };

  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers, body: '' };
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers, body: 'Method Not Allowed' };

  try {
    if (getApps().length === 0) {
      return { statusCode: 500, headers, body: JSON.stringify({ error: 'Firebase Admin not initialized' }) };
    }
    const db = getFirestore();
    const payload = {
      ...RELEASE_MANIFEST,
      updatedAt: Date.now(),
      publishedBy: 'Evorise Release Engine',
    };
    await db.collection('system').doc('appRelease').set(payload, { merge: true });
    // Also record in workspace notifications so every user sees it in their Notifications bell
    const notifId = `release_v${String(RELEASE_MANIFEST.latestVersion).replace(/\./g, '_')}`;
    await db.collection('notifications').doc(notifId).set(
      {
        title: `Evorise Workspace v${RELEASE_MANIFEST.latestVersion} Available`,
        body: 'New update ready for Android, iOS & Web — tap Upgrade in Home or Settings.',
        type: 'announcement',
        module: 'settings',
        targetUid: 'all',
        readBy: [],
        deletedBy: [],
        createdAt: new Date(),
        createdBy: 'system',
      },
      { merge: true }
    );
    return { statusCode: 200, headers, body: JSON.stringify({ ok: true, release: payload }) };
  } catch (error) {
    console.error('syncAppRelease error:', error);
    return { statusCode: 500, headers, body: JSON.stringify({ error: error.message }) };
  }
};
