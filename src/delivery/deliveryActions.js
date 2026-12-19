import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  advanceStageState,
  backScheduleStages,
  buildCycleDeliverables,
  buildExtraUnitDeliverables,
  buildRangeCycleDeliverables,
  computeBillingWindow,
  computeMonthlyServiceReport,
  computeRisk,
  formatCycle,
  makeStageTaskId,
  replanAfterDelay,
  rewindToStage,
  toDateStr,
} from './engine';
import { DEFAULT_OFF_CONFIG, normalizeWorkUrl, resolveTemplateForService } from './templates';

/**
 * Load Admin-configured off-days + multi-service stage workflows + service catalog.
 */
export async function loadDeliveryConfig() {
  try {
    const snap = await getDoc(doc(db, 'system', 'deliveryConfig'));
    if (snap.exists()) {
      const data = snap.data();
      return {
        weeklyOffDays: Array.isArray(data.weeklyOffDays) ? data.weeklyOffDays : [],
        customOffDates: Array.isArray(data.customOffDates) ? data.customOffDates : [],
        busyBlocks: Array.isArray(data.busyBlocks) ? data.busyBlocks : [],
        stageWorkflows: Array.isArray(data.stageWorkflows) ? data.stageWorkflows : [],
        serviceCatalog: Array.isArray(data.serviceCatalog) ? data.serviceCatalog : [],
      };
    }
  } catch (err) {
    console.warn('[Delivery] loadDeliveryConfig failed:', err?.message);
  }
  return { ...DEFAULT_OFF_CONFIG, busyBlocks: [], stageWorkflows: [], serviceCatalog: [] };
}

export async function saveDeliveryConfig(offConfig, updatedBy = 'Admin') {
  const payload = {
    weeklyOffDays: Array.isArray(offConfig.weeklyOffDays) ? offConfig.weeklyOffDays : [],
    customOffDates: Array.isArray(offConfig.customOffDates) ? offConfig.customOffDates : [],
    busyBlocks: Array.isArray(offConfig.busyBlocks) ? offConfig.busyBlocks : [],
    updatedAt: Date.now(),
    updatedBy,
  };
  if (Array.isArray(offConfig.stageWorkflows)) {
    payload.stageWorkflows = offConfig.stageWorkflows;
  }
  if (Array.isArray(offConfig.serviceCatalog)) {
    payload.serviceCatalog = offConfig.serviceCatalog;
  }
  await setDoc(doc(db, 'system', 'deliveryConfig'), payload, { merge: true });
}

export async function saveStageWorkflowsConfig({ stageWorkflows, serviceCatalog }, updatedBy = 'Admin') {
  const payload = {
    updatedAt: Date.now(),
    updatedBy,
  };
  if (Array.isArray(stageWorkflows)) payload.stageWorkflows = stageWorkflows;
  if (Array.isArray(serviceCatalog)) payload.serviceCatalog = serviceCatalog;
  await setDoc(doc(db, 'system', 'deliveryConfig'), payload, { merge: true });
}

/**
 * Sync the currently active stage of a deliverable to the global `tasks` collection
 * so it automatically shows up in My Day, EvoBoard, Calendar, and Work Alarms.
 */
export async function syncActiveStageTask(deliverable) {
  if (!deliverable?.id || !Array.isArray(deliverable.stages)) return;

  const activeStage = deliverable.stages.find(
    (s) => s.key === deliverable.currentStage && (s.status === 'active' || s.status === 'pending_verify')
  );

  // Mark any previously created stage tasks for done/skipped stages as Done
  for (const st of deliverable.stages) {
    if (st.status === 'done' || st.status === 'skipped') {
      const tid = makeStageTaskId(deliverable.id, st.key);
      try {
        await updateDoc(doc(db, 'tasks', tid), {
          status: 'Done',
          completedAt: st.doneAt || Date.now(),
          workLink: st.workLink || '',
        });
      } catch {
        // Task may not exist yet — safe to ignore
      }
    }
  }

  // Only push active stage to EvoBoard/tasks once an owner is assigned (keeps EvoBoard clutter-free)
  if (!activeStage || !activeStage.ownerId || deliverable.status === 'published' || deliverable.status === 'skipped') return;

  const taskId = makeStageTaskId(deliverable.id, activeStage.key);
  const taskName = `[${deliverable.clientName}] ${deliverable.title} — ${activeStage.label}`;
  await setDoc(
    doc(db, 'tasks', taskId),
    {
      type: 'delivery_stage',
      deliverableId: deliverable.id,
      stageKey: activeStage.key,
      stageLabel: activeStage.label,
      cycle: deliverable.cycle,
      clientId: deliverable.clientId,
      clientName: deliverable.clientName,
      serviceName: deliverable.serviceName,
      taskName,
      customName: taskName,
      assigneeId: activeStage.ownerId || null,
      dueDate: activeStage.dueDate || deliverable.publishDate || null,
      priority: deliverable.risk === 'late' ? 'High' : 'Medium',
      status: activeStage.status === 'pending_verify' ? 'In Progress' : 'To Do',
      workLink: activeStage.workLink || '',
      needsVerify: Boolean(activeStage.needsVerify),
      updatedAt: Date.now(),
      createdAt: deliverable.createdAt || Date.now(),
    },
    { merge: true }
  );
}

