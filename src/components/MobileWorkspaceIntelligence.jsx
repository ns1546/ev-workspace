import React, { useMemo, useState } from 'react';
import { Sparkles, AlertTriangle, Clock, CheckCircle2, ArrowRight, Zap, Flame, ChevronDown, ChevronUp } from 'lucide-react';

/**
 * Evorise Smart Workspace Intelligence Card
 * Analyzes live tasks, deadlines, and completion velocity to surface
 * the single highest-leverage next action for the user in 1 tap.
 */
const MobileWorkspaceIntelligence = ({
  tasks = [],
  unreadAlerts = 0,
  userName = 'Team',
  compact = false,
  onNavigate,
  onQuickCreate,
}) => {
  const [expanded, setExpanded] = useState(false);
  const insight = useMemo(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    const pending = tasks.filter(t => t.status !== 'Done' && t.status !== 'Archived');
    const done = tasks.filter(t => t.status === 'Done');
    const overdue = pending.filter(t => t.dueDate && t.dueDate < todayStr);
    const highPriority = pending.filter(t => t.priority === 'High' || t.priority === 'Urgent');
    const dueToday = pending.filter(t => t.dueDate === todayStr);
    const completionPct = tasks.length > 0 ? Math.round((done.length / tasks.length) * 100) : 100;

    if (overdue.length > 0) {
      const top = overdue[0];
      const topTitle = top.customName || top.taskName || top.title || top.serviceName || 'Overdue Task';
      return {
        tone: 'urgent',
        badge: 'Priority Alert',
        headline: `${overdue.length} overdue ${overdue.length === 1 ? 'task' : 'tasks'}`,
        subtext: `Start with "${topTitle}" — due ${top.dueDate}. Clearing overdue items first protects client SLAs.`,
        ctaLabel: 'Focus Now',
        ctaTarget: 'myday',
        icon: <AlertTriangle size={18} />,
        metrics: [
          { label: 'Overdue', value: overdue.length, color: '#FF3B30' },
          { label: 'High', value: highPriority.length, color: '#FF6820' },
          { label: 'Done', value: `${completionPct}%`, color: '#34C759' },
        ],
      };
    }

    if (highPriority.length > 0) {
      const top = highPriority[0];
      const topTitle = top.customName || top.taskName || top.title || top.serviceName || 'Priority Task';
      return {
        tone: 'focus',
        badge: 'Focus Recommendation',
        headline: `${highPriority.length} urgent ${highPriority.length === 1 ? 'task' : 'tasks'} ready`,
        subtext: `Recommended next: "${topTitle}". Knock this out while your momentum is high.`,
        ctaLabel: 'Open My Day',
        ctaTarget: 'myday',
        icon: <Flame size={18} />,
        metrics: [
          { label: 'High', value: highPriority.length, color: '#FF6820' },
          { label: 'Due Today', value: dueToday.length, color: '#0066CC' },
          { label: 'Done', value: `${completionPct}%`, color: '#34C759' },
        ],
      };
    }

    if (pending.length > 0) {
      return {
        tone: 'steady',
        badge: 'Workspace Intelligence',
        headline: `${pending.length} active ${pending.length === 1 ? 'task' : 'tasks'} in queue · ${completionPct}% complete`,
        subtext: unreadAlerts > 0
          ? `You also have ${unreadAlerts} unread ${unreadAlerts === 1 ? 'alert' : 'alerts'}. Stay ahead with an Instant Sprint.`
          : `Zero overdue blockers. Great pace, ${userName} — jump into Instant Work or clear your queue.`,
        ctaLabel: 'Start Sprint',
        ctaTarget: 'instant',
        icon: <Sparkles size={18} />,
        metrics: [
          { label: 'Queue', value: pending.length, color: '#0066CC' },
          { label: 'Alerts', value: unreadAlerts, color: '#FF6820' },
          { label: 'Velocity', value: `${completionPct}%`, color: '#34C759' },
        ],
      };
    }

    return {
      tone: 'clear',
      badge: 'All Clear',
      headline: `All clear · ${done.length} completed`,
      subtext: `Everything is caught up. Create a quick task or ask Nova AI to plan tomorrow's priorities.`,
      ctaLabel: 'Ask Nova AI',
      ctaTarget: 'nova',
      icon: <CheckCircle2 size={18} />,
      metrics: [
        { label: 'Completed', value: done.length, color: '#34C759' },
        { label: 'Pending', value: 0, color: '#0066CC' },
        { label: 'Alerts', value: unreadAlerts, color: '#FF9500' },
      ],
    };
  }, [tasks, unreadAlerts, userName]);

  const toneStyles = {
    urgent: {
      accent: '#FF3B30',
      softBg: 'rgba(255, 59, 48, 0.08)',
      border: 'rgba(255, 59, 48, 0.22)',
      ctaBg: 'linear-gradient(135deg, #FF3B30, #D92D20)',
    },
    focus: {
      accent: '#FF6820',
      softBg: 'rgba(255, 104, 32, 0.08)',
      border: 'rgba(255, 104, 32, 0.22)',
      ctaBg: 'linear-gradient(135deg, #FF6820, #E0500D)',
    },
    steady: {
      accent: '#0066CC',
      softBg: 'rgba(0, 102, 204, 0.08)',
      border: 'rgba(0, 102, 204, 0.2)',
      ctaBg: 'linear-gradient(135deg, #0066CC, #004FA3)',
    },
    clear: {
      accent: '#34C759',
      softBg: 'rgba(52, 199, 89, 0.09)',
      border: 'rgba(52, 199, 89, 0.22)',
      ctaBg: 'linear-gradient(135deg, #28B44D, #1E943D)',
    },
  }[insight.tone];

  const handleCta = () => {
    if (insight.ctaTarget === 'nova') {
      window.dispatchEvent(new CustomEvent('open-nova'));
      return;
    }
    if (onNavigate) {
      onNavigate(insight.ctaTarget);
    } else {
      window.dispatchEvent(new CustomEvent('navigate', { detail: { menu: insight.ctaTarget } }));
    }
  };

  if (compact) {
    return (
      <div
        className="evo-intel-compact"
        style={{
          borderColor: toneStyles.border,
          background: '#FFFFFF',
        }}
      >
        <div className="evo-intel-compact__icon" style={{ background: toneStyles.softBg, color: toneStyles.accent }}>
          {insight.icon}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 11, fontWeight: 800, color: toneStyles.accent, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            {insight.badge}
          </div>
          <div style={{ fontSize: 13.5, fontWeight: 700, color: '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: 1 }}>
            {insight.headline}
          </div>
        </div>
        <button
          type="button"
          onClick={handleCta}
          style={{
            border: 'none',
            borderRadius: 10,
            padding: '7px 11px',
            background: toneStyles.softBg,
            color: toneStyles.accent,
            fontSize: 12,
            fontWeight: 700,
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
          {insight.ctaLabel}
        </button>
      </div>
    );
  }

  return (
    <div
      className="evo-intel-card"
      style={{
        background: 'var(--evo-surface, #FFFFFF)',
        borderColor: toneStyles.border,
        padding: expanded ? '13px 14px' : '9px 12px',
        borderRadius: 15,
        margin: '0 14px 10px',
        transition: 'all 0.22s cubic-bezier(0.22, 1, 0.36, 1)',
      }}
    >
      {/* Compact Animated Trigger Bar (Always Visible) */}
      <div
        onClick={() => setExpanded(prev => !prev)}
        role="button"
        tabIndex={0}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          cursor: 'pointer',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0, flex: 1 }}>
          <span
            className="evo-intel-pulse-dot"
            style={{
              width: 9,
              height: 9,
              borderRadius: '50%',
              background: toneStyles.accent,
              boxShadow: `0 0 0 4px ${toneStyles.softBg}`,
              flexShrink: 0,
            }}
          />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--evo-text, #0F172A)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {insight.headline}
            </div>
            {!expanded && (
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--evo-text-subtle, #64748B)', marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {insight.metrics.map(m => `${m.value} ${m.label}`).join(' · ')}
              </div>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <button
            type="button"
            className="evo-intel-card__nova"
            onClick={(e) => {
              e.stopPropagation();
              window.dispatchEvent(new CustomEvent('open-nova'));
            }}
          >
            <Sparkles size={12} />
            <span>Nova</span>
          </button>
          <span
            style={{
              width: 26,
              height: 26,
              borderRadius: 8,
              background: '#F1F5F9',
              color: '#475569',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'transform 0.2s ease',
              transform: expanded ? 'rotate(180deg)' : 'rotate(0deg)',
            }}
          >
            <ChevronDown size={15} />
          </span>
        </div>
      </div>

      {/* Smoothly Expanded Details */}
      {expanded && (
        <div className="evo-intel-expand" style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid rgba(15,23,42,0.06)' }}>
          <p className="evo-intel-card__subtext" style={{ marginTop: 0 }}>{insight.subtext}</p>

          <div className="evo-intel-card__metrics">
            {insight.metrics.map((m, idx) => (
              <div key={idx} className="evo-intel-card__metric">
                <span className="evo-intel-card__metric-val" style={{ color: m.color }}>{m.value}</span>
                <span className="evo-intel-card__metric-lbl">{m.label}</span>
              </div>
            ))}
          </div>

          <div className="evo-intel-card__actions">
            <button
              type="button"
              className="evo-intel-card__cta"
              style={{ background: toneStyles.ctaBg }}
              onClick={handleCta}
            >
              <span>{insight.ctaLabel}</span>
              <ArrowRight size={15} />
            </button>
            <button
              type="button"
              className="evo-intel-card__secondary"
              onClick={() => {
                if (onQuickCreate) onQuickCreate();
                else window.dispatchEvent(new CustomEvent('open-command-palette', { detail: { mode: 'create' } }));
              }}
            >
              <Zap size={14} color="#FF6820" />
              <span>Quick Task</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default MobileWorkspaceIntelligence;
