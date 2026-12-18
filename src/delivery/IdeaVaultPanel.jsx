import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
} from 'firebase/firestore';
import {
  Bell,
  ExternalLink,
  Layers,
  Lightbulb,
  Plus,
  Trash2,
} from 'lucide-react';
import { db } from '../firebase';
import { toDateStr } from './engine';
import { normalizeWorkUrl, openWorkLink } from './templates';
import { createAddOnDeliverable } from './deliveryActions';
import AutoGrowTextarea from '../components/AutoGrowTextarea';
import MobileExpandableText from '../components/MobileExpandableText';

const IDEA_STATUSES = [
  { key: 'all', label: 'All' },
  { key: 'revisit', label: 'Revisit Due' },
  { key: 'raw', label: 'Raw' },
  { key: 'shortlisted', label: 'Shortlisted' },
  { key: 'planned', label: 'Planned' },
  { key: 'parked', label: 'Parked' },
  { key: 'used', label: 'Used' },
];

const STATUS_STYLE = {
  raw: { bg: '#F1F5F9', color: '#475569' },
  shortlisted: { bg: '#EFF6FF', color: '#0066CC' },
  planned: { bg: '#F3E8FF', color: '#7C3AED' },
  parked: { bg: '#FFFBEB', color: '#B45309' },
  used: { bg: '#DCFCE7', color: '#15803D' },
};

