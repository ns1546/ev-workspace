import { useEffect, useRef } from 'react';
import { collection, doc, onSnapshot, query, updateDoc, where } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import { useNotifications } from '../contexts/NotificationContext';
import { isUserAdmin } from '../utils/permissions';
import { computeRisk, formatCycle, getNextCycle, toDateStr } from './engine';
import { generateMonthlyCycle, loadDeliveryConfig, performStageAction } from './deliveryActions';

/**
 * Background Delivery Sync Service (renders nothing).
 * 1. Ensures current month's deliverables exist for all active clients (Admin/Manager).
 * 2. Bridges tasks marked Done in My Day / EvoBoard back into Delivery Hub stages.
 * 3. Refreshes stage risk & fires deduplicated late/at-risk notifications (no Blaze Functions required).
 */
export default function DeliverySyncService() {
  const { currentUser, userData } = useAuth();
  const { sendNotification } = useNotifications();
  const hasGeneratedRef = useRef(false);
  const processingTasksRef = useRef(new Set());

  const role = (userData?.role || '').toLowerCase();
  const isManagerOrAdmin = isUserAdmin(userData) || role === 'manager' || role === 'lead';

  // 1. Auto-generate current month (and next month from the 25th) once per session for Admin/Manager
  useEffect(() => {
    if (!currentUser || !isManagerOrAdmin || hasGeneratedRef.current) return;
    hasGeneratedRef.current = true;

    (async () => {
      try {
        const now = new Date();
        const cycle = formatCycle(now);
        const offConfig = await loadDeliveryConfig();
        await generateMonthlyCycle(cycle, { offConfig });

        // From the 25th onward, pre-generate next month so planning starts early
        if (now.getDate() >= 25) {
          await generateMonthlyCycle(getNextCycle(cycle), { offConfig });
        }
      } catch (err) {
        console.warn('[DeliverySyncService] Cycle generation skipped:', err?.message);
      }
    })();
  }, [currentUser, isManagerOrAdmin]);

  // 2. Listen to delivery_stage tasks marked Done in My Day / EvoBoard and advance their deliverable stage
  useEffect(() => {
    if (!currentUser) return;
    const cycle = formatCycle(new Date());

    const deliverablesMap = new Map();
    const unsubDeliv = onSnapshot(
      query(collection(db, 'deliverables'), where('cycle', '==', cycle)),
      (snap) => {
        deliverablesMap.clear();
        const now = new Date();
        const todayKey = toDateStr(now);

        snap.forEach((d) => {
          const item = { id: d.id, ...d.data() };
          deliverablesMap.set(d.id, item);

          // 3. Risk check + deduplicated daily alert (Admin/Manager only to prevent duplicate writes)
          if (isManagerOrAdmin && item.status !== 'published' && item.status !== 'skipped') {
            const liveRisk = computeRisk(item, now);
            const alerted = item.alertedAt || {};
            const shouldAlertLate = liveRisk === 'late' && alerted.late !== todayKey;

            if (liveRisk !== item.risk || shouldAlertLate) {
              const patch = { risk: liveRisk };
              if (shouldAlertLate) {
                patch.alertedAt = { ...alerted, late: todayKey };
                const activeStage = (item.stages || []).find((s) => s.key === item.currentStage);
                if (activeStage?.ownerId) {
                  sendNotification({
                    title: `Overdue Stage: ${item.clientName}`,
                    body: `${item.title} — "${activeStage.label}" was due ${activeStage.dueDate}.`,
                    module: 'delivery',
                    targetUid: activeStage.ownerId,
                    type: 'warning',
                  });
                }
              }
              updateDoc(doc(db, 'deliverables', item.id), patch).catch(() => {});
            }
          }
        });
      },
      () => {}
    );

    const unsubTasks = onSnapshot(
      query(collection(db, 'tasks'), where('type', '==', 'delivery_stage')),
      (snap) => {
        snap.forEach((tDoc) => {
          const t = tDoc.data();
          if (!t.deliverableId || !t.stageKey) return;
          const deliv = deliverablesMap.get(t.deliverableId);
          if (!deliv) return;
          const stage = (deliv.stages || []).find((s) => s.key === t.stageKey);
          if (!stage) return;

          // Sync assignee changes made inside EvoBoard back to Delivery Hub stage
          const taskOwner = t.assigneeId || null;
          const stageOwner = stage.ownerId || null;
          if (isManagerOrAdmin && taskOwner !== stageOwner && stage.status !== 'done' && stage.status !== 'skipped') {
            const assignGuard = `assign_${deliv.id}_${t.stageKey}_${taskOwner}`;
            if (!processingTasksRef.current.has(assignGuard)) {
              processingTasksRef.current.add(assignGuard);
              const nextStages = (deliv.stages || []).map((s) =>
                s.key === t.stageKey ? { ...s, ownerId: taskOwner } : s
              );
              updateDoc(doc(db, 'deliverables', deliv.id), {
                stages: nextStages,
                updatedAt: Date.now(),
              })
                .catch(() => {})
                .finally(() => {
                  setTimeout(() => processingTasksRef.current.delete(assignGuard), 3000);
                });
            }
          }

          if (t.status !== 'Done' && t.status !== 'Completed') return;
          if (stage.status === 'done' || stage.status === 'skipped') return;

          const guardKey = `${deliv.id}_${t.stageKey}`;
          if (processingTasksRef.current.has(guardKey)) return;
          processingTasksRef.current.add(guardKey);

          const action = stage.needsVerify && !isManagerOrAdmin ? 'submit_for_verify' : 'done';
          performStageAction({
            deliverable: deliv,
            stageKey: t.stageKey,
            action,
            workLink: t.workLink || stage.workLink || '',
            notes: t.submissionNotes || '',
            byUid: currentUser.uid,
            byName: userData?.name || 'Team',
            sendNotification,
          })
            .catch(() => {})
            .finally(() => {
              setTimeout(() => processingTasksRef.current.delete(guardKey), 4000);
            });
        });
      },
      () => {}
    );

    return () => {
      unsubDeliv();
      unsubTasks();
    };
  }, [currentUser, isManagerOrAdmin, userData?.name, sendNotification]);

  return null;
}
