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