/**
 * Generate monthly deliverables for ALL active clients for `cycle` (idempotent — never duplicates).
 * Returns count of newly created deliverables.
 */
export async function generateMonthlyCycle(cycle, { offConfig, existingIdsSet } = {}) {
  const cfg = offConfig || (await loadDeliveryConfig());
  const clientsSnap = await getDocs(collection(db, 'clients'));
  const existingIds = existingIdsSet || new Set();

  if (!existingIdsSet) {
    const existSnap = await getDocs(query(collection(db, 'deliverables'), where('cycle', '==', cycle)));
    existSnap.forEach((d) => existingIds.add(d.id));
  }

  let createdCount = 0;
  const toSyncTasks = [];

  for (const clientDoc of clientsSnap.docs) {
    const client = { id: clientDoc.id, ...clientDoc.data() };
    if (client.status === 'Closed' || client.status === 'Paused') continue;

    const servicesSnap = await getDocs(collection(db, `clients/${client.id}/services`));
    if (servicesSnap.empty) continue;

    let batch = writeBatch(db);
    let batchOps = 0;

    for (const svcDoc of servicesSnap.docs) {
      const service = { id: svcDoc.id, ...svcDoc.data() };
      const cadence = service.cadence || 'monthly';
      // One-time services only generate in their startMonth (or current cycle if never generated)
      if (cadence === 'one_time' && service.generatedCycle && service.generatedCycle !== cycle) {
        continue;
      }

      const items = buildCycleDeliverables({
        client,
        service,
        cycle,
        offConfig: cfg,
        flexibleDates: true,
      });

      let anyNewForService = false;
      for (const item of items) {
        if (existingIds.has(item.id)) continue;
        anyNewForService = true;
        existingIds.add(item.id);
        const now = Date.now();
        const fullDoc = {
          ...item,
          risk: computeRisk(item, new Date()),
          createdAt: now,
          updatedAt: now,
          alertedAt: {},
        };
        batch.set(doc(db, 'deliverables', item.id), fullDoc);
        toSyncTasks.push(fullDoc);
        batchOps++;
        createdCount++;

        if (batchOps >= 400) {
          await batch.commit();
          batch = writeBatch(db);
          batchOps = 0;
        }
      }

      if (cadence === 'one_time' && anyNewForService) {
        batch.update(doc(db, `clients/${client.id}/services`, service.id), { generatedCycle: cycle });
        batchOps++;
      }
    }

    if (batchOps > 0) {
      await batch.commit();
    }
  }

  // Sync first active stage task for newly created deliverables
  for (const deliv of toSyncTasks) {
    await syncActiveStageTask(deliv);
  }

  return createdCount;
}

/**
 * Create a single ad-hoc / add-on deliverable for a client in `cycle`.
 */
