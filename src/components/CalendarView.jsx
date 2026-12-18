import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { db } from '../firebase';
import { collection, onSnapshot, addDoc, updateDoc, doc, deleteDoc } from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { useNotifications } from '../contexts/NotificationContext';
import { useActivity } from '../contexts/ActivityContext';
import { ChevronLeft, ChevronRight, Plus, CheckCircle, Calendar as CalendarIcon, X, Clock, CheckSquare, Trash2, User, Edit2, Check } from 'lucide-react';
import { useIsMobile } from '../hooks/useIsMobile';
import '../index.css';
import { useConfirm } from '../contexts/ConfirmContext';

const CalendarView = () => {
  const { confirm } = useConfirm();
  const { currentUser, userData } = useAuth();
  const { sendNotification } = useNotifications();
  const { logActivity } = useActivity();
  const isMobile = useIsMobile();
  const [currentDate, setCurrentDate] = useState(new Date());
  const [viewMode, setViewMode] = useState('deadlines'); // deadlines, team_events
  
  const isAdmin = ['Admin', 'Partner', 'Administrator'].includes(userData?.role);

  const [tasks, setTasks] = useState([]);
  const [events, setEvents] = useState([]);
  const [users, setUsers] = useState([]);

  // Modals
  const [isEventModalOpen, setIsEventModalOpen] = useState(false);
  const [selectedDayItems, setSelectedDayItems] = useState(null); // { dateStr, items, dayNumber }
  const [expandedDayKey, setExpandedDayKey] = useState(null);
  const [sheetTouchY, setSheetTouchY] = useState(null);

  // Form States
  const [newEventTitle, setNewEventTitle] = useState('');
  const [newEventDate, setNewEventDate] = useState('');
  const [newEventTime, setNewEventTime] = useState('');
  const [newEventType, setNewEventType] = useState('task'); // task, urgent, meeting, etc
  const [newEventAssignee, setNewEventAssignee] = useState('');
  const [editItemId, setEditItemId] = useState(null);

  useEffect(() => {
    const unsubUsers = onSnapshot(collection(db, 'users'), snap => {
      const data = [];
      snap.forEach(d => data.push({ id: d.id, ...d.data() }));
      setUsers(data);
    });

    const unsubTasks = onSnapshot(collection(db, 'tasks'), snap => {
      const data = [];
      snap.forEach(d => data.push({ id: d.id, ...d.data() }));
      setTasks(data);
    });
    
    const unsubEvents = onSnapshot(collection(db, 'events'), snap => {
      const data = [];
      snap.forEach(d => data.push({ id: d.id, ...d.data() }));
      setEvents(data);
    });

    return () => { unsubUsers(); unsubTasks(); unsubEvents(); };
  }, []);

  const handleAddEvent = async (e) => {
    e.preventDefault();
    if (!newEventTitle || !newEventDate) return;
    try {
      if (editItemId) {
        if (viewMode === 'deadlines') {
          await updateDoc(doc(db, 'tasks', editItemId), {
            taskName: newEventTitle,
            dueDate: newEventDate,
            dueTime: newEventTime,
            assigneeId: newEventAssignee || currentUser.uid
          });
          sendNotification({
            title: 'Deadline Updated',
            body: `${newEventTitle} is now due on ${newEventDate} ${newEventTime}`,
            module: 'calendar',
            targetUid: newEventAssignee || 'admin',
            type: 'warning'
          });
          logActivity({ action: 'EDIT_DEADLINE', module: 'calendar', detail: `Edited deadline: ${newEventTitle}` });
        } else {
          await updateDoc(doc(db, 'events', editItemId), {
            title: newEventTitle,
            dateStr: newEventDate,
            timeStr: newEventTime,
            type: newEventType
          });
          sendNotification({
            title: 'Calendar Event Updated',
            body: `${newEventTitle} is now scheduled on ${newEventDate} ${newEventTime}`,
            module: 'calendar',
            targetUid: 'admin',
            type: 'info'
          });
          logActivity({ action: 'EDIT_EVENT', module: 'calendar', detail: `Edited event: ${newEventTitle}` });
        }
      } else {
        if (viewMode === 'deadlines') {
          // Create a basic calendar task
          await addDoc(collection(db, 'tasks'), {
            taskName: newEventTitle,
            dueDate: newEventDate,
            dueTime: newEventTime,
            assigneeId: newEventAssignee || currentUser.uid,
            status: 'Pending',
            createdBy: currentUser?.uid,
            createdAt: Date.now()
          });
          sendNotification({
            title: 'New Deadline Scheduled',
            body: `${newEventTitle} is due on ${newEventDate} ${newEventTime}`,
            module: 'calendar',
            targetUid: newEventAssignee || 'admin',
            type: 'warning'
          });
          logActivity({ action: 'CREATE_DEADLINE', module: 'calendar', detail: `Created deadline: ${newEventTitle}` });
        } else {
          await addDoc(collection(db, 'events'), {
            title: newEventTitle,
            dateStr: newEventDate,
            timeStr: newEventTime,
            type: newEventType,
            createdBy: currentUser?.uid,
            createdAt: Date.now()
          });
          sendNotification({
            title: 'New Calendar Event',
            body: `${newEventTitle} scheduled on ${newEventDate} ${newEventTime}`,
            module: 'calendar',
            targetUid: 'admin',
            type: 'info'
          });
          logActivity({ action: 'CREATE_EVENT', module: 'calendar', detail: `Created event: ${newEventTitle}` });
        }
      }

      setIsEventModalOpen(false);
      setNewEventTitle('');
      setNewEventDate('');
      setNewEventTime('');
      setNewEventAssignee('');
      setEditItemId(null);
    } catch(err) {
      console.error(err);
    }
  };

  const openEditModal = (item, type) => {
    setEditItemId(item.id);
    if (type === 'task') {
      setNewEventTitle(item.taskName || item.customName || 'Task');
      setNewEventDate(item.dueDate || '');
      setNewEventTime(item.dueTime || '');
      setNewEventAssignee(item.assigneeId || '');
    } else {
      setNewEventTitle(item.title || '');
      setNewEventDate(item.dateStr || '');
      setNewEventTime(item.timeStr || '');
      setNewEventType(item.type || 'meeting');
    }
    setIsEventModalOpen(true);
  };

  const markTaskDone = async (taskId, title, e) => {
    e.stopPropagation();
    await updateDoc(doc(db, 'tasks', taskId), { status: 'Done', completedAt: Date.now() });
    logActivity({ action: 'COMPLETE_CALENDAR_TASK', module: 'calendar', detail: `Marked task done via calendar: ${title}` });
  };

  const handleDeleteItem = async (itemId, type, e) => {
    e.stopPropagation();
    if (await confirm('Are you sure you want to delete this item?')) {
      if (type === 'task') {
        await deleteDoc(doc(db, 'tasks', itemId));
        logActivity({ action: 'DELETE_CALENDAR_TASK', module: 'calendar', detail: `Deleted task ID: ${itemId}` });
      } else {
        await deleteDoc(doc(db, 'events', itemId));
        logActivity({ action: 'DELETE_CALENDAR_EVENT', module: 'calendar', detail: `Deleted event ID: ${itemId}` });
      }
      
      // Update modal state if open
      if (selectedDayItems) {
        setSelectedDayItems(prev => ({
          ...prev,
          items: prev.items.filter(item => item.id !== itemId)
        }));
      }
    }
  };

  // Calendar Engine
  const getDaysInMonth = (date) => new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  const getFirstDayOfMonth = (date) => new Date(date.getFullYear(), date.getMonth(), 1).getDay();

  const daysInMonth = getDaysInMonth(currentDate);
  const firstDay = getFirstDayOfMonth(currentDate);
  const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  const prevMonth = () => setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1));
  const nextMonth = () => setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1));

  const getDayItems = (dayNumber) => {
    const y = currentDate.getFullYear();
    const m = String(currentDate.getMonth() + 1).padStart(2, '0');
    const d = String(dayNumber).padStart(2, '0');
    const targetDateStr = `${y}-${m}-${d}`;
    
    if (viewMode === 'deadlines') {
      return tasks.filter(t => {
        if (!isAdmin && t.assigneeId !== currentUser?.uid) return false;
        let tDateStr = '';
        if (t.dueDate) {
           tDateStr = t.dueDate;
        } else if (t.createdAt) {
           try { tDateStr = new Date(t.createdAt).toISOString().split('T')[0]; } catch(e){}
        }
        return tDateStr === targetDateStr;
      });
    } else {
      return events.filter(ev => ev.dateStr === targetDateStr);
    }
  };

  const renderCells = () => {
    const cells = [];
    for (let i = 0; i < firstDay; i++) {
      cells.push(<div key={`empty-${i}`} style={{ padding: '8px', border: '1px solid #f1f3f4', background: '#f8f9fa', borderRadius: '12px' }}></div>);
    }
    for (let i = 1; i <= daysInMonth; i++) {
      const isToday = new Date().getDate() === i && new Date().getMonth() === currentDate.getMonth() && new Date().getFullYear() === currentDate.getFullYear();
      
      const dayItems = getDayItems(i);
      const displayItems = dayItems.slice(0, 3);
      const remainingCount = dayItems.length - 3;
      
      cells.push(
        <div key={i} onClick={() => setSelectedDayItems({ dayNumber: i, dateStr: `${currentDate.getFullYear()}-${String(currentDate.getMonth()+1).padStart(2,'0')}-${String(i).padStart(2,'0')}`, items: dayItems })} style={{ padding: '10px', border: isToday ? '2px solid var(--color-ocean-blue)' : '1px solid var(--border-light)', borderRadius: '12px', minHeight: '140px', cursor: 'pointer', background: 'rgba(255,255,255,0.6)', backdropFilter: 'blur(10px)', transition: 'box-shadow 0.2s, border-color 0.2s, transform 0.2s', display: 'flex', flexDirection: 'column', gap: '8px', boxShadow: isToday ? '0 8px 24px var(--blue-glow)' : 'none', overflow: 'hidden' }} onMouseOver={e=>{e.currentTarget.style.borderColor='var(--color-ocean-blue)'; e.currentTarget.style.transform='translateY(-2px)'}} onMouseOut={e=>{e.currentTarget.style.borderColor=isToday?'var(--color-ocean-blue)':'var(--border-light)'; e.currentTarget.style.transform='translateY(0)'}}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ 
              fontSize: '13px', 
              fontWeight: isToday ? 800 : 700, 
              color: isToday ? 'var(--color-ocean-blue)' : 'var(--text-primary)',
              width: '26px',
              height: '26px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: '50%',
              background: isToday ? 'var(--blue-subtle)' : 'transparent'
            }}>{i}</span>
          </div>
          
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: 1, overflow: 'hidden' }}>
            {displayItems.map((item, idx) => {
               if (viewMode === 'deadlines') {
                  const isDone = item.status === 'Done';
                  const title = item.customName || item.taskName || item.serviceName || 'Task';
                  return (
                    <div key={idx} style={{ fontSize: '11px', padding: '4px 6px', borderRadius: '6px', background: isDone ? 'var(--green-bg)' : 'var(--orange-subtle)', color: isDone ? 'var(--green)' : 'var(--color-deep-orange)', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'flex', alignItems: 'center', gap: '4px', border: `1px solid ${isDone ? 'var(--green-border)' : 'var(--orange-glow)'}` }}>
                      {isDone ? <CheckSquare size={11}/> : <Clock size={11}/>}
                      {title}
                    </div>
                  );
               } else {
                  return (
                    <div key={idx} style={{ fontSize: '11px', padding: '4px 6px', borderRadius: '6px', background: item.type === 'urgent' ? 'var(--orange-subtle)' : 'var(--blue-subtle)', color: item.type === 'urgent' ? 'var(--color-deep-orange)' : 'var(--color-ocean-blue)', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <CalendarIcon size={11}/> {item.title}
                    </div>
                  );
               }
            })}
            {remainingCount > 0 && (
              <div style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-hint)', marginTop: 'auto', padding: '2px 0 0 2px' }}>
                {remainingCount} more...
              </div>
            )}
          </div>
        </div>
      );
    }
    return cells;
  };

  // ── MOBILE RENDER ───────────────────────────────────────────
  if (isMobile) {
    const todayNow = new Date();
    const openCreateForDate = (dateStr = '') => {
      setEditItemId(null);
      setNewEventTitle('');
      setNewEventDate(dateStr);
      setNewEventTime('');
      setNewEventAssignee('');
      setIsEventModalOpen(true);
    };

    return (
      <div className="mob-page" style={{ backgroundColor: '#F2F2F7', height: '100%', minHeight: 0, overflowY: 'auto', WebkitOverflowScrolling: 'touch', paddingBottom: '104px' }}>

        {/* Compact Segmented Control + Today + Add (no double header) */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 16px 10px' }}>
          <div className="evo-seg-bar" style={{ flex: 1, margin: 0 }}>
            <button type="button" className={`evo-seg-btn ${viewMode === 'deadlines' ? 'active' : ''}`} onClick={() => setViewMode('deadlines')}>
              Tasks
            </button>
            <button type="button" className={`evo-seg-btn ${viewMode === 'team_events' ? 'active' : ''}`} onClick={() => setViewMode('team_events')}>
              Events
            </button>
          </div>
          <button
            type="button"
            onClick={() => setCurrentDate(new Date())}
            style={{ padding: '0 12px', minHeight: 38, borderRadius: 11, border: '1px solid rgba(15,23,42,0.08)', background: '#FFFFFF', color: '#0066CC', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}
          >
            Today
          </button>
          {(isAdmin || viewMode === 'team_events') && (
            <button
              type="button"
              onClick={() => openCreateForDate(selectedDayItems?.dateStr || todayNow.toISOString().split('T')[0])}
              style={{ width: 38, height: 38, borderRadius: 11, border: 'none', background: '#0066CC', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }}
              aria-label="Add to Calendar"
            >
              <Plus size={20} />
            </button>
          )}
        </div>

        {/* Month Selector */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 16px 12px' }}>
          <button type="button" onClick={prevMonth} style={{ width: 34, height: 34, borderRadius: 10, border: '1px solid rgba(15,23,42,0.07)', background: '#FFFFFF', color: '#0066CC', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}><ChevronLeft size={20} /></button>
          <span style={{ fontSize: '16.5px', fontWeight: 800, color: '#0F172A', letterSpacing: '-0.01em' }}>{monthNames[currentDate.getMonth()]} {currentDate.getFullYear()}</span>
          <button type="button" onClick={nextMonth} style={{ width: 34, height: 34, borderRadius: 10, border: '1px solid rgba(15,23,42,0.07)', background: '#FFFFFF', color: '#0066CC', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}><ChevronRight size={20} /></button>
        </div>

        {/* Calendar Grid */}
        <div className="evo-mob-card" style={{ margin: '0 16px', padding: '10px 8px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', borderBottom: '0.5px solid #e5e5ea' }}>
            {dayNames.map(day => (
              <div key={day} style={{ textAlign: 'center', fontSize: '11px', fontWeight: 700, color: '#8e8e93', padding: '6px 0', textTransform: 'uppercase' }}>
                {day.charAt(0)}
              </div>
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)' }}>
            {Array.from({ length: firstDay }).map((_, i) => (
              <div key={`empty-${i}`} style={{ height: '48px' }}></div>
            ))}
            {Array.from({ length: daysInMonth }).map((_, i) => {
              const dayNum = i + 1;
              const isToday = todayNow.getDate() === dayNum && todayNow.getMonth() === currentDate.getMonth() && todayNow.getFullYear() === currentDate.getFullYear();
              const dateStr = `${currentDate.getFullYear()}-${String(currentDate.getMonth()+1).padStart(2,'0')}-${String(dayNum).padStart(2,'0')}`;
              const items = getDayItems(dayNum);
              const hasItems = items.length > 0;
              return (
                <div key={dayNum} onClick={() => setSelectedDayItems({ dayNumber: dayNum, dateStr, items })}
                  style={{ height: '48px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', position: 'relative', cursor: 'pointer' }}>
                  <div style={{ width: '30px', height: '30px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: isToday ? '#0066CC' : 'transparent', color: isToday ? 'white' : '#0F172A', fontSize: '14.5px', fontWeight: isToday ? 700 : 500 }}>
                    {dayNum}
                  </div>
                  {hasItems && (
                    <div style={{ display: 'flex', gap: '3px', position: 'absolute', bottom: '3px' }}>
                      {items.slice(0,3).map((it, idx) => (
                        <div key={idx} style={{ width: '5px', height: '5px', borderRadius: '50%', backgroundColor: viewMode === 'deadlines' ? (it.status === 'Done' ? '#34c759' : '#FF6820') : (it.type === 'urgent' ? '#ff9500' : '#5856d6') }}></div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Selected Day Agenda Bottom Sheet */}
        {selectedDayItems && createPortal(
          <div onClick={() => { setSelectedDayItems(null); setExpandedDayKey(null); }} style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15,23,42,0.45)', backdropFilter: 'blur(3px)', zIndex: 10050, display: 'flex', alignItems: 'flex-end' }}>
            <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxHeight: '85dvh', backgroundColor: '#F2F2F7', borderRadius: '22px 22px 0 0', overflow: 'hidden', display: 'flex', flexDirection: 'column', boxShadow: '0 -10px 36px rgba(15,23,42,0.18)' }}>
              
              {/* Drag Handle + Header (Swipe down to close) */}
              <div
                onTouchStart={(e) => setSheetTouchY(e.touches?.[0]?.clientY ?? null)}
                onTouchEnd={(e) => {
                  const endY = e.changedTouches?.[0]?.clientY;
                  if (sheetTouchY != null && endY != null && endY - sheetTouchY > 70) {
                    setSelectedDayItems(null);
                    setExpandedDayKey(null);
                  }
                  setSheetTouchY(null);
                }}
                style={{ backgroundColor: '#FFFFFF', borderBottom: '0.5px solid #E5E5EA', padding: '10px 16px 14px', flexShrink: 0 }}
              >
                <div style={{ width: '38px', height: '4px', borderRadius: '999px', backgroundColor: '#CBD5E1', margin: '0 auto 10px' }} />
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <button
                    type="button"
                    onClick={() => openCreateForDate(selectedDayItems.dateStr)}
                    style={{ background: '#EFF6FF', border: 'none', color: '#0066CC', fontSize: '13px', fontWeight: 700, padding: '6px 10px', borderRadius: '8px', cursor: 'pointer' }}
                  >
                    + Add
                  </button>
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ fontSize: '16px', fontWeight: 800, color: '#0F172A' }}>{monthNames[currentDate.getMonth()]} {selectedDayItems.dayNumber}</div>
                    <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#64748B' }}>{selectedDayItems.items.length} {selectedDayItems.items.length === 1 ? 'item' : 'items'}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => { setSelectedDayItems(null); setExpandedDayKey(null); }}
                    style={{ background: '#F1F5F9', border: 'none', color: '#007AFF', fontSize: '14px', fontWeight: 700, padding: '6px 12px', borderRadius: '8px', cursor: 'pointer' }}
                  >
                    Done
                  </button>
                </div>
              </div>

              <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', WebkitOverflowScrolling: 'touch', padding: '14px 14px calc(40px + env(safe-area-inset-bottom))' }}>
                {selectedDayItems.items.length === 0 ? (
                  <div style={{ backgroundColor: '#FFFFFF', borderRadius: '16px', padding: '32px 20px', textAlign: 'center', color: '#64748B', fontSize: '14px', fontWeight: 600 }}>
                    No {viewMode === 'deadlines' ? 'tasks' : 'events'} scheduled for this day.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {selectedDayItems.items.map((item, idx) => {
                      const itemKey = item.id || `${viewMode}-${idx}`;
                      const isExpanded = expandedDayKey === itemKey;
                      if (viewMode === 'deadlines') {
                        const isDone = item.status === 'Done';
                        const title = item.customName || item.taskName || item.serviceName || 'Task';
                        const assigneeName = users.find(u => u.id === item.assigneeId)?.name || 'Unassigned';
                        const isLong = title.length > 75;
                        return (
                          <div
                            key={itemKey}
                            onClick={() => setExpandedDayKey(isExpanded ? null : itemKey)}
                            style={{ backgroundColor: '#FFFFFF', borderRadius: '16px', padding: '14px', display: 'flex', gap: '12px', alignItems: 'flex-start', boxShadow: '0 1px 4px rgba(15,23,42,0.05)', border: '1px solid rgba(15,23,42,0.04)', cursor: 'pointer' }}
                          >
                            <button
                              type="button"
                              aria-label={isDone ? 'Completed' : 'Mark done'}
                              onClick={(e) => { e.stopPropagation(); if (!isDone) markTaskDone(item.id, title, e); }}
                              style={{ width: '24px', height: '24px', marginTop: '2px', borderRadius: '50%', border: isDone ? 'none' : '1.5px solid #CBD5E1', backgroundColor: isDone ? '#34C759' : '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, cursor: 'pointer', padding: 0 }}
                            >
                              {isDone && <Check size={14} color="white" />}
                            </button>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div
                                style={{
                                  fontSize: '14.5px',
                                  lineHeight: 1.4,
                                  fontWeight: 600,
                                  color: isDone ? '#64748B' : '#0F172A',
                                  textDecoration: isDone ? 'line-through' : 'none',
                                  ...(isExpanded
                                    ? { whiteSpace: 'normal', wordBreak: 'break-word' }
                                    : { display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }),
                                }}
                              >
                                {title}
                              </div>
                              {isLong && (
                                <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#0066CC', marginTop: '3px' }}>
                                  {isExpanded ? 'Show less' : 'Tap to read full details'}
                                </div>
                              )}
                              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', marginTop: '8px' }}>
                                <span style={{ fontSize: '11px', fontWeight: 600, color: '#475569', background: '#F1F5F9', padding: '3px 8px', borderRadius: '6px' }}>
                                  {item.dueTime || 'All Day'}
                                </span>
                                <span style={{ fontSize: '11px', fontWeight: 700, color: '#0066CC', background: '#EFF6FF', padding: '3px 8px', borderRadius: '6px' }}>
                                  {assigneeName}
                                </span>
                                <span style={{ fontSize: '11px', fontWeight: 700, color: isDone ? '#15803D' : '#C2410C', background: isDone ? '#DCFCE7' : '#FFEDD5', padding: '3px 8px', borderRadius: '6px' }}>
                                  {isDone ? 'Done' : (item.status || 'Pending')}
                                </span>
                              </div>
                            </div>
                            {(isAdmin || item.createdBy === currentUser?.uid) && (
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); openEditModal(item, 'task'); }}
                                style={{ background: '#EFF6FF', border: 'none', color: '#0066CC', padding: '6px 10px', borderRadius: '8px', fontSize: '12px', fontWeight: 700, flexShrink: 0, cursor: 'pointer' }}
                              >
                                Edit
                              </button>
                            )}
                          </div>
                        );
                      } else {
                        const isLong = (item.title || '').length > 75;
                        return (
                          <div
                            key={itemKey}
                            onClick={() => setExpandedDayKey(isExpanded ? null : itemKey)}
                            style={{ backgroundColor: '#FFFFFF', borderRadius: '16px', padding: '14px', display: 'flex', gap: '12px', alignItems: 'flex-start', boxShadow: '0 1px 4px rgba(15,23,42,0.05)', border: '1px solid rgba(15,23,42,0.04)', cursor: 'pointer' }}
                          >
                            <div style={{ width: '4px', minHeight: '38px', alignSelf: 'stretch', borderRadius: '4px', backgroundColor: item.type === 'urgent' ? '#FF3B30' : '#007AFF', flexShrink: 0 }} />
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div
                                style={{
                                  fontSize: '15px',
                                  lineHeight: 1.4,
                                  fontWeight: 600,
                                  color: '#0F172A',
                                  ...(isExpanded
                                    ? { whiteSpace: 'normal', wordBreak: 'break-word' }
                                    : { display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }),
                                }}
                              >
                                {item.title}
                              </div>
                              {isLong && (
                                <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#0066CC', marginTop: '3px' }}>
                                  {isExpanded ? 'Show less' : 'Tap to read full details'}
                                </div>
                              )}
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '8px' }}>
                                <span style={{ fontSize: '11px', fontWeight: 600, color: '#475569', background: '#F1F5F9', padding: '3px 8px', borderRadius: '6px' }}>
                                  {item.timeStr || 'All Day'}
                                </span>
                                <span style={{ fontSize: '11px', fontWeight: 700, color: item.type === 'urgent' ? '#DC2626' : '#0066CC', background: item.type === 'urgent' ? '#FEF2F2' : '#EFF6FF', padding: '3px 8px', borderRadius: '6px', textTransform: 'capitalize' }}>
                                  {item.type || 'event'}
                                </span>
                              </div>
                            </div>
                            {(isAdmin || item.createdBy === currentUser?.uid) && (
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); openEditModal(item, 'event'); }}
                                style={{ background: '#EFF6FF', border: 'none', color: '#0066CC', padding: '6px 10px', borderRadius: '8px', fontSize: '12px', fontWeight: 700, flexShrink: 0, cursor: 'pointer' }}
                              >
                                Edit
                              </button>
                            )}
                          </div>
                        );
                      }
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}

        {/* Create/Edit Modal Bottom Sheet */}
        {isEventModalOpen && (
          <div onClick={() => setIsEventModalOpen(false)} style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.4)', zIndex: 800, display: 'flex', alignItems: 'flex-end' }}>
            <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxHeight: '90vh', backgroundColor: '#f2f2f7', borderRadius: '10px 10px 0 0', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
              
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px', backgroundColor: '#f2f2f7', borderBottom: '0.5px solid #c6c6c8' }}>
                <button onClick={() => setIsEventModalOpen(false)} style={{ background: 'none', border: 'none', color: '#007aff', fontSize: '17px', padding: 0 }}>Cancel</button>
                <div style={{ fontSize: '17px', fontWeight: 600, color: '#000' }}>{editItemId ? 'Edit' : 'New'} {viewMode === 'deadlines' ? 'Task' : 'Event'}</div>
                <button onClick={handleAddEvent} disabled={!newEventTitle || !newEventDate} style={{ background: 'none', border: 'none', color: (!newEventTitle || !newEventDate) ? '#8e8e93' : '#007aff', fontSize: '17px', fontWeight: 600, padding: 0 }}>Save</button>
              </div>

              <div style={{ flex: 1, overflowY: 'auto', padding: '24px 16px' }}>
                <div style={{ backgroundColor: 'white', borderRadius: '10px', overflow: 'hidden', marginBottom: '24px' }}>
                  <div style={{ padding: '4px 16px', borderBottom: '0.5px solid #c6c6c8' }}>
                    <input type="text" value={newEventTitle} onChange={e => setNewEventTitle(e.target.value)} placeholder="Title" style={{ width: '100%', border: 'none', padding: '12px 0', fontSize: '17px', outline: 'none' }} />
                  </div>
                  <div style={{ padding: '12px 16px', borderBottom: '0.5px solid #c6c6c8', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ fontSize: '17px', color: '#000' }}>Date</div>
                    <input type="date" value={newEventDate} onChange={e => setNewEventDate(e.target.value)} style={{ border: 'none', outline: 'none', fontSize: '17px', color: '#8e8e93', textAlign: 'right', backgroundColor: 'transparent' }} />
                  </div>
                  <div style={{ padding: '12px 16px', borderBottom: viewMode === 'team_events' || isAdmin ? '0.5px solid #c6c6c8' : 'none', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ fontSize: '17px', color: '#000' }}>Time</div>
                    <input type="time" value={newEventTime} onChange={e => setNewEventTime(e.target.value)} style={{ border: 'none', outline: 'none', fontSize: '17px', color: '#8e8e93', textAlign: 'right', backgroundColor: 'transparent' }} />
                  </div>
                  {viewMode === 'deadlines' && isAdmin && (
                    <div style={{ padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div style={{ fontSize: '17px', color: '#000' }}>Assignee</div>
                      <select value={newEventAssignee} onChange={e => setNewEventAssignee(e.target.value)} style={{ border: 'none', outline: 'none', fontSize: '17px', color: '#8e8e93', textAlign: 'right', backgroundColor: 'transparent', WebkitAppearance: 'none', dir: 'rtl' }}>
                        <option value="" disabled>Select User</option>
                        {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                      </select>
                    </div>
                  )}
                  {viewMode === 'team_events' && (
                    <div style={{ padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div style={{ fontSize: '17px', color: '#000' }}>Type</div>
                      <select value={newEventType} onChange={e => setNewEventType(e.target.value)} style={{ border: 'none', outline: 'none', fontSize: '17px', color: '#8e8e93', textAlign: 'right', backgroundColor: 'transparent', WebkitAppearance: 'none', dir: 'rtl' }}>
                        <option value="meeting">Meeting</option>
                        <option value="urgent">Urgent</option>
                        <option value="holiday">Holiday</option>
                      </select>
                    </div>
                  )}
                </div>
                {editItemId && (
                  <button onClick={(e) => { handleDeleteItem(editItemId, viewMode === 'deadlines' ? 'task' : 'event', e); setIsEventModalOpen(false); }} style={{ width: '100%', backgroundColor: 'white', color: '#ff3b30', border: 'none', padding: '14px', borderRadius: '10px', fontSize: '17px', fontWeight: 600 }}>
                    Delete Event
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

      </div>
    );
  }

  // ── DESKTOP RENDER ───────────────────────────────────────────
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: '20px', position: 'relative' }}>
      
      {/* Main Calendar Controls */}
      <div className="glass-panel" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 24px' }}>
        
        <div style={{ display: 'flex', alignItems: 'center', gap: '24px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <h2 style={{ fontSize: '20px', fontWeight: 700, margin: 0, color: 'var(--text-primary)', width: '180px' }}>
              {monthNames[currentDate.getMonth()]} {currentDate.getFullYear()}
            </h2>
            <div style={{ display: 'flex', gap: '4px' }}>
              <button onClick={prevMonth} style={{ padding: '8px', border: 'none', background: 'transparent', borderRadius: '50%', cursor: 'pointer', color: 'var(--text-secondary)' }} onMouseOver={e=>e.currentTarget.style.background='rgba(0,0,0,0.05)'} onMouseOut={e=>e.currentTarget.style.background='transparent'}><ChevronLeft size={20} /></button>
              <button onClick={nextMonth} style={{ padding: '8px', border: 'none', background: 'transparent', borderRadius: '50%', cursor: 'pointer', color: 'var(--text-secondary)' }} onMouseOver={e=>e.currentTarget.style.background='rgba(0,0,0,0.05)'} onMouseOut={e=>e.currentTarget.style.background='transparent'}><ChevronRight size={20} /></button>
            </div>
          </div>

          <div style={{ width: '1px', height: '32px', background: 'var(--border-light)' }}></div>

          <div style={{ display: 'flex', gap: '4px', background: 'rgba(0,0,0,0.04)', padding: '4px', borderRadius: '12px' }}>
             <button onClick={() => setViewMode('deadlines')} style={{ padding: '8px 16px', border: 'none', borderRadius: '8px', background: viewMode === 'deadlines' ? 'white' : 'transparent', color: viewMode === 'deadlines' ? 'var(--color-ocean-blue)' : 'var(--text-secondary)', fontWeight: 600, cursor: 'pointer', boxShadow: viewMode === 'deadlines' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none' }}>
               Tasks
             </button>
             <button onClick={() => setViewMode('team_events')} style={{ padding: '8px 16px', border: 'none', borderRadius: '8px', background: viewMode === 'team_events' ? 'white' : 'transparent', color: viewMode === 'team_events' ? 'var(--color-ocean-blue)' : 'var(--text-secondary)', fontWeight: 600, cursor: 'pointer', boxShadow: viewMode === 'team_events' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none' }}>
               Events
             </button>
          </div>
        </div>
        
        <div style={{ display: 'flex', gap: '12px' }}>
          {(isAdmin || viewMode === 'team_events') && (
            <button className="btn-primary" onClick={() => { setEditItemId(null); setNewEventTitle(''); setNewEventDate(''); setNewEventTime(''); setNewEventAssignee(''); setIsEventModalOpen(true); }} style={{ padding: '10px 20px', borderRadius: '24px', border: 'none', color: 'white', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Plus size={18} /> {viewMode === 'deadlines' ? 'Create Deadline' : 'Create Event'}
            </button>
          )}
        </div>
      </div>

      {/* Grid Container */}
      <div className="glass-panel" style={{ flex: 1, padding: '24px', display: 'flex', flexDirection: 'column', overflowY: 'auto' }}>
        <div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '16px', marginBottom: '16px' }}>
            {dayNames.map(day => (
              <div key={day} style={{ textAlign: 'center', fontWeight: 700, color: 'var(--text-hint)', fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                {day}
              </div>
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '16px', paddingBottom: '16px', alignContent: 'start' }}>
            {renderCells()}
          </div>
        </div>
      </div>

      {/* DAY DETAIL MODAL */}
      {selectedDayItems && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(32,33,36,0.6)', backdropFilter: 'blur(2px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: 'white', width: '90%', maxWidth: '600px', borderRadius: '16px', position: 'relative', boxShadow: '0 24px 40px rgba(0,0,0,0.2)', maxHeight: '85vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            
            <div style={{ padding: '24px', borderBottom: '1px solid var(--border-light)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--bg-matte)' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {selectedDayItems.dayNumber} {monthNames[currentDate.getMonth()]}
                </h2>
                <span style={{ fontSize: '14px', color: 'var(--text-secondary)', fontWeight: 600 }}>{selectedDayItems.items.length} scheduled items</span>
              </div>
              <button onClick={() => setSelectedDayItems(null)} style={{ background: 'transparent', border: 'none', padding: '8px', borderRadius: '50%', cursor: 'pointer', color: 'var(--text-secondary)' }} onMouseOver={e=>e.currentTarget.style.background='rgba(0,0,0,0.05)'} onMouseOut={e=>e.currentTarget.style.background='transparent'}>
                <X size={24}/>
              </button>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', padding: '24px' }}>
              {selectedDayItems.items.length === 0 && (
                <div style={{ textAlign: 'center', color: 'var(--text-hint)', padding: '40px 0' }}>
                  <CalendarIcon size={48} style={{ opacity: 0.2, marginBottom: '16px' }}/>
                  <p style={{ margin: 0, fontWeight: 600 }}>Nothing scheduled for this day.</p>
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {selectedDayItems.items.map((item, idx) => {
                   if (viewMode === 'deadlines') {
                     const isDone = item.status === 'Done';
                     const title = item.customName || item.taskName || item.serviceName || 'Task';
                     const assigneeName = users.find(u => u.id === item.assigneeId)?.name || 'Unassigned';
                     
                     return (
                       <div key={idx} className="matte-3d" style={{ display: 'flex', alignItems: 'flex-start', gap: '16px', padding: '16px', background: 'white' }}>
                         <div style={{ paddingTop: '2px' }}>
                           {isDone ? (
                             <CheckCircle size={24} color="var(--green)" />
                           ) : (
                             <div onClick={(e) => markTaskDone(item.id, title, e)} style={{ width: '22px', height: '22px', borderRadius: '4px', border: '2px solid var(--text-hint)', cursor: 'pointer' }} title="Mark Done"></div>
                           )}
                         </div>
                         <div style={{ flex: 1 }}>
                           <h4 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: isDone ? 'var(--text-hint)' : 'var(--text-primary)', textDecoration: isDone ? 'line-through' : 'none' }}>{title} {item.dueTime ? `at ${item.dueTime}` : ''}</h4>
                           <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '6px' }}>
                             <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px', background: 'rgba(0,0,0,0.05)', padding: '2px 8px', borderRadius: '6px' }}>
                               <User size={12}/> {assigneeName}
                             </span>
                             <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Status: {item.status}</span>
                           </div>
                         </div>
                         {(isAdmin || item.createdBy === currentUser?.uid) && (
                           <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                             <button onClick={(e) => { e.stopPropagation(); openEditModal(item, 'task'); }} style={{ background: 'transparent', border: 'none', color: 'var(--color-ocean-blue)', cursor: 'pointer', padding: '4px' }}>
                               <Edit2 size={16}/>
                             </button>
                             <button onClick={(e) => handleDeleteItem(item.id, 'task', e)} style={{ background: 'transparent', border: 'none', color: 'var(--color-deep-orange)', cursor: 'pointer', padding: '4px' }}>
                               <Trash2 size={16}/>
                             </button>
                           </div>
                         )}
                       </div>
                     );
                   } else {
                     return (
                       <div key={idx} className="matte-3d" style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '16px', borderLeft: item.type === 'urgent' ? '4px solid var(--color-deep-orange)' : '4px solid var(--color-ocean-blue)', background: 'white' }}>
                         <div style={{ width: '40px', height: '40px', borderRadius: '10px', background: item.type === 'urgent' ? 'var(--orange-subtle)' : 'var(--blue-subtle)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: item.type === 'urgent' ? 'var(--color-deep-orange)' : 'var(--color-ocean-blue)' }}>
                           <CalendarIcon size={20}/>
                         </div>
                         <div style={{ flex: 1 }}>
                           <h4 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: 'var(--text-primary)' }}>{item.title} {item.timeStr ? `at ${item.timeStr}` : ''}</h4>
                           <p style={{ margin: '4px 0 0 0', fontSize: '13px', color: 'var(--text-secondary)', fontWeight: 500 }}>{item.type.charAt(0).toUpperCase() + item.type.slice(1)} Event</p>
                         </div>
                         {(isAdmin || item.createdBy === currentUser?.uid) && (
                           <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                             <button onClick={(e) => { e.stopPropagation(); openEditModal(item, 'event'); }} style={{ background: 'transparent', border: 'none', color: 'var(--color-ocean-blue)', cursor: 'pointer', padding: '4px' }}>
                               <Edit2 size={16}/>
                             </button>
                             <button onClick={(e) => handleDeleteItem(item.id, 'event', e)} style={{ background: 'transparent', border: 'none', color: 'var(--color-deep-orange)', cursor: 'pointer', padding: '4px' }}>
                               <Trash2 size={16}/>
                             </button>
                           </div>
                         )}
                       </div>
                     );
                   }
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CREATE ITEM MODAL */}
      {isEventModalOpen && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <form onSubmit={handleAddEvent} className="matte-3d" style={{ background: 'white', width: '440px', borderRadius: '16px', padding: '32px', position: 'relative' }}>
            <button type="button" onClick={() => setIsEventModalOpen(false)} style={{ position: 'absolute', top: '24px', right: '24px', background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-hint)' }}>
              <X size={24}/>
            </button>
            <h3 style={{ margin: '0 0 24px 0', fontSize: '20px', fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '12px' }}>
              {viewMode === 'deadlines' ? <CheckSquare size={28} color="var(--color-ocean-blue)"/> : <CalendarIcon size={28} color="var(--color-ocean-blue)"/>}
              {editItemId ? (viewMode === 'deadlines' ? 'Edit Deadline' : 'Edit Event') : (viewMode === 'deadlines' ? 'New Deadline' : 'New Event')}
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div>
                <input 
                  type="text" 
                  value={newEventTitle}
                  onChange={e => setNewEventTitle(e.target.value)}
                  placeholder={viewMode === 'deadlines' ? "Task Title" : "Event Title"}
                  required
                  style={{ width: '100%', padding: '12px 0', border: 'none', borderBottom: '2px solid var(--color-ocean-blue)', outline: 'none', fontSize: '20px', fontWeight: 600, color: 'var(--text-primary)' }}
                />
              </div>
              
              <div style={{ display: 'flex', gap: '16px' }}>
                <div style={{ flex: 1 }}>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}>Date</label>
                  <input 
                    type="date" 
                    value={newEventDate}
                    onChange={e => setNewEventDate(e.target.value)}
                    required
                    className="matte-3d-inset"
                    style={{ width: '100%', padding: '12px 16px', border: 'none', outline: 'none', fontSize: '14px' }}
                  />
                </div>
                <div style={{ flex: 1 }}>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}>Time (Optional)</label>
                  <input 
                    type="time" 
                    value={newEventTime}
                    onChange={e => setNewEventTime(e.target.value)}
                    className="matte-3d-inset"
                    style={{ width: '100%', padding: '12px 16px', border: 'none', outline: 'none', fontSize: '14px' }}
                  />
                </div>
              </div>

              {viewMode === 'deadlines' && isAdmin && (
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}>Assign To</label>
                  <select 
                    value={newEventAssignee}
                    onChange={e => setNewEventAssignee(e.target.value)}
                    required
                    className="matte-3d-inset"
                    style={{ width: '100%', padding: '12px 16px', border: 'none', outline: 'none', fontSize: '14px', background: 'transparent' }}
                  >
                    <option value="" disabled>Select User</option>
                    {users.map(u => (
                      <option key={u.id} value={u.id}>{u.name}</option>
                    ))}
                  </select>
                </div>
              )}

              {viewMode === 'team_events' && (
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}>Event Type</label>
                  <select 
                    value={newEventType}
                    onChange={e => setNewEventType(e.target.value)}
                    className="matte-3d-inset"
                    style={{ width: '100%', padding: '12px 16px', border: 'none', outline: 'none', fontSize: '14px', background: 'transparent' }}
                  >
                    <option value="meeting">Meeting</option>
                    <option value="urgent">Urgent</option>
                    <option value="holiday">Holiday</option>
                  </select>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '16px' }}>
                <button type="submit" className="btn-primary">
                  Save
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

    </div>
  );
};

export default CalendarView;
