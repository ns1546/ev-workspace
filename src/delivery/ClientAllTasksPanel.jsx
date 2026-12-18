import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { addDoc, collection, deleteDoc, doc, onSnapshot, query, updateDoc, where } from 'firebase/firestore';
import { CheckCircle2, Edit3, ExternalLink, Plus, RotateCcw, Trash2, User, X } from 'lucide-react';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import { useNotifications } from '../contexts/NotificationContext';
import { isUserAdmin } from '../utils/permissions';
import { normalizeWorkUrl, openWorkLink } from './templates';
import AutoGrowTextarea from '../components/AutoGrowTextarea';
import MobileExpandableText from '../components/MobileExpandableText';

/**
 * ClientAllTasksPanel — Shows ALL individual/random tasks belonging to a specific client
 * with full details, clickable Drive links, Add, Edit, Delete, and Return/Redo support.
 */
export default function ClientAllTasksPanel({ client, users = [] }) {
  const { currentUser, userData } = useAuth();
  const { sendNotification } = useNotifications();
  const [tasks, setTasks] = useState([]);
  const [filter, setFilter] = useState('all'); // all | active | done
  const [modalTask, setModalTask] = useState(null); // null | { mode: 'add'|'edit', form }
  const [redoTarget, setRedoTarget] = useState(null); // task being returned for redo
  const [redoReason, setRedoReason] = useState('');
  const [saving, setSaving] = useState(false);

  const role = (userData?.role || '').toLowerCase();
  const isManager = isUserAdmin(userData) || role === 'manager' || role === 'lead';

  useEffect(() => {
    if (!client?.id) return;
    const unsub = onSnapshot(
      query(collection(db, 'tasks'), where('clientId', '==', client.id)),
      (snap) => {
        const list = [];
        snap.forEach((d) => {
          const data = { id: d.id, ...d.data() };
          if (data.type !== 'delivery_stage') list.push(data);
        });
        list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        setTasks(list);
      },
      () => {}
    );
    return () => unsub();
  }, [client?.id]);

  const userNameMap = useMemo(() => {
    const map = {};
    users.forEach((u) => {
      map[u.id] = u.name || u.email || 'Team';
    });
    return map;
  }, [users]);

  const filtered = useMemo(() => {
    return tasks.filter((t) => {
      const isDone = t.status === 'Done' || t.status === 'Completed';
      if (filter === 'active') return !isDone;
      if (filter === 'done') return isDone;
      return true;
    });
  }, [tasks, filter]);

  const openAdd = () => {
    setModalTask({
      mode: 'add',
      form: {
        taskName: '',
        details: '',
        assigneeId: '',
        priority: 'Medium',
        dueDate: '',
        workLink: '',
      },
    });
  };

  const openEdit = (t) => {
    setModalTask({
      mode: 'edit',
      id: t.id,
      form: {
        taskName: t.customName || t.taskName || t.title || t.serviceName || '',
        details: t.details || t.submissionNotes || '',
        assigneeId: t.assigneeId || '',
        priority: t.priority || 'Medium',
        dueDate: t.dueDate || '',
        workLink: t.workLink || t.assigneeLink || '',
      },
    });
  };

  const handleSaveTask = async (e) => {
    e.preventDefault();
    const f = modalTask?.form;
    if (!f || !f.taskName.trim() || saving) return;
    setSaving(true);
    try {
      const payload = {
        clientId: client.id,
        clientName: client.name || 'Client',
        taskName: f.taskName.trim(),
        customName: f.taskName.trim(),
        details: f.details.trim(),
        assigneeId: f.assigneeId || null,
        priority: f.priority || 'Medium',
        dueDate: f.dueDate || '',
        workLink: normalizeWorkUrl(f.workLink || ''),
        updatedAt: Date.now(),
      };
      if (modalTask.mode === 'add') {
        await addDoc(collection(db, 'tasks'), {
          ...payload,
          type: 'custom_task',
          status: f.assigneeId ? 'Pending' : 'To Do',
          createdBy: currentUser?.uid || null,
          createdByName: userData?.name || 'Admin',
          createdAt: Date.now(),
        });
        if (f.assigneeId) {
          sendNotification({
            title: `New Task: ${client.name}`,
            body: `Assigned: ${payload.taskName}`,
            module: 'evoboard',
            targetUid: f.assigneeId,
            type: 'info',
          });
        }
      } else {
        await updateDoc(doc(db, 'tasks', modalTask.id), payload);
      }
      setModalTask(null);
    } finally {
      setSaving(false);
    }
  };

  const handleReturnRedo = async () => {
    if (!redoTarget || saving) return;
    setSaving(true);
    try {
      const reason = redoReason.trim() || 'Returned by Admin for redo/revision';
      await updateDoc(doc(db, 'tasks', redoTarget.id), {
        status: 'Pending',
        completedAt: null,
        reopenReason: reason,
        reopenedAt: Date.now(),
        reopenedBy: userData?.name || 'Admin',
        updatedAt: Date.now(),
      });
      if (redoTarget.assigneeId) {
        sendNotification({
          title: `Task Returned: ${client.name}`,
          body: `"${redoTarget.customName || redoTarget.taskName || 'Task'}" needs redo: ${reason}`,
          module: 'myday',
          targetUid: redoTarget.assigneeId,
          type: 'warning',
        });
      }
      setRedoTarget(null);
      setRedoReason('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ padding: '12px 14px 40px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: '6px' }}>
          {[
            { key: 'all', label: `All (${tasks.length})` },
            { key: 'active', label: 'Active' },
            { key: 'done', label: 'Done' },
          ].map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              style={{
                padding: '6px 11px',
                borderRadius: '999px',
                border: filter === f.key ? '1px solid #0066CC' : '1px solid #E2E8F0',
                background: filter === f.key ? '#0066CC' : '#FFFFFF',
                color: filter === f.key ? '#FFFFFF' : '#475569',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {f.label}
            </button>
          ))}
        </div>

        {isManager && (
          <button
            type="button"
            onClick={openAdd}
            style={{ padding: '8px 12px', borderRadius: '10px', border: 'none', background: '#0066CC', color: '#FFFFFF', fontSize: '12.5px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
          >
            <Plus size={14} /> Add Task
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '28px 18px', textAlign: 'center', color: '#64748B', fontSize: '13.5px' }}>
          No individual tasks recorded for {client?.name} yet.
        </div>
      ) : (
        filtered.map((t) => {
          const isDone = t.status === 'Done' || t.status === 'Completed';
          const title = t.customName || t.taskName || t.title || t.serviceName || 'Task';
          const link = t.workLink || t.assigneeLink || '';
          return (
            <div
              key={t.id}
              style={{
                background: '#FFFFFF',
                borderRadius: '16px',
                padding: '13px 14px',
                boxShadow: '0 1px 4px rgba(15,23,42,0.05)',
                border: t.reopenReason && !isDone ? '1.5px solid #F59E0B' : '1px solid rgba(15,23,42,0.05)',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <MobileExpandableText
                    text={title}
                    title={client?.name || 'Client Task'}
                    subtitle={`${t.status || 'Pending'}${t.dueDate ? ` · Due ${t.dueDate}` : ''}`}
                    maxLines={2}
                    threshold={70}
                    fontSize={14.5}
                    fontWeight={700}
                    color={isDone ? '#64748B' : '#0F172A'}
                    textDecoration={isDone ? 'line-through' : 'none'}
                  />
                </div>
                <span style={{ fontSize: '11px', fontWeight: 700, padding: '3px 8px', borderRadius: '7px', background: isDone ? '#DCFCE7' : '#FFF7ED', color: isDone ? '#15803D' : '#C2410C', flexShrink: 0 }}>
                  {t.status || 'Pending'}
                </span>
              </div>

              {t.details && (
                <MobileExpandableText text={t.details} title={`${title} — Details`} maxLines={2} threshold={85} fontSize={12.5} color="#475569" />
              )}

              {t.reopenReason && !isDone && (
                <div style={{ padding: '6px 10px', borderRadius: '8px', background: '#FFFBEB', color: '#B45309', fontSize: '12px', fontWeight: 700 }}>
                  ↺ Returned for redo: {t.reopenReason}
                </div>
              )}

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                <span style={{ fontSize: '11px', fontWeight: 600, color: '#475569', background: '#F1F5F9', padding: '3px 8px', borderRadius: '6px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <User size={11} /> {t.assigneeId ? userNameMap[t.assigneeId] || 'Assigned' : 'Unassigned'}
                </span>
                {t.dueDate && (
                  <span style={{ fontSize: '11px', fontWeight: 600, color: '#475569', background: '#F1F5F9', padding: '3px 8px', borderRadius: '6px' }}>
                    Due {t.dueDate}
                  </span>
                )}
                {link && (
                  <button
                    type="button"
                    onClick={() => openWorkLink(link)}
                    style={{ fontSize: '11px', fontWeight: 700, color: '#0066CC', background: '#EFF6FF', border: 'none', padding: '4px 8px', borderRadius: '7px', display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
                  >
                    <ExternalLink size={11} /> Open Link
                  </button>
                )}
              </div>

              {isManager && (
                <div style={{ display: 'flex', gap: '6px', paddingTop: '2px' }}>
                  {isDone ? (
                    <button
                      type="button"
                      onClick={() => { setRedoTarget(t); setRedoReason(''); }}
                      style={{ flex: 1, padding: '7px 10px', borderRadius: '9px', border: '1px solid #FDE68A', background: '#FFFBEB', color: '#B45309', fontSize: '12px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '4px', cursor: 'pointer' }}
                    >
                      <RotateCcw size={13} /> Return / Redo
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => updateDoc(doc(db, 'tasks', t.id), { status: 'Done', completedAt: Date.now() })}
                      style={{ flex: 1, padding: '7px 10px', borderRadius: '9px', border: 'none', background: '#DCFCE7', color: '#15803D', fontSize: '12px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '4px', cursor: 'pointer' }}
                    >
                      <CheckCircle2 size={13} /> Mark Done
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openEdit(t)}
                    style={{ padding: '7px 10px', borderRadius: '9px', border: 'none', background: '#EFF6FF', color: '#0066CC', fontSize: '12px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
                  >
                    <Edit3 size={13} /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteDoc(doc(db, 'tasks', t.id))}
                    style={{ padding: '7px 9px', borderRadius: '9px', border: 'none', background: '#FEF2F2', color: '#DC2626', cursor: 'pointer' }}
                    aria-label="Delete task"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              )}
            </div>
          );
        })
      )}

      {/* ADD / EDIT CLIENT TASK MODAL */}
      {modalTask && createPortal(
        <div onClick={() => setModalTask(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.52)', zIndex: 10075, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
          <form onClick={(e) => e.stopPropagation()} onSubmit={handleSaveTask} style={{ width: '100%', maxWidth: '430px', maxHeight: '85dvh', overflowY: 'auto', background: '#FFFFFF', borderRadius: '20px', padding: '20px 20px calc(24px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: '11px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '16px', fontWeight: 800, color: '#0F172A' }}>
                {modalTask.mode === 'add' ? `New Task · ${client?.name}` : 'Edit Client Task'}
              </span>
              <button type="button" onClick={() => setModalTask(null)} style={{ background: 'none', border: 'none', color: '#64748B', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <AutoGrowTextarea
              required
              minHeight={46}
              maxHeight={130}
              placeholder="Task title..."
              value={modalTask.form.taskName}
              onChange={(e) => setModalTask((p) => ({ ...p, form: { ...p.form, taskName: e.target.value } }))}
            />
            <AutoGrowTextarea
              minHeight={56}
              maxHeight={160}
              placeholder="Full task details / client requirements (optional)..."
              value={modalTask.form.details}
              onChange={(e) => setModalTask((p) => ({ ...p, form: { ...p.form, details: e.target.value } }))}
            />
            <div style={{ display: 'flex', gap: '8px' }}>
              <select value={modalTask.form.assigneeId} onChange={(e) => setModalTask((p) => ({ ...p, form: { ...p.form, assigneeId: e.target.value } }))} style={{ flex: 1, padding: '9px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13px', background: '#FFFFFF' }}>
                <option value="">Unassigned</option>
                {users.map((u) => <option key={u.id} value={u.id}>{u.name || u.email}</option>)}
              </select>
              <select value={modalTask.form.priority} onChange={(e) => setModalTask((p) => ({ ...p, form: { ...p.form, priority: e.target.value } }))} style={{ width: '110px', padding: '9px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13px', background: '#FFFFFF' }}>
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>
            <input type="date" value={modalTask.form.dueDate} onChange={(e) => setModalTask((p) => ({ ...p, form: { ...p.form, dueDate: e.target.value } }))} style={{ width: '100%', padding: '9px 10px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13px', boxSizing: 'border-box' }} />
            <input type="url" placeholder="Google Drive / Reference link (optional)" value={modalTask.form.workLink} onChange={(e) => setModalTask((p) => ({ ...p, form: { ...p.form, workLink: e.target.value } }))} style={{ width: '100%', padding: '9px 10px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '13px', boxSizing: 'border-box' }} />
            <button type="submit" disabled={saving} style={{ width: '100%', padding: '12px', borderRadius: '12px', border: 'none', background: '#0066CC', color: '#FFFFFF', fontSize: '14px', fontWeight: 700, cursor: 'pointer' }}>
              {saving ? 'Saving...' : 'Save Task'}
            </button>
          </form>
        </div>,
        document.body
      )}

      {/* RETURN / REDO REASON MODAL */}
      {redoTarget && createPortal(
        <div onClick={() => setRedoTarget(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.52)', zIndex: 10080, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: '100%', maxWidth: '400px', background: '#FFFFFF', borderRadius: '20px', padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ fontSize: '16px', fontWeight: 800, color: '#0F172A' }}>Return Task for Redo</div>
            <div style={{ fontSize: '13px', color: '#64748B' }}>
              This will reopen <strong>{redoTarget.customName || redoTarget.taskName}</strong> to Pending and notify the assigned teammate.
            </div>
            <AutoGrowTextarea
              minHeight={54}
              maxHeight={140}
              placeholder="What needs to be redone? (e.g. Client requested updated logo & price)"
              value={redoReason}
              onChange={(e) => setRedoReason(e.target.value)}
            />
            <div style={{ display: 'flex', gap: '8px' }}>
              <button type="button" onClick={() => setRedoTarget(null)} style={{ flex: 1, padding: '10px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#475569', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}>Cancel</button>
              <button type="button" disabled={saving} onClick={handleReturnRedo} style={{ flex: 1, padding: '10px', borderRadius: '10px', border: 'none', background: '#D97706', color: '#FFFFFF', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}>
                {saving ? 'Returning...' : 'Return / Redo'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