export async function createAddOnDeliverable({
  client,
  title,
  serviceName,
  templateId,
  customStages = null,
  cycle,
  publishDate = '',
  description = '',
  isAddOn = true,
  stageOwners = {},
  offConfig,
  createdBy = null,
}) {
  const safeClient = client && client.id ? client : { id: 'internal', name: 'Internal / Office' };
  const cfg = offConfig || (await loadDeliveryConfig());
  const tpl = resolveTemplateForService({
    serviceName: serviceName || title,
    templateId,
    customWorkflows: cfg.stageWorkflows,
  });
  const pubDate = String(publishDate || '').trim();
  const stageDefs = Array.isArray(customStages) && customStages.length > 0 ? customStages : tpl.stages;
  const stages = backScheduleStages(pubDate, stageDefs, cfg, stageOwners);
  const now = Date.now();
  const useCycle = cycle || (pubDate ? pubDate.slice(0, 7) : formatCycle(new Date()));
  const id = `addon_${safeClient.id.slice(0, 12)}_${useCycle}_${now}`;

  const docData = {
    id,
    clientId: safeClient.id === 'internal' ? null : safeClient.id,
    clientName: safeClient.name || 'Internal / Office',
    serviceId: 'addon',
    serviceName: serviceName || title || 'Extra Service',
    templateId: tpl.id,
    cycle: useCycle,
    seq: 1,
    title: title || serviceName || 'Extra Deliverable',
    description: String(description || '').trim(),
    isAddOn: Boolean(isAddOn),
    cadence: 'one_time',
    publishDate: pubDate,
    status: stages[0]?.ownerId ? 'in_progress' : 'planned',
    currentStage: stages[0]?.key || null,
    stages,
    risk: 'on_track',
    delayLog: [],
    publishedLink: '',
    skipReason: '',
    createdBy,
    createdAt: now,
    updatedAt: now,
    alertedAt: {},
  };
  docData.risk = computeRisk(docData, new Date());

  await setDoc(doc(db, 'deliverables', id), docData);
  await syncActiveStageTask(docData);
  return docData;
}

/**
 * Update a stage: complete ('done'), skip ('skip'), submit for verification ('submit_for_verify'),
 * approve ('verify_approve'), or request changes ('request_changes').
 */
export async function performStageAction({
  deliverable,
  stageKey,
  action,
  workLink = '',
  notes = '',
  reason = '',
  feedback = '',
  byUid = null,
  byName = 'Team',
  sendNotification,
}) {
  const cleanLink = normalizeWorkUrl(workLink);
  const updated = advanceStageState(deliverable, stageKey, action, {
    workLink: cleanLink || undefined,
    notes,
    reason,
    feedback,
    byUid,
    now: Date.now(),
  });
  updated.risk = computeRisk(updated, new Date());

  await updateDoc(doc(db, 'deliverables', deliverable.id), {
    stages: updated.stages,
    currentStage: updated.currentStage,
    status: updated.status,
    risk: updated.risk,
    publishedLink: updated.publishedLink || '',
    publishedAt: updated.publishedAt || null,
    updatedAt: updated.updatedAt,
  });

  await syncActiveStageTask(updated);

  if (sendNotification) {
    const doneStage = (deliverable.stages || []).find((s) => s.key === stageKey);
    const nextStage = (updated.stages || []).find((s) => s.key === updated.currentStage);

    if (action === 'submit_for_verify') {
      sendNotification({
        title: `Verify: ${deliverable.clientName}`,
        body: `${byName} submitted "${doneStage?.label}" for ${deliverable.title}. Tap to review.`,
        module: 'delivery',
        targetUid: 'admin',
        type: 'info',
      });
    } else if (action === 'request_changes' && doneStage?.ownerId) {
      sendNotification({
        title: `Changes Requested: ${deliverable.clientName}`,
        body: `${deliverable.title} (${doneStage.label}): ${feedback || 'Please revise and re-submit.'}`,
        module: 'delivery',
        targetUid: doneStage.ownerId,
        type: 'warning',
      });
    } else if (updated.status === 'published') {
      sendNotification({
        title: `Delivered: ${deliverable.clientName}`,
        body: `${deliverable.title} is now published!`,
        module: 'delivery',
        targetUid: 'admin',
        type: 'success',
      });
    } else if (nextStage?.ownerId && nextStage.ownerId !== byUid) {
      sendNotification({
        title: `Your Turn: ${deliverable.clientName}`,
        body: `${doneStage?.label} finished for ${deliverable.title}. "${nextStage.label}"${nextStage.dueDate ? ` is due ${nextStage.dueDate}` : ' is ready now'}.`,
        module: 'myday',
        targetUid: nextStage.ownerId,
        type: 'info',
      });
    }
  }

  return updated;
}

