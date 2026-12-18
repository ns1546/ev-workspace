/**
 * Default Production Pipeline Templates & Link Helpers for Evorise Delivery OS
 */

export const DEFAULT_PIPELINE_TEMPLATES = [
  {
    id: 'video',
    name: 'Video Production',
    color: '#AF52DE',
    bufferDays: 0,
    stages: [
      { key: 'script', label: 'Concept & Script', durationDays: 1, role: 'Content', needsVerify: false },
      { key: 'shoot', label: 'Video Shoot', durationDays: 1, role: 'Cameraman', needsVerify: false },
      { key: 'edit', label: 'Video Editing', durationDays: 2, role: 'Video Editor', needsVerify: true },
      { key: 'review', label: 'Client Review', durationDays: 1, role: 'Account Manager', needsVerify: true },
      { key: 'publish', label: 'Publish to Page', durationDays: 1, role: 'Social Media', needsVerify: false },
    ],
  },
  {
    id: 'graphic',
    name: 'Graphic Design',
    color: '#007AFF',
    bufferDays: 0,
    stages: [
      { key: 'brief', label: 'Creative Brief', durationDays: 1, role: 'Content', needsVerify: false },
      { key: 'design', label: 'Graphic Design', durationDays: 1, role: 'Designer', needsVerify: true },
      { key: 'review', label: 'Verify & Review', durationDays: 1, role: 'Account Manager', needsVerify: true },
      { key: 'publish', label: 'Publish / Deliver', durationDays: 1, role: 'Social Media', needsVerify: false },
    ],
  },
  {
    id: 'post',
    name: 'Post & Caption',
    color: '#34C759',
    bufferDays: 0,
    stages: [
      { key: 'write', label: 'Write Caption', durationDays: 1, role: 'Content', needsVerify: false },
      { key: 'review', label: 'Review', durationDays: 1, role: 'Account Manager', needsVerify: true },
      { key: 'publish', label: 'Publish to Page', durationDays: 1, role: 'Social Media', needsVerify: false },
    ],
  },
  {
    id: 'ads',
    name: 'Ads Campaign',
    color: '#FF9500',
    bufferDays: 0,
    stages: [
      { key: 'plan', label: 'Campaign Plan', durationDays: 1, role: 'Media Buyer', needsVerify: true },
      { key: 'setup', label: 'Ads Setup', durationDays: 1, role: 'Media Buyer', needsVerify: true },
      { key: 'launch', label: 'Launch & Monitor', durationDays: 1, role: 'Media Buyer', needsVerify: false },
      { key: 'report', label: 'Monthly Report', durationDays: 1, role: 'Account Manager', needsVerify: true },
    ],
  },
  {
    id: 'simple',
    name: 'Single Deliverable',
    color: '#5856D6',
    bufferDays: 0,
    stages: [
      { key: 'execute', label: 'Execute Work', durationDays: 1, role: 'Team', needsVerify: true },
      { key: 'deliver', label: 'Deliver / Publish', durationDays: 1, role: 'Account Manager', needsVerify: false },
    ],
  },
];

export const DEFAULT_OFF_CONFIG = {
  weeklyOffDays: [], // Admin-controlled: 0=Sun .. 5=Fri, 6=Sat. Empty until Admin sets off-days.
  customOffDates: [], // [{ date: 'YYYY-MM-DD', type: 'full' | 'partial', hoursOff?: number, note?: string }]
};

export function inferTemplateId(serviceName = '') {
  const s = String(serviceName || '').toLowerCase();
  if (/video|reel|shoot|tiktok|youtube|shorts|motion|edit/.test(s)) return 'video';
  if (/graphic|design|poster|banner|flyer|carousel|static|logo|thumbnail/.test(s)) return 'graphic';
  if (/ad|boost|campaign|meta|google ads|media buy|ppc/.test(s)) return 'ads';
  if (/post|caption|copy|blog|content|story/.test(s)) return 'post';
  return 'simple';
}

export function getTemplateById(templateId, customTemplates = []) {
  const all = [...customTemplates, ...DEFAULT_PIPELINE_TEMPLATES];
  return all.find((t) => t.id === templateId) || DEFAULT_PIPELINE_TEMPLATES[DEFAULT_PIPELINE_TEMPLATES.length - 1];
}

export function normalizeWorkUrl(raw = '') {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[\w.-]+\.[a-z]{2,}/i.test(trimmed)) return `https://${trimmed}`;
  return trimmed;
}

/**
 * Direct click-to-open helper for Google Drive & deliverable links.
 * Never forces users to copy-paste URLs on mobile or desktop.
 */
export function openWorkLink(rawUrl) {
  const url = normalizeWorkUrl(rawUrl);
  if (!url || !/^https?:\/\//i.test(url)) return false;
  try {
    if (typeof window !== 'undefined' && window.EvoriseNative?.openExternalUrl) {
      window.EvoriseNative.openExternalUrl(url);
      return true;
    }
    if (typeof window !== 'undefined') {
      window.open(url, '_blank', 'noopener,noreferrer');
      return true;
    }
  } catch {
    return false;
  }
  return false;
}
