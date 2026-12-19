import { getApps, initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';

// Initialize Firebase Admin only once
if (getApps().length === 0) {
  try {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    initializeApp({
      credential: cert(serviceAccount)
    });
  } catch (error) {
    console.error('Firebase Admin initialization error:', error);
  }
}

export const handler = async (event, context) => {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
  };

  // Handle OPTIONS preflight request
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers, body: '' };
  }

  // Only allow POST requests
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers, body: 'Method Not Allowed' };
  }

  try {
    if (getApps().length === 0) {
      return { 
        statusCode: 500, 
        headers,
        body: JSON.stringify({ error: 'Firebase Admin not initialized. Check FIREBASE_SERVICE_ACCOUNT env var.' }) 
      };
    }

    const { title, body, targetUid, data } = JSON.parse(event.body);
    console.log(`Received push request for targetUid: ${targetUid}`);
    const db = getFirestore();
    const messaging = getMessaging();
    
    let tokens = [];
    const tokenOwners = new Map(); // token -> Set<uid>
    const collectTokens = (docSnap) => {
      const userData = docSnap.data();
      if (userData?.fcmTokens && Array.isArray(userData.fcmTokens)) {
        userData.fcmTokens.forEach((tok) => {
          if (typeof tok === 'string' && tok.trim()) {
            tokens.push(tok);
            if (!tokenOwners.has(tok)) tokenOwners.set(tok, new Set());
            tokenOwners.get(tok).add(docSnap.id);
          }
        });
      }
    };

    if (targetUid === 'all') {
      const usersSnap = await db.collection('users').get();
      usersSnap.forEach(collectTokens);
    } else if (targetUid === 'admin') {
      const usersSnap = await db.collection('users').where('role', 'in', ['Admin', 'Administrator', 'Partner']).get();
      usersSnap.forEach(collectTokens);
    } else if (targetUid) {
      const userDoc = await db.collection('users').doc(targetUid).get();
      if (userDoc.exists) collectTokens(userDoc);
    }

    // Deduplicate tokens
    tokens = [...new Set(tokens)];
    console.log(`Found ${tokens.length} unique tokens for target: ${targetUid}`);

    if (tokens.length === 0) {
      console.log('No tokens found, skipping push.');
      return { statusCode: 200, headers, body: JSON.stringify({ message: 'No tokens found for target, skipping push.' }) };
    }

    // Ensure all data payload values are strings (FCM requirement) and always include title/body
    const sanitizedData = {
      title: String(title || 'Evorise Alert'),
      body: String(body || ''),
    };
    if (data && typeof data === 'object') {
      for (const [key, value] of Object.entries(data)) {
        if (value !== undefined && value !== null) {
          sanitizedData[key] = String(value);
        }
      }
    }

    const notifType = String(sanitizedData.type || 'info').toLowerCase();
    const notifModule = String(sanitizedData.module || '').toLowerCase();
    const channelId = (() => {
      if (notifType === 'call' || notifModule === 'meetings') return 'evorise_calls_meetings';
      if (['critical', 'error', 'alarm'].includes(notifType)) return 'evorise_critical_alerts';
      if (['chat', 'whatsapp', 'mailbox'].includes(notifModule)) return 'evorise_chat_messages';
      if (['announcement', 'voice-announcement'].includes(notifType) || ['noticeboard', 'nova'].includes(notifModule)) {
        return 'evorise_announcements';
      }
      return 'evorise_reminders_deadlines';
    })();

    const badgeCount = Math.max(1, parseInt(sanitizedData.badgeCount || sanitizedData.unreadCount || '1', 10) || 1);
    const notifTag = sanitizedData.id || `ev_${Date.now()}`;

    const message = {
      notification: {
        title: title || 'Evorise Alert',
        body: body || ''
      },
      data: sanitizedData,
      tokens: tokens,
      android: {
        priority: 'high',
        ttl: 86400 * 1000,
        notification: {
          channelId,
          tag: notifTag,
          sound: 'default',
          defaultSound: true,
          defaultVibrateTimings: true,
          defaultLightSettings: true,
          visibility: 'public',
          priority: 'max',
          notificationCount: badgeCount,
        },
      },
      webpush: {
        headers: { Urgency: 'high' },
        notification: {
          icon: '/ev_logo.png',
          badge: '/icons.svg'
        }
      },
      apns: {
        headers: { 'apns-priority': '10' },
        payload: {
          aps: {
            badge: badgeCount,
            sound: 'default',
            'content-available': 1,
          }
        }
      }
    };

    const response = await messaging.sendEachForMulticast(message);
    console.log(`Push completed. Success: ${response.successCount}, Failures: ${response.failureCount}`);

    // Prune dead/unregistered tokens so multicast stays clean and fast
    if (response.failureCount > 0) {
      const deadCleanup = [];
      response.responses.forEach((resp, idx) => {
        if (!resp.success) {
          const code = resp.error?.code || '';
          console.error(`Token failed [${idx}]:`, code || resp.error);
          if (
            code === 'messaging/registration-token-not-registered' ||
            code === 'messaging/invalid-registration-token'
          ) {
            const deadTok = tokens[idx];
            const owners = tokenOwners.get(deadTok);
            if (owners) {
              owners.forEach((uid) => {
                deadCleanup.push(
                  db.collection('users').doc(uid).update({
                    fcmTokens: FieldValue.arrayRemove(deadTok),
                  }).catch(() => {})
                );
              });
            }
          }
        }
      });
      if (deadCleanup.length > 0) await Promise.all(deadCleanup);
    }

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({
        success: true,
        successCount: response.successCount,
        failureCount: response.failureCount
      }),
    };
  } catch (error) {
    console.error('Error sending push notification:', error);
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: 'Failed to send push notification', details: error.message }),
    };
  }
};