/**
 * Reassign a stage's owner (and sync the linked task).
 */
export async function reassignDeliverableStage(deliverable, stageKey, newOwnerId, sendNotification) {
  const stages = (deliverable.stages || []).map((st) =>
    st.key === stageKey ? { ...st, ownerId: newOwnerId || null } : st
  );
  const updated = { ...deliverable, stages, updatedAt: Date.now() };
  await updateDoc(doc(db, 'deliverables', deliverable.id), {
    stages,
    updatedAt: updated.updatedAt,
  });
  await syncActiveStageTask(updated);

  const stageObj = stages.find((s) => s.key === stageKey);
  if (sendNotification && newOwnerId && stageObj) {
    sendNotification({
      title: `Assigned: ${deliverable.clientName}`,
      body: `You are now assigned "${stageObj.label}" for ${deliverable.title}${stageObj.dueDate ? ` (due ${stageObj.dueDate})` : ''}.`,
      module: 'myday',
      targetUid: newOwnerId,
      type: 'info',
    });
  }
  return updated;
}

/**
 * Update or clear a specific stage's due date (Admin sets dates per stage, never forced!).
 */
export async function updateStageDueDate(deliverable, stageKey, newDueDate) {
  const cleanDate = String(newDueDate || '').trim();
  const stages = (deliverable.stages || []).map((st) =>
    st.key === stageKey ? { ...st, dueDate: cleanDate } : st
  );
  const isLastStage = stages.length > 0 && stages[stages.length - 1].key === stageKey;
  const updated = {
    ...deliverable,
    stages,
    publishDate: isLastStage ? cleanDate : deliverable.publishDate || '',
    updatedAt: Date.now(),
  };
  updated.risk = computeRisk(updated, new Date());
  await updateDoc(doc(db, 'deliverables', deliverable.id), {
    stages,
    publishDate: updated.publishDate,
    risk: updated.risk,
    updatedAt: updated.updatedAt,
  });
  await syncActiveStageTask(updated);
  return updated;
}

/**
 * 1-Tap Bulk Assign: assign a teammate to the current active stage of ALL unassigned items
 * matching a client + service (e.g. assign all 7 Graphics for Royal Shining to Maidul in 1 tap!).
 */
export async function bulkAssignServiceDeliverables({
  deliverables = [],
  clientId,
  serviceName,
  newOwnerId,
  sendNotification,
}) {
  if (!newOwnerId || !Array.isArray(deliverables)) return 0;
  const targetSvc = String(serviceName || '').trim().toLowerCase();
  const matches = deliverables.filter((d) => {
    if (d.status === 'published' || d.status === 'skipped') return false;
    if (clientId && d.clientId !== clientId) return false;
    if (targetSvc && String(d.serviceName || '').trim().toLowerCase() !== targetSvc) return false;
    const activeSt = (d.stages || []).find((s) => s.key === d.currentStage);
    return activeSt && !activeSt.ownerId;
  });

  if (matches.length === 0) return 0;
  const now = Date.now();
  const batch = writeBatch(db);
  const updatedDocs = [];

  matches.forEach((d) => {
    const stages = (d.stages || []).map((st) =>
      st.key === d.currentStage ? { ...st, ownerId: newOwnerId } : st
    );
    batch.update(doc(db, 'deliverables', d.id), { stages, updatedAt: now });
    updatedDocs.push({ ...d, stages, updatedAt: now });
  });
  await batch.commit();

  for (const ud of updatedDocs) {
    await syncActiveStageTask(ud);
  }

  if (sendNotification) {
    sendNotification({
      title: `Assigned ${matches.length} Items`,
      body: `You were assigned ${matches.length} × ${serviceName || 'Deliverables'} (${matches[0]?.clientName || 'Client'}).`,
      module: 'myday',
      targetUid: newOwnerId,
      type: 'info',
    });
  }
  return matches.length;
}

/**
 * Rename a deliverable's title (Admin/Manager) and immediately sync the new name to EvoBoard & My Day.
 */
