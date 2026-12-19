import { getApps, initializeApp, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

if (getApps().length === 0) {
  try {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    initializeApp({
      credential: cert(serviceAccount),
    });
  } catch (error) {
    console.error('Firebase Admin initialization error:', error);
  }
}

export const handler = async (event) => {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };

  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers, body: '' };
  }

  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers, body: JSON.stringify({ error: 'Method Not Allowed' }) };
  }

  try {
    if (getApps().length === 0) {
      return {
        statusCode: 500,
        headers,
        body: JSON.stringify({ error: 'Firebase Admin not initialized' }),
      };
    }

    const authHeader = event.headers?.authorization || event.headers?.Authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    let idToken = bearerToken;
    if (!idToken && event.body) {
      const parsed = JSON.parse(event.body);
      idToken = parsed?.idToken || '';
    }

    if (!idToken) {
      return {
        statusCode: 401,
        headers,
        body: JSON.stringify({ error: 'Missing Firebase ID token' }),
      };
    }

    const adminAuth = getAuth();
    const decoded = await adminAuth.verifyIdToken(idToken);
    const customToken = await adminAuth.createCustomToken(decoded.uid);

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({ customToken, uid: decoded.uid }),
    };
  } catch (error) {
    console.error('mintCustomToken error:', error?.message || error);
    return {
      statusCode: 401,
      headers,
      body: JSON.stringify({ error: 'Invalid or expired ID token' }),
    };
  }
};
