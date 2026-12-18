import React, { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { Plus } from 'lucide-react';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import { useNotifications } from '../contexts/NotificationContext';
import { useActivity } from '../contexts/ActivityContext';
import { useConfirm } from '../contexts/ConfirmContext';
import { isUserAdmin } from '../utils/permissions';
import { formatCycle } from './engine';
import { generateMonthlyCycle, loadDeliveryConfig } from './deliveryActions';
import UnifiedWorkStream from './UnifiedWorkStream';

/**
 * ClientAllTasksPanel — Unified Work view for a specific client.
 * Shows ALL work for this client (Package + Extra + 1-Step Tasks) using the exact same
 * UnifiedWorkStream (1-tap Done, full Admin Edit, per-stage dates, bulk assign, Drive links).
 */
export default function ClientAllTasksPanel({ client, users = [] }) {
  const { currentUser, userData } = useAuth();
  const { sendNotification } = useNotifications();
  const { logActivity } = useActivity();
  const { confirm } = useConfirm();
  const isAdmin = isUserAdmin(userData);
  const role = (userData?.role || '').toLowerCase();
  const canSeeAllTasks = isAdmin || role === 'manager' || role === 'lead' || role === 'partner';

  const [cycle, setCycle] = useState(() => formatCycle(new Date()));
  const [tasks, setTasks] = useState([]);
  const [deliverables, setDeliverables] = useState([]);
  const [offConfig, setOffConfig] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState('');

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2600);
  };

  useEffect(() => {
    loadDeliveryConfig().then(setOffConfig).catch(() => {});
  }, []);

  useEffect(() => {
    if (!client?.id) return;
    const unsubTasks = onSnapshot(
      query(collection(db, 'tasks'), where('clientId', '==', client.id)),
      (snap) => {
        const list = [];
        snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
        setTasks(list);
      },
      () => {}
    );
    const unsubDelivs = onSnapshot(
      query(
        collection(db, 'deliverables'),
        where('clientId', '==', client.id),
        where('cycle', '==', cycle)
      ),
      (snap) => {
        const list = [];
        snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
        setDeliverables(list);
      },
      () => {}
    );
    return () => {
      unsubTasks();
      unsubDelivs();
    };
  }, [client?.id, cycle]);

  const handleSyncMonth = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const added = await generateMonthlyCycle(cycle);
      showToast(added > 0 ? `Synced ${added} monthly slots` : 'All monthly slots up to date');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      {/* Quick + Give Work bar pre-linked to this client */}
      <div style={{ padding: '8px 12px 4px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
        <span style={{ fontSize: '12px', fontWeight: 800, color: '#64748B' }}>
          All work for {client?.name}
        </span>
        {canSeeAllTasks && (
          <button
            type="button"
            onClick={() =>
              window.dispatchEvent(
                new CustomEvent('open-give-work', {
                  detail: { clientId: client?.id, mode: 'single' },
                })
              )
            }
            style={{
              padding: '6px 11px',
              borderRadius: '999px',
              border: 'none',
              background: '#0066CC',
              color: '#FFFFFF',
              fontSize: '12px',
              fontWeight: 800,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              cursor: 'pointer',
            }}
          >
            <Plus size={13} /> Give Work
          </button>
        )}
      </div>

      {toast && (
        <div style={{ margin: '0 12px 6px', padding: '7px 12px', borderRadius: '10px', background: '#0F172A', color: '#FFFFFF', fontSize: '12px', fontWeight: 700, textAlign: 'center' }}>
          {toast}
        </div>
      )}

      <UnifiedWorkStream
        tasks={tasks}
        deliverables={deliverables}
        users={users}
        clients={client ? [client] : []}
        currentUser={currentUser}
        userData={userData}
        isAdmin={isAdmin}
        canSeeAllTasks={canSeeAllTasks}
        cycle={cycle}
        setCycle={setCycle}
        onSyncMonth={handleSyncMonth}
        syncing={syncing}
        offConfig={offConfig}
        sendNotification={sendNotification}
        logActivity={logActivity}
        confirm={confirm}
        onToast={showToast}
      />
    </div>
  );
}
