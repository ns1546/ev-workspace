/**
 * Production Pipeline Templates, Multi-Service Stage Mapping & Link Helpers for Evorise Delivery OS
 */

export const DEFAULT_PIPELINE_TEMPLATES = [
  {
    id: 'graphic',
    name: 'Graphic & Creative Design',
    color: '#007AFF',
    bufferDays: 0,
    services: [],
    stages: [
      { key: 'brief', label: 'Creative Brief', durationDays: 1, role: 'Content', needsVerify: false, defaultOwnerId: '' },
      { key: 'design', label: 'Graphic Design', durationDays: 1, role: 'Designer', needsVerify: true, defaultOwnerId: '' },
      { key: 'review', label: 'Verify & Review', durationDays: 1, role: 'Account Manager', needsVerify: true, defaultOwnerId: '' },
      { key: 'publish', label: 'Publish / Deliver', durationDays: 1, role: 'Social Media', needsVerify: false, defaultOwnerId: '' },
    ],
  },
  {
    id: 'video',
    name: 'Video & Reels Production',
    color: '#AF52DE',
    bufferDays: 0,
    services: [],
    stages: [
      { key: 'script', label: 'Concept & Script', durationDays: 1, role: 'Content', needsVerify: false, defaultOwnerId: '' },
      { key: 'shoot', label: 'Video Shoot', durationDays: 1, role: 'Cameraman', needsVerify: false, defaultOwnerId: '' },
      { key: 'edit', label: 'Video Editing', durationDays: 2, role: 'Video Editor', needsVerify: true, defaultOwnerId: '' },
      { key: 'review', label: 'Client Review', durationDays: 1, role: 'Account Manager', needsVerify: true, defaultOwnerId: '' },
      { key: 'publish', label: 'Publish to Page', durationDays: 1, role: 'Social Media', needsVerify: false, defaultOwnerId: '' },
    ],
  },
  {
    id: 'post',
    name: 'Content, Copy & Page Management',
    color: '#34C759',
    bufferDays: 0,
    services: [],
    stages: [
      { key: 'write', label: 'Write Caption', durationDays: 1, role: 'Content', needsVerify: false, defaultOwnerId: '' },
      { key: 'review', label: 'Review', durationDays: 1, role: 'Account Manager', needsVerify: true, defaultOwnerId: '' },
      { key: 'publish', label: 'Publish to Page', durationDays: 1, role: 'Social Media', needsVerify: false, defaultOwnerId: '' },
    ],
  },
  {
    id: 'ads',
    name: 'Ads, Boosting & Media Buying',
    color: '#FF9500',
    bufferDays: 0,
    services: [],
    stages: [
      { key: 'plan', label: 'Campaign Plan', durationDays: 1, role: 'Media Buyer', needsVerify: true, defaultOwnerId: '' },
      { key: 'setup', label: 'Ads Setup', durationDays: 1, role: 'Media Buyer', needsVerify: true, defaultOwnerId: '' },
      { key: 'launch', label: 'Launch & Monitor', durationDays: 1, role: 'Media Buyer', needsVerify: false, defaultOwnerId: '' },
      { key: 'report', label: 'Monthly Report', durationDays: 1, role: 'Account Manager', needsVerify: true, defaultOwnerId: '' },
    ],
  },
  {
    id: 'web_seo',
    name: 'Website, SEO & Tech Setup',
    color: '#0EA5E9',
    bufferDays: 0,
    services: [],
    stages: [
      { key: 'audit', label: 'Requirement & Audit', durationDays: 1, role: 'Tech Lead', needsVerify: false, defaultOwnerId: '' },
      { key: 'build', label: 'Build / Implement', durationDays: 2, role: 'Developer', needsVerify: true, defaultOwnerId: '' },
      { key: 'qa', label: 'QA & Testing', durationDays: 1, role: 'QA', needsVerify: true, defaultOwnerId: '' },
      { key: 'live', label: 'Go Live / Handover', durationDays: 1, role: 'Account Manager', needsVerify: false, defaultOwnerId: '' },
    ],
  },
  {
    id: 'strategy',
    name: 'Strategy, Audit & Reporting',
    color: '#EC4899',
    bufferDays: 0,
    services: [],
    stages: [
      { key: 'research', label: 'Data & Research', durationDays: 1, role: 'Analyst', needsVerify: false, defaultOwnerId: '' },
      { key: 'prepare', label: 'Prepare Report / Deck', durationDays: 1, role: 'Strategist', needsVerify: true, defaultOwnerId: '' },
      { key: 'deliver', label: 'Client Delivery', durationDays: 1, role: 'Account Manager', needsVerify: false, defaultOwnerId: '' },
    ],
  },
  {
    id: 'simple',
    name: 'Single Deliverable',
    color: '#5856D6',
    bufferDays: 0,
    services: [],
    stages: [
      { key: 'execute', label: 'Execute Work', durationDays: 1, role: 'Team', needsVerify: true, defaultOwnerId: '' },
      { key: 'deliver', label: 'Deliver / Publish', durationDays: 1, role: 'Account Manager', needsVerify: false, defaultOwnerId: '' },
    ],
  },
];