export async function renameDeliverable(deliverable, newTitle) {
  const clean = String(newTitle || '').trim();
  if (!deliverable?.id || !clean) return deliverable;
  const now = Date.now();
  await updateDoc(doc(db, 'deliverables', deliverable.id), {
    title: clean,
    updatedAt: now,
  });
  const updated = { ...deliverable, title: clean, updatedAt: now };
  await syncActiveStageTask(updated);
  return updated;
}

/**
 * Rewind/return a deliverable (even if already published/done) to ANY stage
 * and re-sync the active stage task back to My Day & EvoBoard.
 */
export async function rewindDeliverableToStage({
  deliverable,
  targetStageKey,
  reason = '',
  byUid = null,
  byName = 'Admin',
  sendNotification,
}) {
  const updated = rewindToStage(deliverable, targetStageKey, {
    reason: reason || 'Returned for revision',
    byUid,
    byName,
    now: Date.now(),
  });
  updated.risk = computeRisk(updated, new Date());

  await updateDoc(doc(db, 'deliverables', deliverable.id), {
    stages: updated.stages,
    currentStage: updated.currentStage,
    status: updated.status,
    risk: updated.risk,
    publishedAt: null,
    skipReason: '',
    reopenLog: updated.reopenLog || [],
    updatedAt: updated.updatedAt,
  });

  await syncActiveStageTask(updated);

  const stageObj = (updated.stages || []).find((s) => s.key === targetStageKey);
  if (sendNotification && stageObj?.ownerId) {
    sendNotification({
      title: `Returned for Redo: ${deliverable.clientName}`,
      body: `${deliverable.title} returned to "${stageObj.label}": ${reason || 'Revision needed'}.`,
      module: 'evoboard',
      targetUid: stageObj.ownerId,
      type: 'warning',
    });
  }
  return updated;
}

/**
 * Edit a specific stage's dueDate or label (Admin/Manager) and sync to EvoBoard/MyDay.
 */
export async function updateDeliverableStageFields(deliverable, stageKey, patch) {
  const now = Date.now();
  const stages = (deliverable.stages || []).map((st) =>
    st.key === stageKey ? { ...st, ...patch } : st
  );
  const lastDue = stages[stages.length - 1]?.dueDate || deliverable.publishDate;
  const updated = { ...deliverable, stages, publishDate: lastDue, updatedAt: now };
  updated.risk = computeRisk(updated, new Date());
  await updateDoc(doc(db, 'deliverables', deliverable.id), {
    stages,
    publishDate: lastDue,
    risk: updated.risk,
    updatedAt: now,
  });
  await syncActiveStageTask(updated);
  return updated;
}

/**
 * Permanently delete a deliverable and clean up any linked stage tasks.
 */
export async function deleteDeliverable(deliverable) {
  if (!deliverable?.id) return;
  for (const st of deliverable.stages || []) {
    const tid = makeStageTaskId(deliverable.id, st.key);
    try {
      await deleteDoc(doc(db, 'tasks', tid));
    } catch {
      // task may not exist
    }
  }
  await deleteDoc(doc(db, 'deliverables', deliverable.id));
}

/**
 * Skip an entire deliverable for this month with a logged reason.
 */
export async function skipDeliverable(deliverable, reason = 'Skipped by Admin') {
  const now = Date.now();
  await updateDoc(doc(db, 'deliverables', deliverable.id), {
    status: 'skipped',
    risk: 'done',
    skipReason: reason,
    updatedAt: now,
  });
  // Close any active stage task
  if (deliverable.currentStage) {
    const tid = makeStageTaskId(deliverable.id, deliverable.currentStage);
    try {
      await updateDoc(doc(db, 'tasks', tid), { status: 'Done', completedAt: now });
    } catch {
      // ignore if not created
    }
  }
}

/**
 * Report a real-world delay on a stage, auto-replan downstream stages, log reason, and notify affected owners.
 */
