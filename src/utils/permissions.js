/**
 * Centralized Role & Per-Page Employee Permission System
 */

export const WORKSPACE_PAGES = [
  { key: 'dashboard',     label: 'Dashboard',        category: 'Core' },
  { key: 'myday',         label: 'My Day',           category: 'Core' },
  { key: 'evoboard',      label: 'EvoBoard Tasks',   category: 'Work' },
  { key: 'delivery',      label: 'Delivery Hub',     category: 'Work' },
  { key: 'instant',       label: 'Instant Work',     category: 'Work' },
  { key: 'evonotes',      label: 'Evo Notes',        category: 'Work' },
  { key: 'linkhub',       label: 'Link Hub',         category: 'Work' },
  { key: 'alarms',        label: 'Work Alarms',      category: 'Work' },
  { key: 'devicesync',    label: 'PC & Mobile Link', category: 'Work' },
  { key: 'calendar',      label: 'Calendar',         category: 'Comms' },
  { key: 'meetings',      label: 'Meetings',         category: 'Comms' },
  { key: 'whatsapp',      label: 'Team Chat',        category: 'Comms' },
  { key: 'mailbox',       label: 'Evorise Mail',     category: 'Comms' },
  { key: 'notifications', label: 'Alerts',           category: 'Comms' },
  { key: 'noticeboard',   label: 'Notice Board',     category: 'Comms' },
  { key: 'clients',       label: 'Clients',          category: 'Admin' },
  { key: 'team',          label: 'Team Directory',   category: 'Admin' },
  { key: 'performance',   label: 'Performance Logs', category: 'Admin' },
  { key: 'reports',       label: 'Reports',          category: 'Admin' },
  { key: 'analytics',     label: 'Deep Analytics',   category: 'Admin' },
  { key: 'sessionlogs',   label: 'System Audits',    category: 'Admin' },
  { key: 'database',      label: 'Database',         category: 'Admin' },
  { key: 'archive',       label: 'Data Archive',     category: 'Admin' },
  { key: 'errorlogs',     label: 'Error Logs',       category: 'Admin' },
  { key: 'settings',      label: 'Settings',         category: 'Admin' },
];

export const STANDARD_EMPLOYEE_KEYS = new Set([
  'dashboard', 'myday', 'evoboard', 'delivery', 'instant', 'evonotes', 'linkhub',
  'alarms', 'devicesync', 'calendar', 'meetings', 'whatsapp', 'mailbox',
  'notifications', 'noticeboard',
]);

export const LEAD_EMPLOYEE_KEYS = new Set([
  ...STANDARD_EMPLOYEE_KEYS,
  'clients', 'team', 'performance', 'reports',
]);

export const isUserAdmin = (userData) => {
  const r = (userData?.role || '').toLowerCase();
  return r === 'admin' || r === 'administrator' || r === 'partner';
};

export const buildDefaultPermissions = (role = 'Employee') => {
  const r = String(role || 'Employee').toLowerCase();
  const isAdm = r === 'admin' || r === 'administrator' || r === 'partner';
  const isLead = r === 'manager' || r === 'lead';
  const out = {};
  WORKSPACE_PAGES.forEach((p) => {
    if (isAdm) {
      out[p.key] = { view: true, edit: true };
    } else if (isLead) {
      out[p.key] = { view: LEAD_EMPLOYEE_KEYS.has(p.key), edit: STANDARD_EMPLOYEE_KEYS.has(p.key) };
    } else {
      out[p.key] = {
        view: STANDARD_EMPLOYEE_KEYS.has(p.key),
        edit: ['myday', 'evonotes', 'whatsapp', 'mailbox', 'alarms', 'devicesync'].includes(p.key),
      };
    }
  });
  return out;
};

export const getEffectivePermissions = (userData) => {
  if (isUserAdmin(userData)) {
    return buildDefaultPermissions('Admin');
  }
  const base = buildDefaultPermissions(userData?.role || 'Employee');
  const custom = userData?.pagePermissions;
  if (!custom || typeof custom !== 'object') return base;

  const merged = { ...base };
  WORKSPACE_PAGES.forEach((p) => {
    if (custom[p.key] && typeof custom[p.key] === 'object') {
      merged[p.key] = {
        view: Boolean(custom[p.key].view),
        edit: Boolean(custom[p.key].edit),
      };
    }
  });
  return merged;
};

export const hasPageAccess = (userData, pageKey) => {
  if (isUserAdmin(userData)) return true;
  const perms = getEffectivePermissions(userData);
  return Boolean(perms[pageKey]?.view);
};

export const canEditPage = (userData, pageKey) => {
  if (isUserAdmin(userData)) return true;
  const perms = getEffectivePermissions(userData);
  return Boolean(perms[pageKey]?.view && perms[pageKey]?.edit);
};