export const DEFAULT_OFF_CONFIG = {
  weeklyOffDays: [], // Admin-controlled: 0=Sun .. 5=Fri, 6=Sat. Empty until Admin sets off-days.
  customOffDates: [], // [{ date: 'YYYY-MM-DD', type: 'full' | 'partial', hoursOff?: number, note?: string }]
};

export function normalizeServiceKey(name = '') {
  return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Return the active list of stage workflows.
 * If Admin has saved custom workflows (non-empty array), those represent the authoritative list
 * (allowing Admin to edit, add, or delete any workflow and assign multiple services to common stages).
 */
export function getActiveWorkflows(customWorkflows = []) {
  if (Array.isArray(customWorkflows) && customWorkflows.length > 0) {
    return customWorkflows.filter((w) => w && w.id && Array.isArray(w.stages) && w.stages.length > 0);
  }
  return DEFAULT_PIPELINE_TEMPLATES;
}

export function inferTemplateId(serviceName = '', customWorkflows = []) {
  const cleanKey = normalizeServiceKey(serviceName);
  const workflows = getActiveWorkflows(customWorkflows);

  if (cleanKey) {
    // 1. Exact multi-service mapping match configured by Admin
    const exact = workflows.find((w) =>
      (w.services || []).some((svc) => normalizeServiceKey(svc) === cleanKey)
    );
    if (exact) return exact.id;
  }

  // 2. Smart keyword fallback
  const s = cleanKey;
  if (/video|reel|shoot|tiktok|youtube|shorts|motion|edit/.test(s)) {
    if (workflows.some((w) => w.id === 'video')) return 'video';
  }
  if (/web|seo|landing|pixel|domain|hosting|site|app/.test(s)) {
    if (workflows.some((w) => w.id === 'web_seo')) return 'web_seo';
  }
  if (/report|strategy|research|audit|plan/.test(s) && !/ad|campaign/.test(s)) {
    if (workflows.some((w) => w.id === 'strategy')) return 'strategy';
  }
  if (/graphic|design|poster|banner|flyer|carousel|static|logo|thumbnail|cover/.test(s)) {
    if (workflows.some((w) => w.id === 'graphic')) return 'graphic';
  }
  if (/ad|boost|campaign|meta|google ads|media buy|ppc/.test(s)) {
    if (workflows.some((w) => w.id === 'ads')) return 'ads';
  }
  if (/post|caption|copy|blog|content|story|page|catalogue|catalog/.test(s)) {
    if (workflows.some((w) => w.id === 'post')) return 'post';
  }
  return workflows[workflows.length - 1]?.id || 'simple';
}

export function getTemplateById(templateId, customTemplates = []) {
  const active = getActiveWorkflows(customTemplates);
  const found = active.find((t) => t.id === templateId);
  if (found) return found;
  const fallbackBuiltin = DEFAULT_PIPELINE_TEMPLATES.find((t) => t.id === templateId);
  if (fallbackBuiltin) return fallbackBuiltin;
  return active[active.length - 1] || DEFAULT_PIPELINE_TEMPLATES[DEFAULT_PIPELINE_TEMPLATES.length - 1];
}

/**
 * Resolve the exact workflow template for a service.
 * Priority:
 *   1. Admin's explicit multi-service assignment (`workflow.services` includes `serviceName`)
 *   2. Explicit `templateId` on the service (if present in active workflows)
 *   3. Smart inference via `inferTemplateId`
 */
export function resolveTemplateForService({ serviceName = '', templateId = '', customWorkflows = [] } = {}) {
  const workflows = getActiveWorkflows(customWorkflows);
  const cleanKey = normalizeServiceKey(serviceName);

  if (cleanKey) {
    const mapped = workflows.find((w) =>
      (w.services || []).some((svc) => normalizeServiceKey(svc) === cleanKey)
    );
    if (mapped) return mapped;
  }

  if (templateId) {
    const byId = workflows.find((w) => w.id === templateId);
    if (byId) return byId;
  }

  const inferredId = inferTemplateId(serviceName, workflows);
  return getTemplateById(inferredId, workflows);
}

/**
 * Collect ALL unique services the agency provides across:
 *   - Admin's saved service catalog (`extraServices`)
 *   - Client assigned services (`clientServices`)
 *   - Master packages (`packages`)
 *   - Stage workflow service mappings (`workflows`)
 */
export function collectAgencyServices({
  workflows = [],
  packages = [],
  clientServices = [],
  extraServices = [],
} = {}) {
  const activeWorkflows = getActiveWorkflows(workflows);
  const seen = new Map(); // normalizedKey -> displayName

  const register = (rawName) => {
    const trimmed = String(rawName || '').trim();
    if (!trimmed) return;
    const key = normalizeServiceKey(trimmed);
    if (!key) return;
    if (!seen.has(key)) {
      seen.set(key, trimmed);
    }
  };

  // Only collect REAL services created by the agency (Admin Catalog, Client Services & Packages).
  // Never inject phantom default placeholder services that don't exist in Packages or Client Services.
  (extraServices || []).forEach(register);
  (clientServices || []).forEach((s) => register(typeof s === 'string' ? s : s?.name));
  (packages || []).forEach((pkg) => {
    (pkg?.services || []).forEach((s) => register(typeof s === 'string' ? s : s?.name));
  });
  const PHANTOM_DEFAULTS = new Set([
    'general service', 'consultation', 'static post', 'cover photo', 'website banner',
    'carousel design', 'logo design', 'poster / flyer', 'thumbnail', 'video production',
    'reels / shorts', 'promo video', 'motion graphics', 'product shoot', 'video editing',
    'social post', 'post & caption', 'content calendar', 'caption & copywriting',
    'page management', 'catalogue update', 'ads campaign', 'facebook / meta boost',
    'lead generation ads', 'google / youtube ads', 'catalogue ads', 'website development',
    'landing page', 'seo optimization', 'pixel & tracking setup', 'website maintenance',
    'monthly report', 'brand strategy', 'competitor research', 'account audit',
  ]);
  // Only include workflow-linked services if they aren't stale phantom defaults
  // (if the agency genuinely adds one to Packages/Client Services/Catalog, it was already registered above).
  activeWorkflows.forEach((w) => {
    (w?.services || []).forEach((raw) => {
      const k = normalizeServiceKey(raw);
      if (k && !PHANTOM_DEFAULTS.has(k)) register(raw);
    });
  });

  return Array.from(seen.entries())
    .map(([key, name]) => {
      const wf = resolveTemplateForService({ serviceName: name, customWorkflows: activeWorkflows });
      const explicitlyMapped = activeWorkflows.some((w) =>
        (w.services || []).some((svc) => normalizeServiceKey(svc) === key)
      );
      return {
        key,
        name,
        workflowId: wf.id,
        workflowName: wf.name,
        workflowColor: wf.color || '#0066CC',
        stages: wf.stages || [],
        explicitlyMapped,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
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