export async function reportStageDelay({
  deliverable,
  stageKey,
  shiftDays,
  category,
  reason = '',
  offConfig,
  byUid = null,
  byName = 'Team',
  sendNotification,
}) {
  const cfg = offConfig || (await loadDeliveryConfig());
  const { updated, newPublishDate, pushesPastMonth } = replanAfterDelay(
    deliverable,
    stageKey,
    shiftDays,
    cfg
  );

  const now = Date.now();
  const delayEntry = {
    stage: stageKey,
    category: category || 'Other',
    reason: String(reason || '').trim(),
    shiftDays: Math.max(1, parseInt(shiftDays, 10) || 1),
    oldPublishDate: deliverable.publishDate || '',
    newPublishDate,
    pushesPastMonth,
    byUid,
    byName,
    at: now,
  };

  const nextDelayLog = [...(deliverable.delayLog || []), delayEntry];
  const nextRisk = computeRisk(updated, new Date());

  await updateDoc(doc(db, 'deliverables', deliverable.id), {
    stages: updated.stages,
    publishDate: newPublishDate,
    risk: nextRisk,
    delayLog: nextDelayLog,
    updatedAt: now,
  });

  const finalDoc = {
    ...updated,
    risk: nextRisk,
    delayLog: nextDelayLog,
    updatedAt: now,
  };
  await syncActiveStageTask(finalDoc);

  if (sendNotification) {
    const stageObj = (updated.stages || []).find((s) => s.key === stageKey);
    sendNotification({
      title: `Delay Re-planned: ${deliverable.clientName}`,
      body: `${deliverable.title} (${stageObj?.label || stageKey}) shifted +${delayEntry.shiftDays}d — ${delayEntry.category}.${pushesPastMonth ? ' ⚠️ Moves past month end!' : ''}`,
      module: 'delivery',
      targetUid: 'admin',
      type: 'warning',
    });

    // Notify downstream stage owners
    const idx = (updated.stages || []).findIndex((s) => s.key === stageKey);
    const notified = new Set([byUid]);
    for (let i = idx + 1; i < (updated.stages || []).length; i++) {
      const st = updated.stages[i];
      if (st.ownerId && !notified.has(st.ownerId)) {
        notified.add(st.ownerId);
        sendNotification({
          title: `Schedule Shifted: ${deliverable.clientName}`,
          body: `${deliverable.title} — your "${st.label}" step moved to ${st.dueDate} (${delayEntry.category}).`,
          module: 'delivery',
          targetUid: st.ownerId,
          type: 'info',
        });
      }
    }
  }

  return { deliverable: finalDoc, newPublishDate, pushesPastMonth };
}

/**
 * Update editable metadata on an existing deliverable (title, description, client, Package/Extra, stages).
 */
export async function updateDeliverableDetails(deliverable, patch = {}) {
  if (!deliverable?.id) return null;
  const now = Date.now();
  const next = {
    ...deliverable,
    ...patch,
    updatedAt: now,
  };
  next.risk = computeRisk(next, new Date());
  const updatePayload = { updatedAt: now, risk: next.risk };
  ['title', 'description', 'clientId', 'clientName', 'isAddOn', 'publishDate', 'stages', 'currentStage', 'status'].forEach((k) => {
    if (patch[k] !== undefined) updatePayload[k] = patch[k];
  });
  await updateDoc(doc(db, 'deliverables', deliverable.id), updatePayload);
  await syncActiveStageTask(next);
  return next;
}

/**
 * Sync existing untouched deliverables when Admin edits a client's service (name, Package/Extra, stages).
 */
export async function syncEditedServiceDeliverables(clientId, serviceId, updatedService, cycle) {
  if (!clientId || !serviceId) return 0;
  const useCycle = cycle || formatCycle(new Date());
  const snap = await getDocs(
    query(
      collection(db, 'deliverables'),
      where('clientId', '==', clientId),
      where('cycle', '==', useCycle)
    )
  );
  const batch = writeBatch(db);
  let count = 0;
  const now = Date.now();
  snap.forEach((d) => {
    const data = d.data();
    if (data.serviceId !== serviceId || data.status === 'published') return;
    const seq = data.seq || 1;
    const patch = {
      serviceName: updatedService.name,
      title: `${updatedService.name} #${seq}`,
      isAddOn: Boolean(updatedService.isAddOn),
      updatedAt: now,
    };
    batch.update(doc(db, 'deliverables', d.id), patch);
    count++;
  });
  if (count > 0) await batch.commit();
  return count;
}

/**
 * Remove untouched (not published) deliverables when Admin deletes a service from a client.
 */
