import { DEFAULT_OFF_CONFIG, resolveTemplateForService } from './templates';

/**
 * Format a Date object into 'YYYY-MM-DD' in local calendar time.
 */
export function toDateStr(date) {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseDateStr(dateStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

/**
 * Format a Date object into 'YYYY-MM' cycle string.
 */
export function formatCycle(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function getNextCycle(cycle) {
  const [y, m] = String(cycle).split('-').map(Number);
  const next = new Date(y, m, 1, 12, 0, 0, 0); // m is 1-based, so month index m = next month
  return formatCycle(next);
}

export function getPrevCycle(cycle) {
  const [y, m] = String(cycle).split('-').map(Number);
  const prev = new Date(y, m - 2, 1, 12, 0, 0, 0);
  return formatCycle(prev);
}

export function formatCycleLabel(cycle) {
  const [y, m] = String(cycle).split('-').map(Number);
  const d = new Date(y, (m || 1) - 1, 1, 12, 0, 0, 0);
  return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

/**
 * Check if a YYYY-MM-DD date is a FULL off-day under the Admin's off-day config.
 * Partial off-days ("few hours off") remain schedulable working days.
 */
export function isFullOffDay(dateStr, offConfig = DEFAULT_OFF_CONFIG) {
  const cfg = offConfig || DEFAULT_OFF_CONFIG;
  const custom = (cfg.customOffDates || []).find((c) => c.date === dateStr);
  if (custom) {
    if (custom.type === 'working') return false; // explicit working-day override
    return custom.type !== 'partial';
  }
  const d = parseDateStr(dateStr);
  const weekly = Array.isArray(cfg.weeklyOffDays) ? cfg.weeklyOffDays : [];
  return weekly.includes(d.getDay());
}

/**
 * Return all working dates ('YYYY-MM-DD') in a given 'YYYY-MM' cycle.
 */
export function getWorkingDaysInCycle(cycle, offConfig = DEFAULT_OFF_CONFIG) {
  const [y, m] = String(cycle).split('-').map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const working = [];
  for (let day = 1; day <= daysInMonth; day++) {
    const ds = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (!isFullOffDay(ds, offConfig)) {
      working.push(ds);
    }
  }
  // Fallback if Admin marked every single day off
  if (working.length === 0) {
    for (let day = 1; day <= daysInMonth; day++) {
      working.push(`${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
    }
  }
  return working;
}

/**
 * Spread `count` publish dates evenly across the working days of `cycle`.
 */
export function schedulePublishDates(cycle, count, offConfig = DEFAULT_OFF_CONFIG) {
  const qty = Math.max(0, parseInt(count, 10) || 0);
  if (qty === 0) return [];
  const working = getWorkingDaysInCycle(cycle, offConfig);
  const n = working.length;
  if (qty === 1) {
    // Place single monthly deliverable around ~75% through the month (safe buffer before month end)
    return [working[Math.min(n - 1, Math.floor(n * 0.75))]];
  }
  const dates = [];
  for (let i = 0; i < qty; i++) {
    // Evenly distribute from early-month (~day 2-3) to near end of month
    const ratio = (i + 1) / (qty + 0.5);
    const idx = Math.min(n - 1, Math.max(0, Math.round(ratio * (n - 1))));
    dates.push(working[idx]);
  }
  return dates;
}

export function shiftWorkingDays(dateStr, deltaWorkingDays, offConfig = DEFAULT_OFF_CONFIG) {
  let remaining = Math.round(deltaWorkingDays || 0);
  if (remaining === 0) return dateStr;
  const step = remaining > 0 ? 1 : -1;
  remaining = Math.abs(remaining);
  const d = parseDateStr(dateStr);
  let guard = 0;
  while (remaining > 0 && guard < 120) {
    d.setDate(d.getDate() + step);
    const ds = toDateStr(d);
    if (!isFullOffDay(ds, offConfig)) {
      remaining--;
    }
    guard++;
  }
  return toDateStr(d);
}

/**
 * Work backwards from `publishDate` to assign due dates for each stage in `templateStages`.
 */
export function backScheduleStages(publishDate, templateStages = [], offConfig = DEFAULT_OFF_CONFIG, stageOwners = {}) {
  if (!Array.isArray(templateStages) || templateStages.length === 0) return [];
  const result = new Array(templateStages.length);
  const hasDate = Boolean(publishDate);
  let cursorDate = publishDate || '';

  for (let i = templateStages.length - 1; i >= 0; i--) {
    const st = templateStages[i];
    const isLast = i === templateStages.length - 1;
    if (hasDate && !isLast) {
      const nextDuration = Math.max(1, Math.ceil(Number(templateStages[i + 1].durationDays) || 1));
      cursorDate = shiftWorkingDays(cursorDate, -nextDuration, offConfig);
    }
    result[i] = {
      key: st.key,
      label: st.label,
      role: st.role || 'Team',
      durationDays: Number(st.durationDays) || 1,
      needsVerify: Boolean(st.needsVerify),
      ownerId: (stageOwners && stageOwners[st.key]) || st.defaultOwnerId || st.ownerId || null,
      dueDate: hasDate ? cursorDate : '',
      status: i === 0 ? 'active' : 'pending', // pending | active | pending_verify | done | skipped
      doneAt: null,
      workLink: '',
      notes: '',
      verifiedBy: null,
      verifiedAt: null,
    };
  }
  return result;
}

function sanitizeIdPart(str) {
  return String(str || 'x').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
}

/**
 * Deterministic ID so generating a month's deliverables from multiple devices never creates duplicates.
 */
export function makeDeliverableId(clientId, serviceId, cycle, seq) {
  return `${sanitizeIdPart(clientId)}__${sanitizeIdPart(serviceId)}__${sanitizeIdPart(cycle)}__${seq}`;
}

export function makeStageTaskId(deliverableId, stageKey) {
  return `deliv_${sanitizeIdPart(deliverableId)}__${sanitizeIdPart(stageKey)}`;
}

/**
 * Build deliverable objects for one client + service + month cycle.
 */
export function buildCycleDeliverables({
  client,
  service,
  template,
  cycle,
  offConfig = DEFAULT_OFF_CONFIG,
  customTemplates = [],
  flexibleDates = false,
}) {
  if (!client?.id || !service?.id) return [];
  const qty = Math.max(0, parseInt(service.quantity, 10) || 0);
  if (qty === 0) return [];

  const workflows =
    Array.isArray(customTemplates) && customTemplates.length > 0
      ? customTemplates
      : Array.isArray(offConfig?.stageWorkflows)
      ? offConfig.stageWorkflows
      : [];

  const resolvedTemplate =
    template ||
    resolveTemplateForService({
      serviceName: service.name,
      templateId: service.templateId,
      customWorkflows: workflows,
    });

  const stageDefs =
    Array.isArray(service.customStages) && service.customStages.length > 0
      ? service.customStages.map((s, idx) => ({
          key: s.key || `stage_${idx + 1}`,
          label: s.label || `Stage ${idx + 1}`,
          role: s.role || 'Team',
          durationDays: Number(s.durationDays) || 1,
          needsVerify: Boolean(s.needsVerify),
          defaultOwnerId: s.ownerId || null,
        }))
      : resolvedTemplate.stages;

  const publishDates = flexibleDates
    ? Array.from({ length: qty }, () => '')
    : schedulePublishDates(cycle, qty, offConfig);
  const stageOwners = service.stageOwners || {};

  return publishDates.map((pubDate, idx) => {
    const seq = idx + 1;
    const id = makeDeliverableId(client.id, service.id, cycle, seq);
    const stages = backScheduleStages(pubDate, stageDefs, offConfig, stageOwners);
    const baseName = service.name || 'Deliverable';
    return {
      id,
      clientId: client.id,
      clientName: client.name || 'Client',
      serviceId: service.id,
      serviceName: baseName,
      templateId: resolvedTemplate.id,
      cycle,
      seq,
      totalQty: qty,
      title: qty === 1 ? baseName : `${baseName} (${seq}/${qty})`,
      isAddOn: Boolean(service.isAddOn),
      cadence: service.cadence || 'monthly',
      publishDate: pubDate,
      status: 'planned', // planned | in_production | published | skipped
      currentStage: stages[0]?.key || null,
      stages,
      risk: 'on_track',
      delayLog: [],
      publishedLink: '',
      skipReason: '',
    };
  });
}

/**
 * Advance a deliverable stage via: 'done' | 'skip' | 'submit_for_verify' | 'verify_approve' | 'request_changes'
 * Returns a new immutable deliverable object.
 */
export function advanceStageState(deliverable, stageKey, action, meta = {}) {
  const now = meta.now || Date.now();
  const stages = (deliverable.stages || []).map((st) => ({ ...st }));
  const idx = stages.findIndex((s) => s.key === stageKey);
  if (idx === -1) return deliverable;

  const target = stages[idx];
  if (meta.workLink !== undefined && meta.workLink !== null) {
    target.workLink = String(meta.workLink).trim();
  }
  if (meta.notes !== undefined && meta.notes !== null) {
    target.notes = String(meta.notes).trim();
  }

  if (action === 'request_changes') {
    target.status = 'active';
    target.verifiedBy = null;
    target.verifiedAt = null;
    target.reviewFeedback = meta.feedback || 'Revision requested';
    return {
      ...deliverable,
      stages,
      currentStage: target.key,
      status: 'in_production',
      updatedAt: now,
    };
  }

  if (action === 'submit_for_verify') {
    target.status = 'pending_verify';
    target.submittedAt = now;
    target.submittedBy = meta.byUid || null;
    return {
      ...deliverable,
      stages,
      currentStage: target.key,
      status: 'in_production',
      updatedAt: now,
    };
  }

  if (action === 'skip') {
    target.status = 'skipped';
    target.doneAt = now;
    target.skipReason = meta.reason || 'Skipped';
  } else if (action === 'verify_approve') {
    target.status = 'done';
    target.doneAt = now;
    target.verifiedBy = meta.byUid || null;
    target.verifiedAt = now;
  } else {
    // 'done'
    target.status = 'done';
    target.doneAt = now;
  }

  // Find next stage that is not already done or skipped
  const nextIdx = stages.findIndex((s, i) => i > idx && s.status !== 'done' && s.status !== 'skipped');
  let nextStageKey = null;
  let nextStatus = 'published';
  if (nextIdx !== -1) {
    stages[nextIdx].status = 'active';
    nextStageKey = stages[nextIdx].key;
    nextStatus = 'in_production';
  }

  // Carry latest workLink to publishedLink if final stage completed
  const publishedLink =
    nextStatus === 'published'
      ? target.workLink || deliverable.publishedLink || [...stages].reverse().find((s) => s.workLink)?.workLink || ''
      : deliverable.publishedLink || '';

  return {
    ...deliverable,
    stages,
    currentStage: nextStageKey,
    status: nextStatus,
    publishedLink,
    publishedAt: nextStatus === 'published' ? now : deliverable.publishedAt || null,
    updatedAt: now,
  };
}

/**
 * Rewind/return a deliverable (even if already published or skipped) to ANY stage
 * (e.g. Stage 1 to redo from scratch, or a specific stage like Editing after client feedback).
 */
export function rewindToStage(deliverable, targetStageKey, meta = {}) {
  const now = meta.now || Date.now();
  const stages = (deliverable.stages || []).map((st) => ({ ...st }));
  const targetIdx = stages.findIndex((s) => s.key === targetStageKey);
  if (targetIdx === -1) return deliverable;

  for (let i = targetIdx; i < stages.length; i++) {
    stages[i].status = i === targetIdx ? 'active' : 'pending';
    stages[i].doneAt = null;
    stages[i].verifiedBy = null;
    stages[i].verifiedAt = null;
    if (i === targetIdx) {
      stages[i].reviewFeedback = meta.reason || 'Returned to this stage for revision';
    }
  }

  const reopenEntry = {
    fromStatus: deliverable.status || 'in_production',
    fromStage: deliverable.currentStage || null,
    targetStageKey,
    targetStageLabel: stages[targetIdx].label,
    reason: String(meta.reason || 'Returned for revision').trim(),
    byUid: meta.byUid || null,
    byName: meta.byName || 'Admin',
    at: now,
  };

  return {
    ...deliverable,
    stages,
    currentStage: targetStageKey,
    status: 'in_production',
    publishedAt: null,
    skipReason: '',
    reopenLog: [...(deliverable.reopenLog || []), reopenEntry],
    updatedAt: now,
  };
}

/**
 * Compute live risk for a single deliverable:
 * 'done' | 'late' | 'at_risk' | 'on_track'
 */
export function computeRisk(deliverable, now = new Date()) {
  if (!deliverable) return 'on_track';
  if (deliverable.status === 'published' || deliverable.status === 'skipped') return 'done';

  const todayStr = toDateStr(now);
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = toDateStr(tomorrow);

  const activeStage =
    (deliverable.stages || []).find((s) => s.key === deliverable.currentStage) ||
    (deliverable.stages || []).find((s) => s.status === 'active' || s.status === 'pending_verify');

  if (deliverable.publishDate && deliverable.publishDate < todayStr) {
    return 'late';
  }
  if (activeStage?.dueDate) {
    if (activeStage.dueDate < todayStr) return 'late';
    if (activeStage.dueDate <= tomorrowStr) return 'at_risk';
  }
  return 'on_track';
}

/**
 * Compute monthly delivery pace for a set of deliverables (e.g., one client or whole agency).
 */
export function computePace(deliverables = [], cycle, today = new Date(), offConfig = DEFAULT_OFF_CONFIG) {
  const active = deliverables.filter((d) => d.status !== 'skipped');
  const committed = active.length;
  const published = active.filter((d) => d.status === 'published').length;
  const inProgress = active.filter((d) => d.status === 'in_production').length;
  const lateCount = active.filter((d) => computeRisk(d, today) === 'late').length;
  const addOnCount = active.filter((d) => d.isAddOn).length;

  const workingDays = getWorkingDaysInCycle(cycle, offConfig);
  const todayStr = toDateStr(today);
  const workingDaysTotal = workingDays.length;
  const workingDaysElapsed = workingDays.filter((d) => d <= todayStr).length;
  const workingDaysLeft = Math.max(0, workingDaysTotal - workingDaysElapsed);

  const expectedRatio = workingDaysTotal > 0 ? workingDaysElapsed / workingDaysTotal : 1;
  const actualRatio = committed > 0 ? published / committed : 1;

  let status = 'on_track';
  if (committed > 0 && published === committed) {
    status = 'complete';
  } else if (lateCount > 0 && actualRatio < expectedRatio - 0.25) {
    status = 'critical';
  } else if (actualRatio < expectedRatio - 0.30) {
    status = 'critical';
  } else if (lateCount > 0 || actualRatio < expectedRatio - 0.15) {
    status = 'at_risk';
  }

  return {
    committed,
    published,
    remaining: Math.max(0, committed - published),
    inProgress,
    lateCount,
    addOnCount,
    workingDaysElapsed,
    workingDaysTotal,
    workingDaysLeft,
    expectedRatio: Math.round(expectedRatio * 100) / 100,
    actualRatio: Math.round(actualRatio * 100) / 100,
    percentDone: committed > 0 ? Math.round((published / committed) * 100) : 100,
    expectedPercent: Math.round(expectedRatio * 100),
    status,
  };
}

/**
 * Shift a delayed stage and all downstream stages forward by `shiftDays` working days.
 * Flags whether the new publishDate spills outside the deliverable's month cycle.
 */
export function replanAfterDelay(deliverable, stageKey, shiftDays, offConfig = DEFAULT_OFF_CONFIG) {
  const days = Math.max(1, parseInt(shiftDays, 10) || 1);
  const stages = (deliverable.stages || []).map((s) => ({ ...s }));
  const idx = stages.findIndex((s) => s.key === stageKey);
  if (idx === -1) {
    return { updated: deliverable, newPublishDate: deliverable.publishDate, pushesPastMonth: false };
  }

  for (let i = idx; i < stages.length; i++) {
    if (stages[i].status !== 'done' && stages[i].status !== 'skipped' && stages[i].dueDate) {
      stages[i].dueDate = shiftWorkingDays(stages[i].dueDate, days, offConfig);
    }
  }

  const lastStageDue = stages[stages.length - 1]?.dueDate;
  const newPublishDate = lastStageDue || shiftWorkingDays(deliverable.publishDate, days, offConfig);
  const pushesPastMonth = deliverable.cycle ? !String(newPublishDate).startsWith(deliverable.cycle) : false;

  return {
    updated: {
      ...deliverable,
      stages,
      publishDate: newPublishDate,
    },
    newPublishDate,
    pushesPastMonth,
  };
}

/**
 * Compute per-person workload & overload status across active stages.
 */
export function computeTeamLoad(deliverables = [], users = [], busyBlocks = [], today = new Date()) {
  const todayStr = toDateStr(today);
  const byUser = new Map();

  users.forEach((u) => {
    const activeBusy = (busyBlocks || []).filter(
      (b) => b.userId === u.id && b.endDate >= todayStr
    );
    const isBusyToday = activeBusy.some((b) => b.startDate <= todayStr && b.endDate >= todayStr);
    byUser.set(u.id, {
      user: u,
      activeCount: 0,
      overdueCount: 0,
      estDays: 0,
      stages: [],
      busyBlocks: activeBusy,
      isBusyToday,
      loadStatus: 'available', // available | normal | heavy | overloaded
    });
  });

  deliverables.forEach((d) => {
    if (d.status === 'published' || d.status === 'skipped') return;
    const activeSt =
      (d.stages || []).find((s) => s.key === d.currentStage) ||
      (d.stages || []).find((s) => s.status === 'active' || s.status === 'pending_verify');
    if (!activeSt || !activeSt.ownerId) return;
    const entry = byUser.get(activeSt.ownerId);
    if (!entry) return;

    entry.activeCount += 1;
    entry.estDays += Number(activeSt.durationDays) || 1;
    if (activeSt.dueDate && activeSt.dueDate < todayStr) {
      entry.overdueCount += 1;
    }
    entry.stages.push({
      deliverableId: d.id,
      deliverableTitle: d.title,
      clientName: d.clientName,
      stageKey: activeSt.key,
      stageLabel: activeSt.label,
      dueDate: activeSt.dueDate,
      status: activeSt.status,
    });
  });

  const result = Array.from(byUser.values()).map((entry) => {
    let loadStatus = 'available';
    if (entry.estDays >= 8 || entry.overdueCount >= 2 || (entry.isBusyToday && entry.activeCount >= 2)) {
      loadStatus = 'overloaded';
    } else if (entry.estDays >= 5 || entry.overdueCount >= 1) {
      loadStatus = 'heavy';
    } else if (entry.activeCount > 0) {
      loadStatus = 'normal';
    }
    return { ...entry, loadStatus };
  });

  // Sort: overloaded first, then by activeCount desc
  const rank = { overloaded: 0, heavy: 1, normal: 2, available: 3 };
  result.sort((a, b) => {
    if (rank[a.loadStatus] !== rank[b.loadStatus]) return rank[a.loadStatus] - rank[b.loadStatus];
    return b.activeCount - a.activeCount;
  });
  return result;
}

/**
 * Aggregate delay reasons across a month's deliverables for the Month-End Gap Report.
 */
export function summarizeDelayReasons(deliverables = []) {
  const counts = {};
  let totalDelays = 0;
  let totalShiftDays = 0;

  deliverables.forEach((d) => {
    (d.delayLog || []).forEach((entry) => {
      totalDelays += 1;
      totalShiftDays += Number(entry.shiftDays) || 0;
      const cat = entry.category || 'Other';
      counts[cat] = (counts[cat] || 0) + 1;
    });
  });

  const breakdown = Object.entries(counts)
    .map(([category, count]) => ({
      category,
      count,
      percent: totalDelays > 0 ? Math.round((count / totalDelays) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count);

  return { totalDelays, totalShiftDays, breakdown };
}

/**
 * Compute an exact 1-month billing/service window starting on any date (mid-month supported).
 * Example: '2026-12-14' -> { startDate: '2026-12-14', endDate: '2027-01-13', cycleId: '2026-12-14', cycleKey: '2026-12', label: 'Dec 14 – Jan 13, 2027' }
 * Handles month-end clamping safely (e.g. Jan 31 -> Feb 28).
 */
export function computeBillingWindow(startDateStr, endDateOverride = '') {
  const start = startDateStr ? parseDateStr(startDateStr) : new Date();
  const sY = start.getFullYear();
  const sM = start.getMonth();
  const sD = start.getDate();

  let end;
  if (endDateOverride) {
    end = parseDateStr(endDateOverride);
  } else {
    // Next month same day, clamped to end of next month, minus 1 day
    const nextMonthLastDay = new Date(sY, sM + 2, 0, 12, 0, 0, 0).getDate();
    const clampedDay = Math.min(sD, nextMonthLastDay);
    end = new Date(sY, sM + 1, clampedDay, 12, 0, 0, 0);
    end.setDate(end.getDate() - 1);
  }

  const startStr = toDateStr(start);
  const endStr = toDateStr(end);
  const sameYear = start.getFullYear() === end.getFullYear();
  const startFmt = start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const endFmt = end.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const label = sameYear
    ? `${startFmt} – ${endFmt}`
    : `${startFmt}, ${start.getFullYear()} – ${endFmt}`;

  return {
    startDate: startStr,
    endDate: endStr,
    cycleId: startStr,
    cycleKey: formatCycle(start),
    label,
  };
}

/**
 * Return all working dates ('YYYY-MM-DD') within an inclusive [startDateStr..endDateStr] window.
 */
export function getWorkingDaysInRange(startDateStr, endDateStr, offConfig = DEFAULT_OFF_CONFIG) {
  const start = parseDateStr(startDateStr);
  const end = parseDateStr(endDateStr);
  const working = [];
  const all = [];
  const cursor = new Date(start.getTime());
  let guard = 0;
  while (cursor <= end && guard < 120) {
    const ds = toDateStr(cursor);
    all.push(ds);
    if (!isFullOffDay(ds, offConfig)) {
      working.push(ds);
    }
    cursor.setDate(cursor.getDate() + 1);
    guard++;
  }
  return working.length > 0 ? working : all;
}

/**
 * Spread `count` publish dates evenly across the working days of a custom [startDate..endDate] cycle.
 */
export function schedulePublishDatesInRange(startDateStr, endDateStr, count, offConfig = DEFAULT_OFF_CONFIG) {
  const qty = Math.max(0, parseInt(count, 10) || 0);
  if (qty === 0) return [];
  const working = getWorkingDaysInRange(startDateStr, endDateStr, offConfig);
  const n = working.length;
  if (n === 0) return Array.from({ length: qty }, () => startDateStr);
  if (qty === 1) {
    return [working[Math.min(n - 1, Math.floor(n * 0.75))]];
  }
  const dates = [];
  for (let i = 0; i < qty; i++) {
    const ratio = (i + 1) / (qty + 0.5);
    const idx = Math.min(n - 1, Math.max(0, Math.round(ratio * (n - 1))));
    dates.push(working[idx]);
  }
  return dates;
}

/**
 * Build deliverables for a client's custom mid-month service cycle [startDate..endDate].
 */
export function buildRangeCycleDeliverables({
  client,
  service,
  template,
  cycleId,
  cycleKey,
  startDate,
  endDate,
  offConfig = DEFAULT_OFF_CONFIG,
  customTemplates = [],
  flexibleDates = false,
}) {
  if (!client?.id || !service?.id) return [];
  const qty = Math.max(0, parseInt(service.quantity, 10) || 0);
  if (qty === 0) return [];

  const useCycleKey = cycleKey || formatCycle(parseDateStr(startDate));
  const useCycleId = cycleId || startDate || useCycleKey;

  const workflows =
    Array.isArray(customTemplates) && customTemplates.length > 0
      ? customTemplates
      : Array.isArray(offConfig?.stageWorkflows)
      ? offConfig.stageWorkflows
      : [];

  const resolvedTemplate =
    template ||
    resolveTemplateForService({
      serviceName: service.name,
      templateId: service.templateId,
      customWorkflows: workflows,
    });

  const stageDefs =
    Array.isArray(service.customStages) && service.customStages.length > 0
      ? service.customStages.map((s, idx) => ({
          key: s.key || `stage_${idx + 1}`,
          label: s.label || `Stage ${idx + 1}`,
          role: s.role || 'Team',
          durationDays: Number(s.durationDays) || 1,
          needsVerify: Boolean(s.needsVerify),
          defaultOwnerId: s.ownerId || null,
        }))
      : resolvedTemplate.stages;

  const publishDates = flexibleDates
    ? Array.from({ length: qty }, () => '')
    : schedulePublishDatesInRange(startDate, endDate, qty, offConfig);
  const stageOwners = service.stageOwners || {};

  return publishDates.map((pubDate, idx) => {
    const seq = idx + 1;
    const id = makeDeliverableId(client.id, service.id, useCycleId, seq);
    const stages = backScheduleStages(pubDate, stageDefs, offConfig, stageOwners);
    const baseName = service.name || 'Deliverable';
    return {
      id,
      clientId: client.id,
      clientName: client.name || 'Client',
      serviceId: service.id,
      serviceName: baseName,
      templateId: resolvedTemplate.id,
      cycle: useCycleKey,
      cycleId: useCycleId,
      cycleStartDate: startDate,
      cycleEndDate: endDate,
      seq,
      totalQty: qty,
      title: qty === 1 ? baseName : `${baseName} (${seq}/${qty})`,
      isAddOn: Boolean(service.isAddOn),
      isExtraUnit: false,
      cadence: service.cadence || 'monthly',
      publishDate: pubDate,
      status: 'planned',
      currentStage: stages[0]?.key || null,
      stages,
      risk: 'on_track',
      delayLog: [],
      publishedLink: '',
      skipReason: '',
    };
  });
}

/**
 * Build extra unit deliverables directly on an EXISTING package service (e.g., +2 extra Graphics)
 * without creating a separate service name.
 */
export function buildExtraUnitDeliverables({
  client,
  service,
  cycle,
  cycleId = '',
  startDate = '',
  endDate = '',
  extraCount = 1,
  startSeq = 1,
  note = '',
  offConfig = DEFAULT_OFF_CONFIG,
  customTemplates = [],
  now = Date.now(),
}) {
  if (!client?.id || !service?.id) return [];
  const count = Math.max(1, parseInt(extraCount, 10) || 1);
  const useCycle = cycle || formatCycle(new Date(now));
  const useCycleId = cycleId || useCycle;

  const workflows =
    Array.isArray(customTemplates) && customTemplates.length > 0
      ? customTemplates
      : Array.isArray(offConfig?.stageWorkflows)
      ? offConfig.stageWorkflows
      : [];

  const resolvedTemplate = resolveTemplateForService({
    serviceName: service.name,
    templateId: service.templateId,
    customWorkflows: workflows,
  });

  const stageDefs =
    Array.isArray(service.customStages) && service.customStages.length > 0
      ? service.customStages.map((s, idx) => ({
          key: s.key || `stage_${idx + 1}`,
          label: s.label || `Stage ${idx + 1}`,
          role: s.role || 'Team',
          durationDays: Number(s.durationDays) || 1,
          needsVerify: Boolean(s.needsVerify),
          defaultOwnerId: s.ownerId || null,
        }))
      : resolvedTemplate.stages;

  const stageOwners = service.stageOwners || {};
  const baseName = service.name || 'Deliverable';
  const defaultPubDate = endDate || toDateStr(new Date(now + 2 * 86400000));

  return Array.from({ length: count }, (_, idx) => {
    const seq = startSeq + idx;
    const id = `${makeDeliverableId(client.id, service.id, useCycleId, seq)}__extra_${now}_${idx + 1}`;
    const stages = backScheduleStages(defaultPubDate, stageDefs, offConfig, stageOwners);
    return {
      id,
      clientId: client.id,
      clientName: client.name || 'Client',
      serviceId: service.id,
      serviceName: baseName,
      templateId: resolvedTemplate.id,
      cycle: useCycle,
      cycleId: useCycleId,
      cycleStartDate: startDate || '',
      cycleEndDate: endDate || '',
      seq,
      totalQty: seq,
      title: count === 1 ? `${baseName} (+Extra)` : `${baseName} (+Extra ${idx + 1}/${count})`,
      isAddOn: true,
      isExtraUnit: true,
      extraNote: String(note || '').trim(),
      cadence: 'extra_unit',
      publishDate: defaultPubDate,
      status: 'planned',
      currentStage: stages[0]?.key || null,
      stages,
      risk: 'on_track',
      delayLog: [],
      publishedLink: '',
      skipReason: '',
    };
  });
}

/**
 * Compute a client's contract timeline summary (total contracted months, used/started months, remaining).
 */
export function computeContractSummary(client = {}, cycles = []) {
  const totalMonths = Math.max(1, parseInt(client.durationMonths, 10) || 1);
  const renewals = Array.isArray(client.renewalHistory) ? client.renewalHistory : [];
  const startedCyclesCount = Array.isArray(cycles) ? cycles.length : 0;

  let elapsedByDate = 0;
  if (client.startDate) {
    const start = parseDateStr(client.startDate);
    const now = new Date();
    const diffMonths =
      (now.getFullYear() - start.getFullYear()) * 12 +
      (now.getMonth() - start.getMonth()) +
      (now.getDate() >= start.getDate() ? 1 : 0);
    elapsedByDate = Math.max(0, diffMonths);
  }

  const usedMonths = Math.min(totalMonths, Math.max(startedCyclesCount, elapsedByDate));
  const remainingMonths = Math.max(0, totalMonths - usedMonths);

  let contractEndDate = '';
  if (client.startDate) {
    const start = parseDateStr(client.startDate);
    const end = new Date(start.getFullYear(), start.getMonth() + totalMonths, start.getDate(), 12, 0, 0, 0);
    end.setDate(end.getDate() - 1);
    contractEndDate = toDateStr(end);
  }

  return {
    totalMonths,
    usedMonths,
    remainingMonths,
    startedCyclesCount,
    startDate: client.startDate || '',
    contractEndDate,
    renewalCount: renewals.length,
    isExpiringSoon: remainingMonths <= 1 && totalMonths > 0,
    isExpired: remainingMonths === 0,
  };
}

/**
 * Compute a complete, structured Monthly Service Delivery Report for one client & cycle.
 * Separates:
 *  - Package services (with Package Qty, Extra Qty added on same service, Delivered, Pending)
 *  - Standalone Extra / Add-On services (one-time or separate extra items)
 */
export function computeMonthlyServiceReport({
  client = {},
  cycleMeta = {},
  services = [],
  deliverables = [],
}) {
  const serviceMap = new Map();
  const extraServicesMap = new Map();

  // Seed rows from client's configured services
  services.forEach((svc) => {
    const qty = Math.max(0, parseInt(svc.quantity, 10) || 0);
    const entry = {
      serviceId: svc.id,
      serviceName: svc.name || 'Service',
      packageQty: svc.isAddOn ? 0 : qty,
      extraQty: svc.isAddOn ? qty : 0,
      deliveredQty: 0,
      extraDeliveredQty: 0,
      skippedQty: 0,
      pendingQty: 0,
      isStandaloneExtra: Boolean(svc.isAddOn),
    };
    if (svc.isAddOn) {
      extraServicesMap.set(svc.id, entry);
    } else {
      serviceMap.set(svc.id, entry);
    }
  });

  // Aggregate actual deliverables
  deliverables.forEach((d) => {
    const key = d.serviceId || `name__${String(d.serviceName || '').toLowerCase()}`;
    const isDone = d.status === 'published';
    const isSkipped = d.status === 'skipped';
    const isExtraUnit = Boolean(d.isExtraUnit);
    const isStandaloneExtra = Boolean(d.isAddOn) && !isExtraUnit && !serviceMap.has(key);

    if (isStandaloneExtra) {
      if (!extraServicesMap.has(key)) {
        extraServicesMap.set(key, {
          serviceId: d.serviceId || key,
          serviceName: d.serviceName || d.title || 'Extra Service',
          packageQty: 0,
          extraQty: 0,
          deliveredQty: 0,
          extraDeliveredQty: 0,
          skippedQty: 0,
          pendingQty: 0,
          isStandaloneExtra: true,
        });
      }
      const row = extraServicesMap.get(key);
      row.extraQty = Math.max(row.extraQty, row._seenCount ? row._seenCount + 1 : 1);
      row._seenCount = (row._seenCount || 0) + 1;
      if (isDone) row.deliveredQty += 1;
      else if (isSkipped) row.skippedQty += 1;
      return;
    }

    if (!serviceMap.has(key)) {
      serviceMap.set(key, {
        serviceId: d.serviceId || key,
        serviceName: d.serviceName || d.title || 'Service',
        packageQty: 0,
        extraQty: 0,
        deliveredQty: 0,
        extraDeliveredQty: 0,
        skippedQty: 0,
        pendingQty: 0,
        isStandaloneExtra: false,
      });
    }
    const row = serviceMap.get(key);
    if (isExtraUnit) {
      row.extraQty += 1;
      if (isDone) row.extraDeliveredQty += 1;
    } else {
      row._pkgSeen = (row._pkgSeen || 0) + 1;
      row.packageQty = Math.max(row.packageQty, row._pkgSeen);
    }
    if (isDone) row.deliveredQty += 1;
    else if (isSkipped) row.skippedQty += 1;
  });

  const packageRows = Array.from(serviceMap.values()).map((r) => {
    const totalQty = r.packageQty + r.extraQty;
    const pendingQty = Math.max(0, totalQty - r.deliveredQty - r.skippedQty);
    const effectiveTotal = Math.max(0, totalQty - r.skippedQty);
    const completionPct = effectiveTotal > 0 ? Math.min(100, Math.round((r.deliveredQty / effectiveTotal) * 100)) : 0;
    return {
      serviceId: r.serviceId,
      serviceName: r.serviceName,
      packageQty: r.packageQty,
      extraQty: r.extraQty,
      totalQty,
      deliveredQty: r.deliveredQty,
      extraDeliveredQty: r.extraDeliveredQty,
      skippedQty: r.skippedQty,
      pendingQty,
      completionPct,
    };
  });

  const extraServiceRows = Array.from(extraServicesMap.values()).map((r) => {
    const qty = r.extraQty;
    const pendingQty = Math.max(0, qty - r.deliveredQty - r.skippedQty);
    const effectiveTotal = Math.max(0, qty - r.skippedQty);
    const completionPct = effectiveTotal > 0 ? Math.min(100, Math.round((r.deliveredQty / effectiveTotal) * 100)) : 0;
    return {
      serviceId: r.serviceId,
      serviceName: r.serviceName,
      qty,
      deliveredQty: r.deliveredQty,
      skippedQty: r.skippedQty,
      pendingQty,
      completionPct,
    };
  });

  const totalPackageCommitted = packageRows.reduce((s, r) => s + r.packageQty, 0);
  const totalExtraUnits = packageRows.reduce((s, r) => s + r.extraQty, 0);
  const totalStandaloneExtras = extraServiceRows.reduce((s, r) => s + r.qty, 0);
  const totalCommittedAll = totalPackageCommitted + totalExtraUnits + totalStandaloneExtras;
  const totalDelivered =
    packageRows.reduce((s, r) => s + r.deliveredQty, 0) +
    extraServiceRows.reduce((s, r) => s + r.deliveredQty, 0);
  const totalSkipped =
    packageRows.reduce((s, r) => s + r.skippedQty, 0) +
    extraServiceRows.reduce((s, r) => s + r.skippedQty, 0);
  const totalPending = Math.max(0, totalCommittedAll - totalDelivered - totalSkipped);
  const effectiveAll = Math.max(0, totalCommittedAll - totalSkipped);
  const completionPct = effectiveAll > 0 ? Math.min(100, Math.round((totalDelivered / effectiveAll) * 100)) : 0;

  return {
    clientId: client.id || '',
    clientName: client.name || 'Client',
    cycleId: cycleMeta.cycleId || cycleMeta.cycle || '',
    cycleKey: cycleMeta.cycleKey || cycleMeta.cycle || '',
    cycleLabel: cycleMeta.label || (cycleMeta.cycle ? formatCycleLabel(cycleMeta.cycle) : 'Current Month'),
    startDate: cycleMeta.startDate || '',
    endDate: cycleMeta.endDate || '',
    packageRows,
    extraServiceRows,
    summary: {
      totalPackageCommitted,
      totalExtraUnits,
      totalStandaloneExtras,
      totalExtrasAll: totalExtraUnits + totalStandaloneExtras,
      totalCommittedAll,
      totalDelivered,
      totalSkipped,
      totalPending,
      completionPct,
    },
  };
}