export default function IdeaVaultPanel({
  clients = [],
  cycle,
  offConfig,
  currentUser,
  userData,
  isManager = false,
  onToast,
}) {
  const [ideas, setIdeas] = useState([]);
  const [filter, setFilter] = useState('all');
  const [text, setText] = useState('');
  const [clientId, setClientId] = useState('');
  const [workLink, setWorkLink] = useState('');
  const [revisitAt, setRevisitAt] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [saving, setSaving] = useState(false);

  const activeClients = useMemo(() => clients.filter((c) => c.status !== 'Closed'), [clients]);
  const todayStr = toDateStr(new Date());

  useEffect(() => {
    let fallbackUnsub = null;
    const q = query(collection(db, 'ideas'), orderBy('createdAt', 'desc'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = [];
        snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
        setIdeas(list);
      },
      () => {
        // Fallback without orderBy if index missing
        if (!fallbackUnsub) {
          fallbackUnsub = onSnapshot(collection(db, 'ideas'), (snap) => {
            const list = [];
            snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
            list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
            setIdeas(list);
          });
        }
      }
    );
    return () => {
      unsub();
      if (fallbackUnsub) fallbackUnsub();
    };
  }, []);

  const dueRevisitCount = useMemo(
    () => ideas.filter((i) => i.revisitAt && i.revisitAt <= todayStr && i.status !== 'used' && i.status !== 'planned').length,
    [ideas, todayStr]
  );

  const filteredIdeas = useMemo(() => {
    return ideas.filter((i) => {
      if (filter === 'all') return true;
      if (filter === 'revisit') {
        return Boolean(i.revisitAt && i.revisitAt <= todayStr && i.status !== 'used');
      }
      return (i.status || 'raw') === filter;
    });
  }, [ideas, filter, todayStr]);

  const handleCapture = async (e) => {
    e.preventDefault();
    if (!text.trim() || saving) return;
    setSaving(true);
    try {
      const clientObj = activeClients.find((c) => c.id === clientId);
      const tags = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      await addDoc(collection(db, 'ideas'), {
        text: text.trim(),
        clientId: clientObj?.id || null,
        clientName: clientObj?.name || 'Agency / General',
        tags,
        workLink: normalizeWorkUrl(workLink),
        revisitAt: revisitAt || '',
        status: revisitAt ? 'parked' : 'raw',
        deliverableId: null,
        createdBy: currentUser?.uid || null,
        createdByName: userData?.name || 'Team',
        createdAt: Date.now(),
      });
      setText('');
      setWorkLink('');
      setRevisitAt('');
      setTagsInput('');
      onToast?.('Idea saved to Idea Vault!');
    } catch (err) {
      onToast?.('Save failed: ' + (err?.message || 'Error'));
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (ideaId, status) => {
    await updateDoc(doc(db, 'ideas', ideaId), { status, updatedAt: Date.now() });
  };

  const handleConvertToDeliverable = async (idea) => {
    const client = activeClients.find((c) => c.id === idea.clientId) || activeClients[0];
    if (!client) {
      onToast?.('Create an active client first to convert an idea.');
      return;
    }
    const created = await createAddOnDeliverable({
      client,
      title: idea.text.slice(0, 90),
      serviceName: idea.text.slice(0, 50),
      cycle,
      publishDate: toDateStr(new Date(Date.now() + 4 * 86400000)),
      isAddOn: true,
      offConfig,
      createdBy: currentUser?.uid,
    });
    await updateDoc(doc(db, 'ideas', idea.id), {
      status: 'planned',
      deliverableId: created.id,
      updatedAt: Date.now(),
    });
    onToast?.(`Converted idea into deliverable for ${client.name}!`);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {/* 2-Second Idea Capture Card */}
      <form
        onSubmit={handleCapture}
        style={{ background: '#FFFFFF', borderRadius: '16px', padding: '14px 16px', boxShadow: '0 1px 4px rgba(15,23,42,0.05)', display: 'flex', flexDirection: 'column', gap: '9px' }}
      >
        <div style={{ fontSize: '14px', fontWeight: 800, color: '#0F172A', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Lightbulb size={16} color="#F59E0B" /> Quick Capture Future Idea
        </div>
        <AutoGrowTextarea
          required
          minHeight={58}
          maxHeight={168}
          placeholder="Capture any campaign, reel, ad hook, or future client idea before it’s forgotten..."
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <select
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            style={{ flex: 1, minWidth: '140px', padding: '9px 10px', borderRadius: '10px', border: '1px solid #E2E8F0', fontSize: '13px', background: '#FFFFFF' }}
          >
            <option value="">Agency / General</option>
            {activeClients.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <input
            type="date"
            title="Revisit reminder date (optional)"
            value={revisitAt}
            onChange={(e) => setRevisitAt(e.target.value)}
            style={{ flex: 1, minWidth: '130px', padding: '9px 10px', borderRadius: '10px', border: '1px solid #E2E8F0', fontSize: '13px' }}
          />
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <input
            type="url"
            placeholder="Drive / Inspiration link (optional)"
            value={workLink}
            onChange={(e) => setWorkLink(e.target.value)}
            style={{ flex: 2, minWidth: '150px', padding: '9px 10px', borderRadius: '10px', border: '1px solid #E2E8F0', fontSize: '12.5px' }}
          />
          <input
            type="text"
            placeholder="Tags (reel, offer, eid)"
            value={tagsInput}
            onChange={(e) => setTagsInput(e.target.value)}
            style={{ flex: 1, minWidth: '120px', padding: '9px 10px', borderRadius: '10px', border: '1px solid #E2E8F0', fontSize: '12.5px' }}
          />
        </div>
        <button
          type="submit"
          disabled={saving}
          style={{ width: '100%', padding: '11px', borderRadius: '11px', border: 'none', background: '#0066CC', color: '#FFFFFF', fontSize: '13.5px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px', cursor: 'pointer' }}
        >
          <Plus size={15} /> {saving ? 'Saving...' : 'Save Idea'}
        </button>
      </form>

      {/* Filter Pills */}
      <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', WebkitOverflowScrolling: 'touch', scrollbarWidth: 'none' }}>
        {IDEA_STATUSES.map((st) => {
          const active = filter === st.key;
          return (
            <button
              key={st.key}
              type="button"
              onClick={() => setFilter(st.key)}
              style={{
                flexShrink: 0,
                padding: '6px 11px',
                borderRadius: '999px',
                border: active ? '1px solid #0066CC' : '1px solid #E2E8F0',
                background: active ? '#0066CC' : '#FFFFFF',
                color: active ? '#FFFFFF' : '#475569',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {st.label}
              {st.key === 'revisit' && dueRevisitCount > 0 ? ` (${dueRevisitCount})` : ''}
            </button>
          );
        })}
      </div>

      {/* Idea Cards */}
      {filteredIdeas.length === 0 ? (
        <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '28px', textAlign: 'center', color: '#64748B', fontSize: '13.5px' }}>
          No ideas in this view yet. Capture one above or ask Nova: &ldquo;Save idea: ...&rdquo;
        </div>
      ) : (
        filteredIdeas.map((idea) => {
          const stStyle = STATUS_STYLE[idea.status || 'raw'] || STATUS_STYLE.raw;
          const isDueRevisit = idea.revisitAt && idea.revisitAt <= todayStr && idea.status !== 'used';

          return (
            <div
              key={idea.id}
              style={{
                background: '#FFFFFF',
                borderRadius: '16px',
                padding: '14px',
                boxShadow: '0 1px 4px rgba(15,23,42,0.05)',
                border: isDueRevisit ? '1.5px solid #F59E0B' : '1px solid rgba(15,23,42,0.04)',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#0066CC' }}>{idea.clientName || 'Agency / General'}</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  {isDueRevisit && (
                    <span style={{ fontSize: '10.5px', fontWeight: 800, background: '#FEF3C7', color: '#B45309', padding: '2px 7px', borderRadius: '6px', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                      <Bell size={10} /> Revisit
                    </span>
                  )}
                  <span style={{ fontSize: '11px', fontWeight: 700, background: stStyle.bg, color: stStyle.color, padding: '2px 8px', borderRadius: '6px', textTransform: 'capitalize' }}>
                    {idea.status || 'raw'}
                  </span>
                </div>
              </div>

              <MobileExpandableText
                text={idea.text}
                title={idea.clientName || 'Idea Details'}
                subtitle={idea.createdByName ? `By ${idea.createdByName}` : ''}
                maxLines={3}
                threshold={95}
                fontSize={14}
                fontWeight={600}
                color="#0F172A"
              />

              {((idea.tags || []).length > 0 || idea.revisitAt) && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', alignItems: 'center' }}>
                  {(idea.tags || []).map((t) => (
                    <span key={t} style={{ fontSize: '11px', fontWeight: 600, background: '#F1F5F9', color: '#475569', padding: '2px 7px', borderRadius: '6px' }}>
                      #{t}
                    </span>
                  ))}
                  {idea.revisitAt && (
                    <span style={{ fontSize: '11px', fontWeight: 600, color: '#64748B' }}>
                      Revisit: {idea.revisitAt}
                    </span>
                  )}
                </div>
              )}

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center', marginTop: '2px' }}>
                {idea.workLink && (
                  <button
                    type="button"
                    onClick={() => openWorkLink(idea.workLink)}
                    style={{ padding: '6px 10px', borderRadius: '8px', border: '1px solid #BFDBFE', background: '#EFF6FF', color: '#0066CC', fontSize: '11.5px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
                  >
                    <ExternalLink size={12} /> Open Link
                  </button>
                )}
                {isManager && !idea.deliverableId && idea.status !== 'used' && (
                  <button
                    type="button"
                    onClick={() => handleConvertToDeliverable(idea)}
                    style={{ padding: '6px 10px', borderRadius: '8px', border: 'none', background: '#F3E8FF', color: '#7C3AED', fontSize: '11.5px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
                  >
                    <Layers size={12} /> Turn into Deliverable
                  </button>
                )}
                <select
                  value={idea.status || 'raw'}
                  onChange={(e) => handleStatusChange(idea.id, e.target.value)}
                  style={{ padding: '5px 8px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '11.5px', fontWeight: 700, background: '#FFFFFF' }}
                >
                  <option value="raw">Raw</option>
                  <option value="shortlisted">Shortlisted</option>
                  <option value="planned">Planned</option>
                  <option value="parked">Parked</option>
                  <option value="used">Used</option>
                </select>
                {(isManager || idea.createdBy === currentUser?.uid) && (
                  <button
                    type="button"
                    onClick={() => deleteDoc(doc(db, 'ideas', idea.id))}
                    style={{ marginLeft: 'auto', background: 'none', border: 'none', color: '#DC2626', cursor: 'pointer', padding: '4px' }}
                    aria-label="Delete idea"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}