export async function cleanupRemovedServiceDeliverables(clientId, serviceId, cycle) {
  if (!clientId || !serviceId) return 0;
  const useCycle = cycle || formatCycle(new Date());
  const snap = await getDocs(
    query(
      collection(db, 'deliverables'),
      where('clientId', '==', clientId),
      where('cycle', '==', useCycle)
    )
  );
  const batch = writeBatch(db);
  let count = 0;
  snap.forEach((d) => {
    const data = d.data();
    if (data.serviceId !== serviceId || data.status === 'published') return;
    const anyDone = (data.stages || []).some((s) => s.status === 'done');
    if (!anyDone) {
      batch.delete(doc(db, 'deliverables', d.id));
      count++;
    }
  });
  if (count > 0) await batch.commit();
  return count;
}

/**
 * Save or update a client's strategic roadmap in `client_roadmaps/{clientId}`.
 */
export async function saveClientRoadmap(clientId, roadmapData, updatedBy = 'Admin') {
  if (!clientId) return;
  await setDoc(
    doc(db, 'client_roadmaps', clientId),
    {
      ...roadmapData,
      clientId,
      updatedAt: Date.now(),
      updatedBy,
    },
    { merge: true }
  );
}

/**
 * Persist a client's Monthly Service Delivery Report snapshot in `monthly_service_reports/{clientId}__{cycleId}`
 * so Admins can inspect any past or current month reliably from Client Details or ReportsPage.
 */
export async function saveMonthlyReportSnapshot(clientId, cycleId, reportData, updatedBy = 'Admin') {
  if (!clientId || !cycleId) return null;
  const safeId = `${String(clientId).replace(/[^a-zA-Z0-9_-]/g, '_')}__${String(cycleId).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const payload = {
    ...reportData,
    id: safeId,
    clientId,
    cycleId,
    savedAt: Date.now(),
    updatedBy,
  };
  await setDoc(doc(db, 'monthly_service_reports', safeId), payload, { merge: true });
  return payload;
}

/**
 * Start a new mid-month (or calendar-month) Service Cycle for a specific client directly from Client Details.
 * Creates `clients/{clientId}/cycles/{cycleId}`, generates deliverables for `[startDate..endDate]`,
 * and saves the initial Monthly Service Report snapshot.
 */
export async function startClientServiceCycle({
  client,
  startDate,
  endDate = '',
  monthNumber = null,
  services = null,
  offConfig = null,
  flexibleDates = false,
  createdBy = 'Admin',
}) {
  if (!client?.id) return { cycleMeta: null, createdCount: 0 };
  const cfg = offConfig || (await loadDeliveryConfig());
  const windowMeta = computeBillingWindow(startDate, endDate);
  const now = Date.now();

  const clientServices = Array.isArray(services)
    ? services
    : (await getDocs(collection(db, `clients/${client.id}/services`))).docs.map((d) => ({ id: d.id, ...d.data() }));

  const existingCyclesSnap = await getDocs(collection(db, `clients/${client.id}/cycles`));
  const resolvedMonthNum = monthNumber || existingCyclesSnap.size + 1;

  const cycleMeta = {
    id: windowMeta.cycleId,
    cycleId: windowMeta.cycleId,
    cycleKey: windowMeta.cycleKey,
    startDate: windowMeta.startDate,
    endDate: windowMeta.endDate,
    label: windowMeta.label,
    monthNumber: resolvedMonthNum,
    status: 'active',
    createdAt: now,
    createdBy,
  };

  await setDoc(doc(db, `clients/${client.id}/cycles`, windowMeta.cycleId), cycleMeta, { merge: true });

  // Generate deliverables for all monthly services in this client's package (idempotent)
  const existingSnap = await getDocs(
    query(collection(db, 'deliverables'), where('clientId', '==', client.id))
  );
  const existingIds = new Set();
  const cycleDeliverables = [];
  existingSnap.forEach((d) => {
    existingIds.add(d.id);
    const data = d.data();
    if (data.cycleId === windowMeta.cycleId) {
      cycleDeliverables.push({ id: d.id, ...data });
    }
  });

  let createdCount = 0;
  let batch = writeBatch(db);
  let batchOps = 0;
  const toSync = [];

  for (const svc of clientServices) {
    if (svc.cadence === 'one_time' && svc.oneTimeGenerated) continue;
    const items = buildRangeCycleDeliverables({
      client,
      service: svc,
      cycleId: windowMeta.cycleId,
      cycleKey: windowMeta.cycleKey,
      startDate: windowMeta.startDate,
      endDate: windowMeta.endDate,
      offConfig: cfg,
      customTemplates: cfg.stageWorkflows,
      flexibleDates,
    });
    for (const item of items) {
      if (existingIds.has(item.id)) continue;
      const payload = { ...item, createdAt: now, updatedAt: now };
      batch.set(doc(db, 'deliverables', item.id), payload);
      batchOps++;
      createdCount++;
      existingIds.add(item.id);
      cycleDeliverables.push(payload);
      toSync.push(payload);
      if (batchOps >= 400) {
        await batch.commit();
        batch = writeBatch(db);
        batchOps = 0;
      }
    }
  }
  if (batchOps > 0) await batch.commit();
  for (const d of toSync) {
    await syncActiveStageTask(d).catch(() => {});
  }

  // Save initial Monthly Service Report snapshot
  const report = computeMonthlyServiceReport({
    client,
    cycleMeta,
    services: clientServices,
    deliverables: cycleDeliverables,
  });
  await saveMonthlyReportSnapshot(client.id, windowMeta.cycleId, report, createdBy);

  return { cycleMeta, createdCount, report };
}

/**
 * Add `+extraCount` extra deliverables directly under an EXISTING package service
 * (e.g. +2 extra Graphics on `Graphics × 7`) without creating a new service name.
 */
export async function addExtraUnitsToService({
  client,
  service,
  cycleKey,
  cycleId = '',
  startDate = '',
  endDate = '',
  extraCount = 1,
  note = '',
  offConfig = null,
  byName = 'Admin',
}) {
  if (!client?.id || !service?.id) return [];
  const cfg = offConfig || (await loadDeliveryConfig());
  const useCycle = cycleKey || formatCycle(new Date());
  const useCycleId = cycleId || useCycle;
  const now = Date.now();

  const existingSnap = await getDocs(
    query(collection(db, 'deliverables'), where('clientId', '==', client.id))
  );
  let maxSeq = parseInt(service.quantity, 10) || 0;
  existingSnap.forEach((d) => {
    const data = d.data();
    if (data.serviceId === service.id && (data.cycleId === useCycleId || data.cycle === useCycle)) {
      maxSeq = Math.max(maxSeq, parseInt(data.seq, 10) || 0);
    }
  });

  const items = buildExtraUnitDeliverables({
    client,
    service,
    cycle: useCycle,
    cycleId: useCycleId,
    startDate,
    endDate,
    extraCount,
    startSeq: maxSeq + 1,
    note,
    offConfig: cfg,
    customTemplates: cfg.stageWorkflows,
    now,
  });

  const batch = writeBatch(db);
  items.forEach((item) => {
    batch.set(doc(db, 'deliverables', item.id), {
      ...item,
      createdAt: now,
      updatedAt: now,
      addedBy: byName,
    });
  });
  await batch.commit();

  for (const item of items) {
    await syncActiveStageTask(item).catch(() => {});
  }

  return items;
}

/**
 * Renew a client's contract by `addMonths` and persist the full renewal record permanently.
 */
export async function renewClientContract({
  client,
  addMonths = 1,
  note = '',
  byName = 'Admin',
}) {
  if (!client?.id) return null;
  const extra = Math.max(1, parseInt(addMonths, 10) || 1);
  const prevTotal = Math.max(1, parseInt(client.durationMonths, 10) || 1);
  const nextTotal = prevTotal + extra;
  const existingHistory = Array.isArray(client.renewalHistory) ? client.renewalHistory : [];
  const renewalEntry = {
    id: `ren_${Date.now()}`,
    renewedAt: new Date().toISOString(),
    addedMonths: extra,
    previousTotalMonths: prevTotal,
    newTotalMonths: nextTotal,
    note: String(note || '').trim(),
    byName,
  };
  const nextHistory = [renewalEntry, ...existingHistory];

  await updateDoc(doc(db, 'clients', client.id), {
    durationMonths: nextTotal,
    renewalHistory: nextHistory,
    lastRenewedAt: renewalEntry.renewedAt,
    status: 'Active',
  });

  return { durationMonths: nextTotal, renewalHistory: nextHistory, entry: renewalEntry };
}

