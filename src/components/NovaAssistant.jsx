import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, Send, Cpu, Sparkles, CheckCircle, Zap, Trash2, Volume2, VolumeX } from 'lucide-react';
import { db } from '../firebase';
import {
    doc,
    collection,
    addDoc,
    query,
    where,
    getDocs,
    updateDoc,
    onSnapshot,
    serverTimestamp,
} from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { useNotifications } from '../contexts/NotificationContext';
import { useIsMobile } from '../hooks/useIsMobile';
import { safeDelete } from '../utils/trashService';
import NovaMascot3D from './NovaMascot3D';
import { formatCycle, computeRisk } from '../delivery/engine';
import { reportStageDelay } from '../delivery/deliveryActions';
import NovaRichMessage from './NovaRichMessage';
import {
    dispatchNativeAlert,
    scheduleExactNativeAlert,
} from '../utils/nativeAlertBridge';

const getK = (reversedB64) => window.atob(reversedB64.split('').reverse().join(''));

// Primary Groq key from env (VITE_GROQ_API_KEY), followed by backup pool
const GROQ_API_KEYS = [
    import.meta.env.VITE_GROQ_API_KEY,
    getK('=YGS0FzUHZjTiljS3V3NmhnW3NGNN10Z1llRzIWekd0VnxUWzVHbiBlQJN2VkVFewhGcsFzXrN3Z'),
    getK('=kFezIlb2hmNLtkU5xkVOllYqlmQrxme4llRzIWekd0VUFzdycFdupFdXdzYyskayhmYah2XrN3Z'),
    getK('=IlUNlXQLxUb2FkY2JTdpZlYSVGTSB1QOllRzIWekd0V0N2UmNDZUFEVidjSshXa1FjNi12XrN3Z'),
].filter(Boolean);

const GROQ_MODELS = [
    'openai/gpt-oss-120b',
    'qwen/qwen3.8-27b',
    'openai/gpt-oss-20b',
];

let currentKeyIndex = 0;

// Robust parser for EXECUTE: toolName("arg1", "arg2", ...) handling commas inside quotes
const parseToolArgs = (rawArgsStr = '') => {
    const args = [];
    let current = '';
    let quoteChar = null;
    let escaped = false;

    for (let i = 0; i < rawArgsStr.length; i++) {
        const ch = rawArgsStr[i];
        if (escaped) {
            current += ch;
            escaped = false;
            continue;
        }
        if (ch === '\\') {
            escaped = true;
            continue;
        }
        if ((ch === '"' || ch === "'") && (!quoteChar || quoteChar === ch)) {
            quoteChar = quoteChar ? null : ch;
            continue;
        }
        if (ch === ',' && !quoteChar) {
            args.push(current.trim());
            current = '';
            continue;
        }
        current += ch;
    }
    if (current.trim().length > 0 || rawArgsStr.includes(',')) {
        args.push(current.trim());
    }
    return args;
};

const computeAlarmNextMs = (timeStr) => {
    if (!timeStr || !timeStr.includes(':')) return Date.now() + 15 * 60 * 1000;
    const [hStr, mStr] = timeStr.split(':');
    const h = parseInt(hStr, 10) || 9;
    const m = parseInt(mStr, 10) || 0;
    const now = new Date();
    const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m, 0, 0);
    if (target.getTime() <= Date.now() + 1000) {
        target.setDate(target.getDate() + 1);
    }
    return target.getTime();
};

const NovaAssistant = () => {
    const { currentUser, userData } = useAuth();
    const { notifications = [], unreadCount = 0, markAsRead, markAllAsRead } = useNotifications() || {};
    const unreadAlertsList = useMemo(
        () => notifications.filter(n => !n.deletedBy?.includes(currentUser?.uid) && !n.readBy?.includes(currentUser?.uid)),
        [notifications, currentUser?.uid]
    );
    const isMobile = useIsMobile();
    const userRole = userData?.role || 'Employee';
    const isAdmin = ['admin', 'administrator', 'partner'].includes(userRole.toLowerCase());
    const myUid = currentUser?.uid || userData?.uid || userData?.id || '';
    const myName = userData?.name || currentUser?.displayName || 'Boss';

    const [isOpen, setIsOpen] = useState(false);
    const [voiceSpeakReplies, setVoiceSpeakReplies] = useState(false);
    const memoryStorageKey = myUid ? `nova_memory_v3_${myUid}` : 'nova_memory_v3_guest';
    const buildWelcomeMessage = () => ([
        {
            role: 'assistant',
            content: `Hello ${myName || 'there'}! I am Nova — your personalized 3D AI Chief of Staff. I have live visibility into ${isAdmin ? 'every task, timer, alarm, client, meeting, note, and team member' : 'your tasks, timers, alarms, notes, and updates'}. Tell me what you need done!`,
        },
    ]);
    const [messages, setMessages] = useState(() => {
        try {
            const saved = localStorage.getItem(memoryStorageKey);
            if (saved) return JSON.parse(saved);
        } catch (e) { }
        return buildWelcomeMessage();
    });

    useEffect(() => {
        try {
            const saved = localStorage.getItem(memoryStorageKey);
            setMessages(saved ? JSON.parse(saved) : buildWelcomeMessage());
        } catch (e) {
            setMessages(buildWelcomeMessage());
        }
    }, [memoryStorageKey]);
    const [input, setInput] = useState('');
    const [novaState, setNovaState] = useState('idle'); // idle, waving, urgent, warning, thinking, speaking, success, error

    // 3D Edge-Peeking Mascot State
    const [isPeeking, setIsPeeking] = useState(false);
    const [peekExpression, setPeekExpression] = useState('idle');
    const [peekMessage, setPeekMessage] = useState('');
    const [peekBadge, setPeekBadge] = useState('Nova AI');
    const peekTimerRef = useRef(null);
    const lastAlertIdRef = useRef(null);
    const hasProactiveBriefRef = useRef(false);

    // Live Workspace Cache for Instant Omniscient Context
    const [liveData, setLiveData] = useState({
        tasks: [],
        instantTasks: [],
        clients: [],
        users: [],
        meetings: [],
        notices: [],
        alarms: [],
    });

    const messagesEndRef = useRef(null);

    // Trigger Nova to peek out from the edge of the screen, wave its hand, and show an expression
    const triggerNovaPeek = (expr, message, badge = 'Nova AI', durationMs = 9500) => {
        if (peekTimerRef.current) clearTimeout(peekTimerRef.current);
        setPeekExpression(expr);
        setPeekMessage(message);
        setPeekBadge(badge);
        setIsPeeking(true);
        peekTimerRef.current = setTimeout(() => {
            setIsPeeking(false);
            setPeekExpression('idle');
        }, durationMs);
    };

    // Real-time Firestore listeners so Nova truly knows EVERYTHING in the workspace
    useEffect(() => {
        if (!myUid) return;
        const unsubs = [
            onSnapshot(collection(db, 'tasks'), (snap) => {
                const list = [];
                snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
                setLiveData((prev) => ({ ...prev, tasks: list }));
            }),
            onSnapshot(collection(db, 'instant_tasks'), (snap) => {
                const list = [];
                snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
                setLiveData((prev) => ({ ...prev, instantTasks: list }));
            }),
            onSnapshot(collection(db, 'clients'), (snap) => {
                const list = [];
                snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
                setLiveData((prev) => ({ ...prev, clients: list }));
            }),
            onSnapshot(collection(db, 'users'), (snap) => {
                const list = [];
                snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
                setLiveData((prev) => ({ ...prev, users: list }));
            }),
            onSnapshot(collection(db, 'meetings'), (snap) => {
                const list = [];
                snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
                setLiveData((prev) => ({ ...prev, meetings: list }));
            }),
            onSnapshot(collection(db, 'notices'), (snap) => {
                const list = [];
                snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
                setLiveData((prev) => ({ ...prev, notices: list }));
            }),
            onSnapshot(collection(db, `users/${myUid}/alarms`), (snap) => {
                const list = [];
                snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
                setLiveData((prev) => ({ ...prev, alarms: list }));
            }),
        ];
        return () => unsubs.forEach((u) => u && u());
    }, [myUid]);

    // External events: open-nova, toast reactions, and custom nova-peek triggers
    useEffect(() => {
        const handleOpen = (e) => {
            setIsPeeking(false);
            setIsOpen(true);
            if (e?.detail?.prompt) {
                setInput(e.detail.prompt);
            }
        };
        const handleCustomPeek = (e) => {
            const d = e?.detail || {};
            triggerNovaPeek(d.expression || 'waving', d.message || 'Need any help?', d.badge || 'Nova AI', d.duration || 8500);
        };
        const handleToastReaction = (e) => {
            const d = e?.detail || {};
            if (!d.message) return;
            if (d.type === 'error') {
                triggerNovaPeek('error', d.message, 'System Alert', 8000);
            } else if (d.type === 'success') {
                const lower = d.message.toLowerCase();
                const isAlarm = lower.includes('alarm') || lower.includes('sprint');
                triggerNovaPeek(isAlarm ? 'alarm' : 'excited', d.message, isAlarm ? 'Alarm Set' : 'Nice Work!', 6500);
            } else if (d.type === 'warning') {
                triggerNovaPeek('warning', d.message, 'Heads Up', 7500);
            }
        };

        window.addEventListener('open-nova', handleOpen);
        window.addEventListener('open-nova-assistant', handleOpen);
        window.addEventListener('nova-peek', handleCustomPeek);
        window.addEventListener('toast', handleToastReaction);
        return () => {
            window.removeEventListener('open-nova', handleOpen);
            window.removeEventListener('open-nova-assistant', handleOpen);
            window.removeEventListener('nova-peek', handleCustomPeek);
            window.removeEventListener('toast', handleToastReaction);
        };
    }, []);

    // Proactive Alert Watcher: Whenever any alert, message, deadline, or admin broadcast arrives, Nova swoops in!
    useEffect(() => {
        if (!notifications || notifications.length === 0 || !myUid) return;
        const unreadList = notifications.filter((n) => !n.deletedBy?.includes(myUid) && !n.readBy?.includes(myUid));
        if (unreadList.length === 0) return;

        const newest = unreadList[0];
        const isFirstLoad = lastAlertIdRef.current === null;
        if (!isFirstLoad && newest.id === lastAlertIdRef.current) return;
        lastAlertIdRef.current = newest.id;

        const t = (newest.type || 'info').toLowerCase();
        const mod = (newest.module || '').toLowerCase();
        const isBroadcast = t === 'voice-announcement' || mod === 'noticeboard' || newest.targetUid === 'all';
        const isMessage = mod === 'whatsapp' || mod === 'mailbox' || mod === 'chat';
        const isDeadline = t === 'reminder' || Boolean(newest.reminderFor) || (newest.title || '').toLowerCase().includes('deadline');

        const expr =
            mod === 'alarms'
                ? 'alarm'
                : isBroadcast
                    ? 'speaking'
                    : t === 'critical' || t === 'call' || isDeadline
                        ? 'urgent'
                        : t === 'error'
                            ? 'error'
                            : t === 'warning'
                                ? 'warning'
                                : t === 'success'
                                    ? 'excited'
                                    : 'waving';

        const badge =
            isBroadcast
                ? 'Admin Broadcast'
                : mod === 'alarms'
                    ? 'Work Alarm!'
                    : isMessage
                        ? 'New Message'
                        : isDeadline
                            ? 'Deadline Alert'
                            : expr === 'urgent'
                                ? 'Urgent Alert!'
                                : 'New Alert';

        triggerNovaPeek(
            expr,
            `${newest.title || 'Workspace Alert'}: ${newest.body || ''}`.trim(),
            badge,
            isFirstLoad ? 9500 : 12000
        );
    }, [notifications, myUid]);

    // Live NoticeBoard Broadcast Watcher: Surfaces new admin announcements to all users on screen
    const lastNoticeIdRef = useRef(null);
    useEffect(() => {
        if (!myUid) return;
        const unsub = onSnapshot(collection(db, 'notices'), (snap) => {
            const list = [];
            snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
            list.sort((a, b) => (b.createdAt?.toMillis?.() || b.createdAt || 0) - (a.createdAt?.toMillis?.() || a.createdAt || 0));
            if (list.length === 0) return;
            const latest = list[0];
            if (lastNoticeIdRef.current === null) {
                lastNoticeIdRef.current = latest.id;
                return;
            }
            if (latest.id !== lastNoticeIdRef.current) {
                lastNoticeIdRef.current = latest.id;
                triggerNovaPeek(
                    'speaking',
                    `Admin Broadcast: ${latest.title || latest.message || latest.content || 'New workspace announcement'}`,
                    'Broadcast',
                    12000
                );
            }
        }, () => { });
        return () => unsub();
    }, [myUid]);

    // Proactive Startup Workspace Scan: Peeks from screen edge (does NOT block full screen on mobile!)
    useEffect(() => {
        if (!myUid || hasProactiveBriefRef.current || liveData.tasks.length === 0) return;
        hasProactiveBriefRef.current = true;

        const timer = setTimeout(() => {
            const todayStr = new Date().toISOString().split('T')[0];
            const relevantTasks = isAdmin
                ? liveData.tasks
                : liveData.tasks.filter((t) => t.assigneeId === myUid);
            const pending = relevantTasks.filter((t) => t.status !== 'Done' && t.status !== 'Archived');
            const overdue = pending.filter((t) => t.dueDate && t.dueDate < todayStr);
            const highPrio = pending.filter((t) => t.priority === 'High' || t.priority === 'Urgent');

            const hr = new Date().getHours();
            if (overdue.length > 0) {
                triggerNovaPeek(
                    'urgent',
                    `Boss, ${overdue.length} overdue task${overdue.length > 1 ? 's' : ''} need focus! Tap me to clear or schedule alarms.`,
                    'Overdue Alert',
                    11000
                );
            } else if (highPrio.length > 0) {
                triggerNovaPeek(
                    'warning',
                    `Hi ${myName.split(' ')[0]}! ${highPrio.length} high-priority tasks are in queue today.`,
                    'Focus Brief',
                    9500
                );
            } else if (pending.length === 0 && (hr >= 22 || hr < 6)) {
                triggerNovaPeek(
                    'sleepy',
                    `All caught up for tonight, ${myName.split(' ')[0]}. Set an alarm if you have an early start!`,
                    'Night Watch',
                    8500
                );
            } else if (pending.length === 0) {
                triggerNovaPeek(
                    'cool',
                    `Zero overdue blockers, ${myName.split(' ')[0]}! Peak efficiency mode.`,
                    'All Clear',
                    8500
                );
            } else {
                triggerNovaPeek(
                    'waving',
                    `Hey ${myName.split(' ')[0]}! I'm right here whenever you need tasks, alarms, or insights.`,
                    'Nova Online',
                    8000
                );
            }
        }, 2200);

        return () => clearTimeout(timer);
    }, [myUid, liveData.tasks.length, isAdmin, myName]);

    // Periodic Late Instant-Timer Detector
    useEffect(() => {
        if (!myUid || liveData.instantTasks.length === 0) return;
        const activeLate = liveData.instantTasks.filter(
            (t) =>
                (isAdmin || t.assigneeId === myUid) &&
                t.status === 'active' &&
                t.deadline &&
                t.deadline < Date.now()
        );
        if (activeLate.length > 0 && !isOpen) {
            const firstTitle = activeLate[0].title || activeLate[0].taskName || 'Instant Task';
            triggerNovaPeek('urgent', `Countdown expired on "${firstTitle}"! Tap me to handle it.`, 'Timer Overdue', 9500);
        }
    }, [liveData.instantTasks.length, myUid, isAdmin]);

    useEffect(() => {
        if (isOpen) {
            messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        }
    }, [messages, isOpen]);

    useEffect(() => {
        if (messages.length > 0) {
            const trimmed = messages.length > 24 ? messages.slice(messages.length - 24) : messages;
            localStorage.setItem(memoryStorageKey, JSON.stringify(trimmed));
        }
    }, [messages, memoryStorageKey]);

    const handleClearChat = () => {
        const resetMsg = [
            {
                role: 'assistant',
                content: `Memory refreshed, ${myName || 'there'}! Ready for your next command — tasks, alarms, meetings, notes, or updates.`,
            },
        ];
        setMessages(resetMsg);
        localStorage.setItem(memoryStorageKey, JSON.stringify(resetMsg));
    };

    const speakReplyIfEnabled = (text) => {
        if (!voiceSpeakReplies || !text) return;
        const firedNative = dispatchNativeAlert({
            id: `nova_tts_${Date.now()}`,
            title: 'Nova AI',
            body: text.slice(0, 240),
            type: 'voice-announcement',
            module: 'nova',
            speakAloud: true,
            fullScreen: false,
        });
        if (!firedNative && typeof window !== 'undefined' && 'speechSynthesis' in window) {
            try {
                window.speechSynthesis.cancel();
                const u = new SpeechSynthesisUtterance(text.slice(0, 260));
                u.rate = 1.03;
                window.speechSynthesis.speak(u);
            } catch (e) { }
        }
    };

    // Build real, rich, omniscient live workspace snapshot for Llama-3.3-70B
    const buildOmniscientSystemPrompt = () => {
        const todayStr = new Date().toISOString().split('T')[0];
        const relevantTasks = isAdmin
            ? liveData.tasks
            : liveData.tasks.filter((t) => t.assigneeId === myUid);

        const pendingTasks = relevantTasks.filter((t) => t.status !== 'Done' && t.status !== 'Archived');
        const doneTasks = relevantTasks.filter((t) => t.status === 'Done');
        const overdueTasks = pendingTasks.filter((t) => t.dueDate && t.dueDate < todayStr);

        const userMap = {};
        liveData.users.forEach((u) => {
            userMap[u.id] = u.name || u.email || 'Member';
        });
        const clientMap = {};
        liveData.clients.forEach((c) => {
            clientMap[c.id] = c.name || 'Client';
        });

        const topPendingDigest = pendingTasks
            .slice(0, 18)
            .map((t) => {
                const title = t.customName || t.taskName || t.title || t.serviceName || 'Untitled';
                const who = userMap[t.assigneeId] || 'Unassigned';
                const cli = t.clientId ? ` | Client:${clientMap[t.clientId] || ''}` : '';
                return `- "${title}" [Priority:${t.priority || 'Normal'} | Status:${t.status || 'Pending'} | Due:${t.dueDate || 'Flexible'} | Assignee:${who}${cli}]`;
            })
            .join('\n');

        const activeInstantDigest = liveData.instantTasks
            .filter((t) => t.status !== 'done' && t.status !== 'failed')
            .slice(0, 10)
            .map((t) => `- "${t.title || t.taskName}" -> ${userMap[t.assigneeId] || 'Unassigned'} (${t.status || 'active'})`)
            .join('\n');

        const teamDigest = liveData.users
            .filter((u) => u.status !== 'Resigned')
            .map((u) => {
                const ut = liveData.tasks.filter((t) => t.assigneeId === u.id);
                const ud = ut.filter((t) => t.status === 'Done').length;
                return `- ${u.name || 'Unnamed'} (${u.role || 'Employee'}, ${u.email || 'no-email'}): ${ut.length - ud} pending / ${ud} done`;
            })
            .join('\n');

        const clientDigest = liveData.clients
            .slice(0, 15)
            .map((c) => `- ${c.name} (${c.status || 'Active'})`)
            .join('\n');

        const alarmDigest = liveData.alarms
            .map((a) => `- "${a.label}" at ${a.time} (${a.enabled ? 'ON' : 'OFF'})`)
            .join('\n');

        const activeMeetings = liveData.meetings.filter((m) => m.status === 'active');

        return `You are NOVA, the hyper-intelligent 3D AI Chief of Staff & Autonomous Workspace Operator inside Evorise Workspace.
Current Timestamp: ${new Date().toLocaleString()} (Today ISO: ${todayStr})
Talking To: ${myName} (Role: ${userRole}, Admin Access: ${isAdmin ? 'YES' : 'NO'}, Email: ${currentUser?.email || userData?.email || ''})

=== LIVE WORKSPACE TELEMETRY (100% REAL-TIME FIRESTORE DATA) ===
• Tasks (${isAdmin ? 'All Agency' : 'Your Queue'}): ${pendingTasks.length} Pending | ${overdueTasks.length} Overdue | ${doneTasks.length} Completed
• Active Instant Countdowns: ${liveData.instantTasks.filter((t) => t.status !== 'done' && t.status !== 'failed').length}
• Unread Notifications: ${unreadCount}
• Live Active Meetings: ${activeMeetings.length}
• Active Team Members (${liveData.users.filter((u) => u.status !== 'Resigned').length}):
${teamDigest || 'None loaded'}
• Clients (${liveData.clients.length}):
${clientDigest || 'None loaded'}
• Top Pending Tasks:
${topPendingDigest || 'No pending tasks!'}
• Running Instant Timers:
${activeInstantDigest || 'No running instant timers.'}
• User's Personal Work Alarms:
${alarmDigest || 'No work alarms set yet.'}

=== COGNITIVE & LANGUAGE DIRECTIVES ===
1. Elite Executive Intelligence: Reason deeply over the live telemetry above. Give concrete names, numbers, overdue items, bottlenecks, and smart recommendations — never vague filler.
2. Language Mirroring (CRITICAL):
   - If the user writes in English, reply in crisp, smart, executive English.
   - If the user writes in Bangla or Banglish (e.g., "ki obostha", "amar task gula dekhao", "9 tay alarm dao"), reply in natural, warm, intelligent Bangladeshi Banglish/Bangla ("Ji Boss, ekhoni kore dicchi!"). Never use robotic phrasing or Hindi.
3. Autonomous Action Execution: Whenever the user asks you to DO something (create/complete/assign a task, launch an instant timer, set a work alarm, create a note, post a notice, send internal mail, start a meeting, navigate, etc.), EXECUTE IT IMMEDIATELY using the tool protocol below! You may chain multiple EXECUTE lines in one turn.
4. Response Style (Mobile Executive Card Format): Always structure replies with crisp Markdown headings (\`### Overview\`, \`### Next Actions\`), numbered action steps (\`1.\`), and concise bullet points (\`• **Task Name** — detail\`). Use **bold** highlights and UPPERCASE status tags like OVERDUE, HIGH PRIORITY, DONE cleanly. NEVER output wide pipe tables (\`| a | b |\`). Finish every sentence cleanly.
5. Safety Gate: ONLY ask "Should I proceed?" before calling \`deleteClient\`, \`deleteUser\`, \`makeAnnouncement\`, or \`makeVoiceAnnouncement\` unless the user explicitly confirmed ("yes", "confirm", "send it now").

=== TOOL EXECUTION PROTOCOL ===
Append one or more tool calls at the VERY END of your message, each on its own line, using double quotes around every argument:
EXECUTE: toolName("arg1", "arg2", "arg3")

AVAILABLE TOOLS:
1. navigate("page")
   Valid pages: dashboard, myday, delivery, alarms, instant, evoboard, clients, calendar, meetings, whatsapp, mailbox, noticeboard, evonotes, team, linkhub, notifications, performance, reports, analytics, settings
2. createEvoTask("title", "priority", "dueDateYYYY-MM-DD", "assigneeNameOrSelf", "clientNameOptional")
   Creates a full task in Firestore \`tasks\` (shows in My Day & EvoBoard). Priority: High, Medium, Low.
3. completeTask("taskTitleSubstring")
   Marks a matching pending task (or instant task) as Done immediately!
   CRITICAL SCOPING RULE: When the user asks to complete "my tasks" or "all my pending tasks", ONLY touch tasks assigned to ${myName} — NEVER complete another team member's tasks!
4. completeMyPendingTasks()
   Marks ONLY the current user's (${myName}'s) own pending tasks as Done (strictly filtered to assigneeId === current user). Never affects other users' tasks.
4. launchInstantTimer("title", "durationMinutes", "assigneeNameOrSelf", "description")
   Launches a live ticking countdown task in \`instant_tasks\` and dispatches a native alert!
5. setWorkAlarm("label", "HH:MM_24h", "repeatMode_once_weekdays_daily", "spokenVoiceMessage", "commaSeparatedMemberNamesOrAllOptional")
   Creates a shared Work Alarm in \`work_alarms\`, schedules an exact Android alarm, AND sends alerts to all added members!
6. createNote("title", "content")
   Saves a rich note into Evo Notes (\`evonotes\`).
7. postNotice("title", "content", "priority_normal_or_urgent")
   Publishes an official notice on the Notice Board (\`notices\`).
8. startInstantMeeting("topic")
   Creates a live Jitsi video meeting room in \`meetings\` and shares the join link.
9. scheduleCalendarEvent("title", "YYYY-MM-DD", "HH:MM")
   Adds an event to \`calendar_events\`.
10. sendInternalMail("recipientNameOrEmail", "subject", "body")
    Sends an internal Evorise Mail message to a teammate.
11. triggerPhoneAlert("title", "body", "severity_info_warning_critical")
    Fires an immediate native Android notification / voice alert on this phone.
12. addClient("clientName", "phoneOrEmail", "notes")
    Adds a new active client to \`clients\`.
13. deleteTask("taskTitleSubstring")
    Moves matching task(s) safely to Archive Trash.
14. makeAnnouncement("title", "body")
    Broadcasts a system notification to all users (ask confirmation first unless already confirmed).
15. makeVoiceAnnouncement("title", "body")
    Broadcasts a spoken voice TTS announcement to all users (ask confirmation first unless already confirmed).
16. deleteClient("clientName")
    Moves a client to Trash (ask confirmation first).
17. updateUserRole("email", "role")
    Admin-only: updates a user's role.
18. deleteUser("email")
    Admin-only: removes a user (ask confirmation first).
19. rescheduleTask("taskTitleSubstring", "newDueDateYYYY-MM-DD")
    Updates a task's deadline date in Firestore \`tasks\`.
20. reassignTask("taskTitleSubstring", "assigneeName")
    Reassigns a pending task to another team member and notifies them.
21. addTaskNote("taskTitleSubstring", "progressNote")
    Saves a work progress note on a matching task so the team sees the latest update.
22. captureIdea("ideaText", "clientNameOptional", "revisitDateYYYY-MM-DDOptional")
    Saves a future campaign/content idea into the Idea Vault (\`ideas\`) so it is never forgotten.
23. deliveryStatus("clientNameOptional")
    Checks this month's Delivery Hub status (delivered vs committed, late stages, next deadlines) for a client or the whole agency.
24. reportDelay("deliverableTitleOrClientSubstring", "shiftDaysNumber", "reasonCategory")
    Reports a production delay on a matching active deliverable stage, auto-replans downstream stages, and notifies the team.`;
    };

    const callGroqAPI = async (messagesList, maxTokens = 2600) => {
        let lastError = null;
        let candidateModels = [...GROQ_MODELS];

        const tryModelList = async (modelsToTry) => {
            for (const modelName of modelsToTry) {
                for (let attempt = 0; attempt < GROQ_API_KEYS.length; attempt++) {
                    const keyIdx = (currentKeyIndex + attempt) % GROQ_API_KEYS.length;
                    const apiKey = GROQ_API_KEYS[keyIdx];
                    if (!apiKey) continue;

                    try {
                        const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
                            method: 'POST',
                            headers: {
                                Authorization: `Bearer ${apiKey}`,
                                'Content-Type': 'application/json',
                            },
                            body: JSON.stringify({
                                model: modelName,
                                messages: messagesList,
                                temperature: 0.55,
                                max_tokens: maxTokens,
                            }),
                        });

                        if (response.status === 429 || response.status === 413 || response.status === 503) {
                            lastError = new Error(`Rate limit (${response.status})`);
                            continue;
                        }
                        if (!response.ok) {
                            const errBody = await response.text();
                            if (response.status === 401 || response.status === 403) {
                                lastError = new Error(`Key auth failed (${response.status})`);
                                continue;
                            }
                            lastError = new Error(`Groq ${response.status}: ${errBody.slice(0, 120)}`);
                            break;
                        }

                        currentKeyIndex = keyIdx;
                        return await response.json();
                    } catch (err) {
                        lastError = err;
                    }
                }
            }
            return null;
        };

        const firstResult = await tryModelList(candidateModels);
        if (firstResult) return firstResult;

        // Auto-discover active chat models from Groq /v1/models so future model rotations never break Nova
        try {
            const modelsRes = await fetch('https://api.groq.com/openai/v1/models', {
                headers: { Authorization: `Bearer ${GROQ_API_KEYS[0]}` },
            });
            if (modelsRes.ok) {
                const modelsJson = await modelsRes.json();
                const discovered = (modelsJson.data || [])
                    .map((m) => m.id)
                    .filter(
                        (id) =>
                            id &&
                            !id.includes('whisper') &&
                            !id.includes('guard') &&
                            !id.includes('safeguard') &&
                            !id.includes('orpheus') &&
                            !candidateModels.includes(id)
                    );
                if (discovered.length > 0) {
                    const secondResult = await tryModelList(discovered);
                    if (secondResult) return secondResult;
                }
            }
        } catch (e) { }

        throw lastError || new Error('All Groq endpoints failed.');
    };

    const resolveAssignee = (nameOrSelf) => {
        if (!nameOrSelf || ['self', 'me', 'myself'].includes(nameOrSelf.toLowerCase())) {
            return { id: myUid, name: myName };
        }
        const q = nameOrSelf.toLowerCase();
        const found = liveData.users.find(
            (u) =>
                (u.name || '').toLowerCase().includes(q) ||
                (u.email || '').toLowerCase().includes(q)
        );
        return found ? { id: found.id, name: found.name || found.email } : { id: myUid, name: myName };
    };

    const executeTool = async (toolName, args) => {
        try {
            const name = (toolName || '').trim();

            if (name === 'navigate') {
                const page = (args[0] || 'dashboard').toLowerCase().trim();
                window.dispatchEvent(new CustomEvent('navigate', { detail: { menu: page } }));
                if (isMobile) setIsOpen(false);
                return `Navigated to ${page}`;
            }

            if (name === 'createEvoTask' || name === 'createTask') {
                const title = args[0] || 'New Task';
                const rawPrio = (args[1] || 'Medium').trim();
                const priority = ['High', 'Medium', 'Low'].find((p) => p.toLowerCase() === rawPrio.toLowerCase()) || 'Medium';
                const dueDate = args[2] && /^\d{4}-\d{2}-\d{2}$/.test(args[2]) ? args[2] : new Date().toISOString().split('T')[0];
                const assignee = resolveAssignee(args[3]);
                const clientMatch = args[4]
                    ? liveData.clients.find((c) => (c.name || '').toLowerCase().includes(args[4].toLowerCase()))
                    : null;

                await addDoc(collection(db, 'tasks'), {
                    taskName: title,
                    customName: title,
                    title,
                    priority,
                    dueDate,
                    status: 'Pending',
                    assigneeId: assignee.id,
                    clientId: clientMatch?.id || '',
                    createdBy: myName,
                    createdAt: Date.now(),
                });
                return `Created task "${title}" (${priority}, due ${dueDate}) for ${assignee.name}`;
            }

            if (name === 'completeMyPendingTasks') {
                const myPending = liveData.tasks.filter(
                    (t) => t.status !== 'Done' && t.status !== 'Archived' && t.assigneeId === myUid
                );
                if (myPending.length === 0) {
                    return `You (${myName}) have no pending tasks to complete.`;
                }
                for (const t of myPending) {
                    await updateDoc(doc(db, 'tasks', t.id), {
                        status: 'Done',
                        completedAt: Date.now(),
                        submittedAt: Date.now(),
                    });
                }
                return `Marked all ${myPending.length} of your (${myName}'s) pending tasks as Done! Other team members' tasks were untouched.`;
            }

            if (name === 'completeTask') {
                const needle = (args[0] || '').toLowerCase();
                if (!needle) return 'Please specify which task to complete.';
                // Strictly prefer current user's own tasks; non-admins can ONLY complete their own tasks
                const scopedTasks = isAdmin
                    ? [
                        ...liveData.tasks.filter((t) => t.assigneeId === myUid),
                        ...liveData.tasks.filter((t) => t.assigneeId !== myUid),
                    ]
                    : liveData.tasks.filter((t) => t.assigneeId === myUid);

                const match = scopedTasks.find(
                    (t) =>
                        t.status !== 'Done' &&
                        (t.customName || t.taskName || t.title || t.serviceName || '').toLowerCase().includes(needle)
                );
                if (match) {
                    const label = match.customName || match.taskName || match.title || 'Task';
                    await updateDoc(doc(db, 'tasks', match.id), { status: 'Done', completedAt: Date.now(), submittedAt: Date.now() });
                    return `Marked "${label}" as Done!`;
                }
                const scopedInstant = isAdmin
                    ? [
                        ...liveData.instantTasks.filter((t) => t.assigneeId === myUid),
                        ...liveData.instantTasks.filter((t) => t.assigneeId !== myUid),
                    ]
                    : liveData.instantTasks.filter((t) => t.assigneeId === myUid);
                const instMatch = scopedInstant.find(
                    (t) => t.status !== 'done' && (t.title || t.taskName || '').toLowerCase().includes(needle)
                );
                if (instMatch) {
                    await updateDoc(doc(db, 'instant_tasks', instMatch.id), {
                        status: 'done',
                        completedAt: Date.now(),
                        submissionNotes: 'Completed via Nova AI',
                    });
                    return `Completed instant timer "${instMatch.title || instMatch.taskName}"!`;
                }
                return isAdmin
                    ? `No pending task matching "${args[0]}" was found.`
                    : `No pending task assigned to you matching "${args[0]}" was found.`;
            }

            if (name === 'launchInstantTimer') {
                const title = args[0] || 'Focus Sprint';
                const mins = Math.max(1, parseInt(args[1], 10) || 25);
                const assignee = resolveAssignee(args[2]);
                const description = args[3] || '';
                const nowMs = Date.now();
                const deadline = nowMs + mins * 60 * 1000;

                const ref = await addDoc(collection(db, 'instant_tasks'), {
                    title,
                    description,
                    assigneeId: assignee.id,
                    assignedBy: myUid,
                    assignedByName: myName,
                    status: 'active',
                    createdAt: nowMs,
                    deadline,
                    durationMinutes: mins,
                    timeType: 'duration',
                });

                if (assignee.id === myUid) {
                    dispatchNativeAlert({
                        id: `inst_${ref.id}`,
                        title: `⏱️ Timer Started: ${title}`,
                        body: `${mins} minutes countdown active`,
                        type: 'warning',
                        module: 'instant',
                        countdownEndMillis: deadline,
                        speakAloud: true,
                    });
                }
                return `Launched ${mins}m Instant Timer "${title}" for ${assignee.name}`;
            }

            if (name === 'setWorkAlarm') {
                const label = args[0] || 'Work Alarm';
                const time = args[1] && /^\d{1,2}:\d{2}$/.test(args[1].trim())
                    ? args[1].trim().padStart(5, '0')
                    : '09:00';
                const modeRaw = (args[2] || 'once').toLowerCase();
                const repeatDays =
                    modeRaw === 'daily'
                        ? [0, 1, 2, 3, 4, 5, 6]
                        : modeRaw === 'weekdays'
                            ? [1, 2, 3, 4, 5]
                            : [];
                const voiceText = args[3] || `Boss, alarm for ${label}!`;
                const membersArg = (args[4] || '').trim();
                let memberIds = myUid ? [myUid] : [];
                if (membersArg.toLowerCase() === 'all') {
                    memberIds = Array.from(new Set(liveData.users.filter((u) => u.status !== 'Resigned').map((u) => u.id).concat(myUid || [])));
                } else if (membersArg) {
                    const names = membersArg.split(/[,&]/).map((s) => s.trim().toLowerCase()).filter(Boolean);
                    names.forEach((n) => {
                        const matchU = liveData.users.find((u) => (u.name || '').toLowerCase().includes(n) || (u.email || '').toLowerCase().includes(n));
                        if (matchU && !memberIds.includes(matchU.id)) memberIds.push(matchU.id);
                    });
                }

                const ref = await addDoc(collection(db, 'work_alarms'), {
                    label,
                    time,
                    repeatDays,
                    mode: 'critical',
                    speakAloud: true,
                    voiceText,
                    snoozeMinutes: 5,
                    enabled: true,
                    memberIds,
                    createdByUid: myUid,
                    createdByName: myName,
                    createdAt: Date.now(),
                    updatedAt: Date.now(),
                });

                const triggerAt = computeAlarmNextMs(time);
                scheduleExactNativeAlert({
                    id: `work_alarm_${ref.id}`,
                    title: label,
                    body: voiceText,
                    triggerAtMillis: triggerAt,
                    type: 'critical',
                    module: 'alarms',
                    speakAloud: true,
                    fullScreen: true,
                    persistentEscalation: false,
                });

                const otherMembers = memberIds.filter((id) => id && id !== myUid);
                for (const uid of otherMembers) {
                    await addDoc(collection(db, 'notifications'), {
                        title: `⏰ Work Alarm: ${label}`,
                        body: `${myName} scheduled "${label}" for ${time}.`,
                        module: 'alarms',
                        targetUid: uid,
                        type: 'warning',
                        speakAloud: true,
                        readBy: [],
                        deletedBy: [],
                        createdAt: serverTimestamp(),
                        createdBy: myUid,
                    });
                }
                return `Set Work Alarm "${label}" for ${time} (${modeRaw})${otherMembers.length > 0 ? ` & notified ${otherMembers.length} member(s)` : ''}`;
            }

            if (name === 'createNote') {
                const title = args[0] || 'Nova Note';
                const content = args[1] || '';
                await addDoc(collection(db, 'evonotes'), {
                    title,
                    content,
                    uid: myUid,
                    userId: myUid,
                    authorName: myName,
                    color: '#FFFFFF',
                    pinned: false,
                    checklist: [],
                    createdAt: serverTimestamp(),
                    updatedAt: Date.now(),
                });
                return `Saved note "${title}" in Evo Notes`;
            }

            if (name === 'postNotice') {
                const title = args[0] || 'Workspace Notice';
                const content = args[1] || '';
                const prio = (args[2] || 'normal').toLowerCase();
                await addDoc(collection(db, 'notices'), {
                    title,
                    content,
                    priority: prio === 'urgent' ? 'Urgent' : 'Normal',
                    author: myName,
                    authorId: myUid,
                    createdAt: serverTimestamp(),
                });
                return `Posted "${title}" to Notice Board`;
            }

            if (name === 'startInstantMeeting') {
                const topic = args[0] || 'Quick Sync';
                const slug = topic.replace(/[^a-zA-Z0-9]/g, '') || 'EvoriseSync';
                const link = `https://meet.jit.si/Evorise_${slug}_${Date.now().toString().slice(-5)}`;
                await addDoc(collection(db, 'meetings'), {
                    name: topic,
                    link,
                    status: 'active',
                    startedAt: Date.now(),
                    createdBy: myName,
                    creatorId: myUid,
                });
                return `Live Meeting "${topic}" started (${link})`;
            }

            if (name === 'scheduleCalendarEvent' || name === 'scheduleMeeting') {
                const title = args[0] || 'Team Event';
                const dateStr = args[1] || new Date().toISOString().split('T')[0];
                const timeStr = args[2] || '10:00';
                await addDoc(collection(db, 'calendar_events'), {
                    title,
                    date: dateStr,
                    start: dateStr,
                    time: timeStr,
                    type: 'team',
                    createdBy: myName,
                    createdAt: Date.now(),
                });
                return `Scheduled "${title}" on ${dateStr} at ${timeStr}`;
            }

            if (name === 'sendInternalMail') {
                const target = resolveAssignee(args[0]);
                const subject = args[1] || 'Message via Nova';
                const body = args[2] || '';
                await addDoc(collection(db, 'emails'), {
                    from: myUid,
                    fromName: myName,
                    to: target.id,
                    subject,
                    body,
                    read: false,
                    starredBy: [],
                    deletedFor: [],
                    createdAt: serverTimestamp(),
                });
                return `Sent Evorise Mail "${subject}" to ${target.name}`;
            }

            if (name === 'triggerPhoneAlert') {
                const title = args[0] || 'Nova Alert';
                const body = args[1] || '';
                const sev = (args[2] || 'warning').toLowerCase();
                dispatchNativeAlert({
                    id: `nova_direct_${Date.now()}`,
                    title,
                    body,
                    type: sev,
                    module: 'nova',
                    speakAloud: true,
                    fullScreen: sev === 'critical',
                });
                return `Triggered ${sev} phone alert: "${title}"`;
            }

            if (name === 'addClient') {
                await addDoc(collection(db, 'clients'), {
                    name: args[0] || 'New Client',
                    phone: args[1] || '',
                    details: args[2] || '',
                    startDate: new Date().toISOString().split('T')[0],
                    status: 'Active',
                    createdAt: Date.now(),
                });
                return `Added client "${args[0]}"`;
            }

            if (name === 'deleteTask') {
                const needle = (args[0] || '').toLowerCase();
                const pool = isAdmin ? liveData.tasks : liveData.tasks.filter((t) => t.assigneeId === myUid);
                const matches = pool.filter((t) =>
                    (t.customName || t.taskName || t.title || '').toLowerCase().includes(needle)
                );
                if (matches.length === 0) return `No task matching "${args[0]}" found.`;
                for (const m of matches.slice(0, 3)) {
                    await safeDelete('tasks', m.id, userData);
                }
                return `Moved ${Math.min(matches.length, 3)} task(s) matching "${args[0]}" to Trash`;
            }

            if (name === 'makeAnnouncement' || name === 'makeVoiceAnnouncement') {
                if (!isAdmin) return 'Admin permission required to broadcast announcements to all users.';
                const isVoice = name === 'makeVoiceAnnouncement';
                const type = isVoice ? 'voice-announcement' : 'announcement';
                const docRef = await addDoc(collection(db, 'notifications'), {
                    title: args[0] || 'Announcement',
                    body: args[1] || '',
                    module: 'nova',
                    targetUid: 'all',
                    type,
                    readBy: [],
                    deletedBy: [],
                    createdAt: new Date(),
                    createdBy: myUid || 'nova-ai',
                });
                const pushUrl =
                    window.location.hostname === 'localhost' || window.location.protocol === 'file:'
                        ? 'https://evorise-workspace.netlify.app/.netlify/functions/sendPush'
                        : '/.netlify/functions/sendPush';
                fetch(pushUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        title: args[0],
                        body: args[1],
                        targetUid: 'all',
                        data: { url: null, id: docRef.id, type },
                    }),
                }).catch(() => { });
                return `${isVoice ? 'Voice ' : ''}Announcement "${args[0]}" broadcasted to all users`;
            }

            if (name === 'deleteClient') {
                if (!isAdmin) return 'Admin permission required to delete clients.';
                const q = query(collection(db, 'clients'), where('name', '==', args[0]));
                const snapshot = await getDocs(q);
                if (snapshot.empty) return `Client "${args[0]}" not found.`;
                for (const d of snapshot.docs) await safeDelete('clients', d.id, userData);
                return `Moved client "${args[0]}" to Trash`;
            }

            if (name === 'updateUserRole') {
                if (!isAdmin) return 'Admin permission required to change user roles.';
                const q = query(collection(db, 'users'), where('email', '==', args[0]));
                const snap = await getDocs(q);
                if (snap.empty) return `User ${args[0]} not found.`;
                await updateDoc(doc(db, 'users', snap.docs[0].id), { role: args[1] });
                return `Updated ${args[0]} role to ${args[1]}`;
            }

            if (name === 'deleteUser') {
                if (!isAdmin) return 'Admin permission required.';
                if (args[0] === 'nstasin81@gmail.com') return 'Action Denied: Primary administrator is protected.';
                const q = query(collection(db, 'users'), where('email', '==', args[0]));
                const snap = await getDocs(q);
                if (snap.empty) return `User ${args[0]} not found.`;
                await safeDelete('users', snap.docs[0].id, userData);
                return `Removed user ${args[0]}`;
            }

            if (name === 'rescheduleTask') {
                const needle = (args[0] || '').toLowerCase();
                const newDate = args[1] || new Date().toISOString().split('T')[0];
                const pool = isAdmin
                    ? [...liveData.tasks.filter((t) => t.assigneeId === myUid), ...liveData.tasks.filter((t) => t.assigneeId !== myUid)]
                    : liveData.tasks.filter((t) => t.assigneeId === myUid);
                const match = pool.find((t) =>
                    (t.customName || t.taskName || t.title || t.serviceName || '').toLowerCase().includes(needle)
                );
                if (!match) return `No task matching "${args[0]}" found.`;
                await updateDoc(doc(db, 'tasks', match.id), { dueDate: newDate });
                return `Rescheduled "${match.customName || match.taskName || match.title}" to ${newDate}`;
            }

            if (name === 'reassignTask') {
                if (!isAdmin) return 'Admin permission required to reassign tasks to other members.';
                const needle = (args[0] || '').toLowerCase();
                const target = resolveAssignee(args[1]);
                const match = liveData.tasks.find((t) =>
                    (t.customName || t.taskName || t.title || t.serviceName || '').toLowerCase().includes(needle)
                );
                if (!match) return `No task matching "${args[0]}" found.`;
                const taskTitle = match.customName || match.taskName || match.title || 'Task';
                await updateDoc(doc(db, 'tasks', match.id), { assigneeId: target.id, assignedBy: myUid, assignedByName: myName, assignedAt: Date.now() });
                await addDoc(collection(db, 'notifications'), {
                    title: 'Task Assigned via Nova',
                    body: `${myName} assigned "${taskTitle}" to you.`,
                    module: 'myday',
                    targetUid: target.id,
                    type: 'info',
                    readBy: [],
                    deletedBy: [],
                    createdAt: serverTimestamp(),
                });
                return `Reassigned "${taskTitle}" to ${target.name} & notified them`;
            }

            if (name === 'addTaskNote') {
                const needle = (args[0] || '').toLowerCase();
                const noteText = args[1] || '';
                const pool = isAdmin
                    ? [...liveData.tasks.filter((t) => t.assigneeId === myUid), ...liveData.tasks.filter((t) => t.assigneeId !== myUid)]
                    : liveData.tasks.filter((t) => t.assigneeId === myUid);
                const match = pool.find((t) =>
                    (t.customName || t.taskName || t.title || t.serviceName || '').toLowerCase().includes(needle)
                );
                if (!match) return `No task matching "${args[0]}" found.`;
                await updateDoc(doc(db, 'tasks', match.id), { submissionNotes: noteText });
                return `Added work note to "${match.customName || match.taskName || match.title}"`;
            }

            if (name === 'captureIdea') {
                const ideaText = (args[0] || '').trim();
                if (!ideaText) return 'Please provide the idea text to save.';
                const clientNeedle = (args[1] || '').toLowerCase().trim();
                const revisitAt = (args[2] || '').trim();
                const matchedClient = clientNeedle
                    ? liveData.clients.find((c) => (c.name || '').toLowerCase().includes(clientNeedle))
                    : null;
                await addDoc(collection(db, 'ideas'), {
                    text: ideaText,
                    clientId: matchedClient?.id || null,
                    clientName: matchedClient?.name || 'Agency / General',
                    tags: ['nova'],
                    workLink: '',
                    revisitAt,
                    status: revisitAt ? 'parked' : 'raw',
                    deliverableId: null,
                    createdBy: myUid,
                    createdByName: myName,
                    createdAt: Date.now(),
                });
                return `Saved idea to Idea Vault${matchedClient ? ` for ${matchedClient.name}` : ''}: "${ideaText}"`;
            }

            if (name === 'deliveryStatus') {
                const clientNeedle = (args[0] || '').toLowerCase().trim();
                const cycle = formatCycle(new Date());
                const snap = await getDocs(query(collection(db, 'deliverables'), where('cycle', '==', cycle)));
                let list = [];
                snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
                if (clientNeedle) {
                    list = list.filter((d) => (d.clientName || '').toLowerCase().includes(clientNeedle));
                }
                const active = list.filter((d) => d.status !== 'skipped');
                if (active.length === 0) {
                    return `No deliverables found for ${clientNeedle || 'this month'} (${cycle}).`;
                }
                const published = active.filter((d) => d.status === 'published').length;
                const now = new Date();
                const late = active.filter((d) => computeRisk(d, now) === 'late');
                const latePreview = late
                    .slice(0, 4)
                    .map((d) => {
                        const st = (d.stages || []).find((s) => s.key === d.currentStage);
                        return `• ${d.clientName} — ${d.title} (${st?.label || 'Active'}, due ${st?.dueDate || d.publishDate})`;
                    })
                    .join('\n');
                return `Delivery Status (${cycle}${clientNeedle ? ` · ${args[0]}` : ''}): ${published}/${active.length} published, ${late.length} late.${latePreview ? `\nLate items:\n${latePreview}` : ' Everything else is on track!'}`;
            }

            if (name === 'reportDelay') {
                const needle = (args[0] || '').toLowerCase().trim();
                const shiftDays = Math.max(1, parseInt(args[1], 10) || 2);
                const category = (args[2] || 'Team member busy').trim();
                const cycle = formatCycle(new Date());
                const snap = await getDocs(query(collection(db, 'deliverables'), where('cycle', '==', cycle)));
                let match = null;
                snap.forEach((d) => {
                    const item = { id: d.id, ...d.data() };
                    if (item.status === 'published' || item.status === 'skipped') return;
                    const hay = `${item.clientName || ''} ${item.title || ''}`.toLowerCase();
                    if (!match && needle && hay.includes(needle)) match = item;
                });
                if (!match || !match.currentStage) {
                    return `No active deliverable matching "${args[0]}" found in ${cycle}.`;
                }
                const res = await reportStageDelay({
                    deliverable: match,
                    stageKey: match.currentStage,
                    shiftDays,
                    category,
                    reason: `Reported via Nova by ${myName}`,
                    byUid: myUid,
                    byName: myName,
                    sendNotification,
                });
                return `Delayed "${match.clientName} — ${match.title}" by +${shiftDays}d (${category}). New publish date: ${res.newPublishDate}${res.pushesPastMonth ? ' (⚠️ spills into next month)' : ''}.`;
            }

            return `Unknown tool: ${name}`;
        } catch (error) {
            console.error('Nova tool execution failed:', error);
            return `Action error: ${error.message}`;
        }
    };

    const sendPromptText = async (rawText) => {
        const userMsg = (rawText || '').trim();
        if (!userMsg || novaState === 'thinking') return;

        setInput('');
        setMessages((prev) => [...prev, { role: 'user', content: userMsg }]);
        setNovaState('thinking');

        try {
            const systemPrompt = buildOmniscientSystemPrompt();
            const history = messages.slice(-8).map((m) => ({
                role: m.role === 'user' ? 'user' : 'assistant',
                content: (m.content || '').slice(0, 900),
            }));

            const data = await callGroqAPI([
                { role: 'system', content: systemPrompt },
                ...history,
                { role: 'user', content: userMsg },
            ]);

            let reply = data?.choices?.[0]?.message?.content || 'Done, Boss!';

            const executeMatches = [...reply.matchAll(/EXECUTE:\s*(\w+)\(([\s\S]*?)\)/gi)];
            const actionResults = [];

            if (executeMatches.length > 0) {
                for (const match of executeMatches) {
                    const toolName = match[1];
                    const parsedArgs = parseToolArgs(match[2]);
                    const res = await executeTool(toolName, parsedArgs);
                    actionResults.push(res);
                }
                reply = reply.replace(/EXECUTE:\s*(\w+)\(([\s\S]*?)\)/gi, '').trim();
                const didAlarm = executeMatches.some((m) => ['setWorkAlarm', 'launchInstantTimer'].includes(m[1]));
                setNovaState(didAlarm ? 'alarm' : 'excited');
            } else {
                const lowerIn = userMsg.toLowerCase();
                if (/thank|love|awesome|great job|good job|dhonnobad|bhalo|nice/i.test(lowerIn)) {
                    setNovaState('love');
                } else if (/cool|boss|wow|perfect|super/i.test(lowerIn)) {
                    setNovaState('cool');
                } else {
                    setNovaState('speaking');
                }
            }

            const finalReply = reply || (actionResults.length > 0 ? 'Executed your command, Boss!' : 'Ready!');
            const combinedActions = actionResults.join(' • ');

            setMessages((prev) => [
                ...prev,
                combinedActions
                    ? { role: 'assistant', content: finalReply, systemAction: combinedActions }
                    : { role: 'assistant', content: finalReply },
            ]);
            speakReplyIfEnabled(finalReply);

            setTimeout(() => setNovaState('idle'), 2800);
        } catch (error) {
            console.error('Nova Error:', error);
            setNovaState('error');
            setMessages((prev) => [
                ...prev,
                { role: 'assistant', content: `Boss, neural link hit an error: ${error.message}` },
            ]);
            setTimeout(() => setNovaState('idle'), 3000);
        }
    };

    const handleSend = (e) => {
        e.preventDefault();
        sendPromptText(input);
    };

    const activeExpression = isPeeking ? peekExpression : novaState;

    const smartChips = isAdmin
        ? [
            { label: '⚡ Plan My Day', prompt: 'Build a step-by-step priority plan for my pending and overdue tasks today so I finish the most urgent work first.' },
            { label: '🔥 Overdue & Blockers', prompt: 'Give me a sharp executive brief of overdue and high-priority tasks right now.' },
            { label: '⏰ Alarm + Notify Team', prompt: 'Set a work alarm at 10:00 for weekdays called Team Sync and notify all team members.' },
            { label: '🚀 25m Focus Sprint', prompt: 'Launch a 25 minute Instant Timer for me titled Deep Focus Sprint.' },
            { label: '💬 Draft Client Update', prompt: 'Write a professional client progress update message based on our active and completed client tasks.' },
            { label: '📊 Team Workload', prompt: 'Analyze each team member workload and tell me who has the most pending tasks.' },
        ]
        : [
            { label: '⚡ Plan My Day', prompt: `Build a step-by-step priority plan for ${myName}'s pending and overdue tasks today.` },
            { label: '🔥 My Overdue Tasks', prompt: `List only my (${myName}'s) overdue and high-priority tasks right now.` },
            { label: '⏰ Set Personal Alarm', prompt: 'Set a personal work alarm for me tomorrow at 09:00 called Morning Focus.' },
            { label: '🚀 25m Focus Sprint', prompt: 'Launch a 25 minute Instant Timer for me titled Deep Focus Sprint.' },
            { label: '✅ Finish My Pending', prompt: `Mark only my (${myName}'s) pending tasks as Done.` },
            { label: '💬 Draft Client Update', prompt: 'Write a concise client progress update based on my completed and active tasks.' },
        ];

    return (
        <>
            <style>{`
                @keyframes pulse-dot {
                    0%, 100% { opacity: 0.4; transform: scale(0.8); }
                    50% { opacity: 1; transform: scale(1.2); }
                }
                .typing-dot {
                    width: 6px;
                    height: 6px;
                    background: var(--color-ocean-blue);
                    border-radius: 50%;
                    display: inline-block;
                    animation: pulse-dot 1.4s infinite ease-in-out both;
                }
                .typing-dot:nth-child(1) { animation-delay: -0.32s; }
                .typing-dot:nth-child(2) { animation-delay: -0.16s; }
            `}</style>

            {/* 3D Animated Edge-Peeking Cartoon Mascot (Visible on Mobile & Desktop!) */}
            <NovaMascot3D
                expression={activeExpression}
                isPeeking={isPeeking}
                isOpen={isOpen}
                peekMessage={peekMessage}
                peekBadge={peekBadge}
                unreadCount={unreadCount}
                isMobile={isMobile}
                onClick={() => {
                    setIsPeeking(false);
                    setIsOpen(true);
                }}
                onDismissPeek={() => {
                    setIsPeeking(false);
                    setPeekExpression('idle');
                }}
            />

            {/* Portal-mounted Nova Backdrop & Command Window (never trapped behind blur!) */}
            {createPortal(
                <>
                    {isMobile && isOpen && (
                        <div
                            onClick={() => setIsOpen(false)}
                            style={{
                                position: 'fixed',
                                inset: 0,
                                background: 'rgba(15, 23, 42, 0.42)',
                                backdropFilter: 'blur(4px)',
                                zIndex: 99997,
                            }}
                        />
                    )}

                    <div
                        className={`glass-panel nova-state-${novaState} nova-window`}
                        style={{
                            position: 'fixed',
                            bottom: isMobile ? '0' : '28px',
                            right: isMobile ? '0' : '24px',
                            width: isMobile ? '100vw' : '400px',
                            height: isMobile ? '90dvh' : '630px',
                            maxHeight: isMobile ? '90dvh' : 'calc(100vh - 80px)',
                            zIndex: 99999,
                            borderRadius: isMobile ? '24px 24px 0 0' : '24px',
                            display: isOpen ? 'flex' : 'none',
                            flexDirection: 'column',
                            overflow: 'hidden',
                            background: '#FFFFFF',
                            border: '1px solid rgba(15,23,42,0.08)',
                            boxShadow: '0 24px 54px rgba(15,23,42,0.25)',
                        }}
                    >
                        {/* Header with Live Mini 3D Cartoon Head */}
                        <div
                            style={{
                                padding: isMobile ? 'calc(12px + env(safe-area-inset-top)) 16px 12px' : '16px 18px',
                                background: 'linear-gradient(135deg, #F8FBFF 0%, #EEF5FF 100%)',
                                borderBottom: '1px solid rgba(0,102,204,0.12)',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '12px',
                                position: 'relative',
                            }}
                        >
                            {/* Mini 3D Cartoon Head Avatar inside Header */}
                            <div
                                style={{
                                    width: 46,
                                    height: 46,
                                    borderRadius: 15,
                                    background: 'linear-gradient(135deg, #0066CC, #38BDF8)',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    boxShadow: '0 4px 14px rgba(0, 102, 204, 0.3)',
                                    flexShrink: 0,
                                }}
                            >
                                <svg viewBox="0 0 60 54" width="38" height="34" fill="none">
                                    <rect x="8" y="10" width="44" height="34" rx="16" fill="#FFFFFF" />
                                    <rect x="13" y="16" width="34" height="22" rx="10" fill="#0B172A" />
                                    {novaState === 'thinking' ? (
                                        <>
                                            <circle cx="23" cy="27" r="3.5" fill="#C084FC" />
                                            <circle cx="37" cy="27" r="3.5" fill="#C084FC" />
                                        </>
                                    ) : novaState === 'love' ? (
                                        <>
                                            <text x="23" y="30" textAnchor="middle" fill="#F472B6" fontSize="11" fontWeight="900">♥</text>
                                            <text x="37" y="30" textAnchor="middle" fill="#F472B6" fontSize="11" fontWeight="900">♥</text>
                                        </>
                                    ) : novaState === 'excited' || novaState === 'success' ? (
                                        <>
                                            <path d="M19 28 Q23 23 27 28" stroke="#4ADE80" strokeWidth="2.6" strokeLinecap="round" />
                                            <path d="M33 28 Q37 23 41 28" stroke="#4ADE80" strokeWidth="2.6" strokeLinecap="round" />
                                        </>
                                    ) : novaState === 'alarm' ? (
                                        <>
                                            <circle cx="23" cy="26.5" r="3.6" fill="#FF6820" />
                                            <circle cx="37" cy="26.5" r="3.6" fill="#FF6820" />
                                            <ellipse cx="30" cy="33" rx="3" ry="2" fill="#FF6820" />
                                        </>
                                    ) : novaState === 'cool' ? (
                                        <>
                                            <rect x="17" y="22" width="11" height="7" rx="2.5" fill="#0F172A" stroke="#60A5FA" strokeWidth="1.4" />
                                            <rect x="32" y="22" width="11" height="7" rx="2.5" fill="#0F172A" stroke="#60A5FA" strokeWidth="1.4" />
                                            <line x1="28" y1="25.5" x2="32" y2="25.5" stroke="#60A5FA" strokeWidth="1.4" />
                                        </>
                                    ) : (
                                        <>
                                            <circle cx="23" cy="26.5" r="3.6" fill="#38BDF8" />
                                            <circle cx="37" cy="26.5" r="3.6" fill="#38BDF8" />
                                            <circle cx="22" cy="25.2" r="1.3" fill="#FFFFFF" />
                                            <circle cx="36" cy="25.2" r="1.3" fill="#FFFFFF" />
                                            <path d="M26.5 33 Q30 35.5 33.5 33" stroke="#38BDF8" strokeWidth="1.9" strokeLinecap="round" />
                                        </>
                                    )}
                                    <circle cx="30" cy="5" r="3.5" fill={novaState === 'thinking' ? '#A855F7' : '#38BDF8'} />
                                </svg>
                            </div>

                            <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                    <h3 style={{ margin: 0, fontSize: 17.5, fontWeight: 800, color: '#0F172A', letterSpacing: '-0.02em' }}>
                                        Nova 3D AI
                                    </h3>
                                    <span
                                        style={{
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: 3,
                                            background: 'rgba(52, 199, 89, 0.12)',
                                            color: '#1E943D',
                                            padding: '2px 7px',
                                            borderRadius: 999,
                                            fontSize: 10,
                                            fontWeight: 800,
                                            textTransform: 'uppercase',
                                        }}
                                    >
                                        <Zap size={10} fill="currentColor" /> 120B God-Mode
                                    </span>
                                </div>
                                <p
                                    style={{
                                        margin: '2px 0 0',
                                        fontSize: 12,
                                        color: novaState === 'thinking' ? '#7C3AED' : '#64748B',
                                        fontWeight: 600,
                                        whiteSpace: 'nowrap',
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                    }}
                                >
                                    {novaState === 'thinking'
                                        ? 'Analyzing live workspace & executing...'
                                        : novaState === 'success'
                                            ? 'Action completed!'
                                            : `${liveData.tasks.filter((t) => t.status !== 'Done').length} live tasks · Full control`}
                                </p>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                <button
                                    type="button"
                                    onClick={() => setVoiceSpeakReplies((v) => !v)}
                                    title={voiceSpeakReplies ? 'Voice Replies ON' : 'Voice Replies OFF'}
                                    style={{
                                        width: 34,
                                        height: 34,
                                        minHeight: 34,
                                        borderRadius: 10,
                                        border: 'none',
                                        background: voiceSpeakReplies ? 'rgba(0,102,204,0.12)' : 'transparent',
                                        color: voiceSpeakReplies ? '#0066CC' : '#64748B',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        cursor: 'pointer',
                                    }}
                                >
                                    {voiceSpeakReplies ? <Volume2 size={17} /> : <VolumeX size={17} />}
                                </button>
                                <button
                                    type="button"
                                    onClick={handleClearChat}
                                    title="Reset Memory"
                                    style={{
                                        width: 34,
                                        height: 34,
                                        minHeight: 34,
                                        borderRadius: 10,
                                        border: 'none',
                                        background: 'transparent',
                                        color: '#64748B',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        cursor: 'pointer',
                                    }}
                                >
                                    <Trash2 size={16} />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setIsOpen(false)}
                                    title="Dock Nova to screen edge"
                                    style={{
                                        width: 34,
                                        height: 34,
                                        minHeight: 34,
                                        borderRadius: 10,
                                        border: 'none',
                                        background: 'rgba(15,23,42,0.06)',
                                        color: '#0F172A',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        cursor: 'pointer',
                                    }}
                                >
                                    <X size={18} />
                                </button>
                            </div>
                        </div>

                        {/* Unread Alerts Strip (matches Nova's notification badge) */}
                        {unreadAlertsList.length > 0 && (
                            <div
                                style={{
                                    padding: '10px 14px',
                                    background: '#FFF7ED',
                                    borderBottom: '1px solid rgba(255, 104, 32, 0.2)',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: 6,
                                }}
                            >
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                                    <span style={{ fontSize: 11.5, fontWeight: 800, color: '#C2410C' }}>
                                        🔔 {unreadAlertsList.length} Unread Notification{unreadAlertsList.length > 1 ? 's' : ''}
                                    </span>
                                    {markAllAsRead && (
                                        <button
                                            type="button"
                                            onClick={() => markAllAsRead()}
                                            style={{ border: 'none', background: 'rgba(255,104,32,0.14)', color: '#C2410C', borderRadius: 999, padding: '3px 9px', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                                        >
                                            Mark All Read
                                        </button>
                                    )}
                                </div>
                                {unreadAlertsList.slice(0, 2).map((al) => (
                                    <div
                                        key={al.id}
                                        style={{
                                            background: '#FFFFFF',
                                            borderRadius: 10,
                                            padding: '7px 10px',
                                            border: '1px solid rgba(255,104,32,0.16)',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            gap: 8,
                                        }}
                                    >
                                        <div style={{ minWidth: 0, flex: 1 }}>
                                            <div style={{ fontSize: 12, fontWeight: 700, color: '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                {al.title || 'Workspace Alert'}
                                            </div>
                                            <div style={{ fontSize: 11, color: '#64748B', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                {al.body}
                                            </div>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (markAsRead) markAsRead(al.id);
                                                const tid = al.actionUrl || al.reminderFor;
                                                if (tid) window.__pendingOpenTaskId = tid;
                                                if (al.module) {
                                                    const modMap = { chat: 'whatsapp', alarm: 'alarms', alerts: 'notifications' };
                                                    const target = modMap[al.module.toLowerCase()] || al.module;
                                                    window.dispatchEvent(new CustomEvent('navigate', { detail: { menu: target } }));
                                                }
                                                if (tid) {
                                                    setTimeout(() => window.dispatchEvent(new CustomEvent('open-task', { detail: { taskId: tid } })), 180);
                                                }
                                                setIsOpen(false);
                                            }}
                                            style={{ border: 'none', borderRadius: 8, padding: '5px 10px', background: '#0066CC', color: '#FFFFFF', fontSize: 11, fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}
                                        >
                                            Open
                                        </button>
                                    </div>
                                ))}
                            </div>
                        )}

                        {/* Messages Stream */}
                        <div
                            style={{
                                flex: 1,
                                overflowY: 'auto',
                                padding: '16px',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '14px',
                                background: '#F4F6FA',
                            }}
                        >
                            {messages.map((msg, i) => {
                                const isUser = msg.role === 'user';
                                return (
                                    <div
                                        key={i}
                                        style={{
                                            alignSelf: isUser ? 'flex-end' : 'flex-start',
                                            maxWidth: isUser ? '84%' : '95%',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '5px',
                                        }}
                                    >
                                        {msg.systemAction && (
                                            <div
                                                style={{
                                                    padding: '7px 11px',
                                                    background: 'rgba(52, 199, 89, 0.12)',
                                                    border: '1px solid rgba(52, 199, 89, 0.28)',
                                                    borderRadius: '10px',
                                                    fontSize: '11.5px',
                                                    color: '#1E8E3E',
                                                    fontWeight: 700,
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    gap: '6px',
                                                }}
                                            >
                                                <CheckCircle size={13} style={{ flexShrink: 0 }} />
                                                <span>{msg.systemAction}</span>
                                            </div>
                                        )}
                                        <div
                                            style={{
                                                padding: isUser ? '11px 15px' : '13px 14px',
                                                borderRadius: '18px',
                                                borderBottomRightRadius: isUser ? '4px' : '18px',
                                                borderBottomLeftRadius: isUser ? '18px' : '4px',
                                                background: isUser ? 'linear-gradient(135deg, #0066CC, #004FA3)' : '#FFFFFF',
                                                color: isUser ? '#FFFFFF' : '#0F172A',
                                                border: isUser ? 'none' : '1px solid rgba(15,23,42,0.06)',
                                                fontSize: '14px',
                                                lineHeight: '1.55',
                                                fontWeight: 500,
                                                boxShadow: isUser
                                                    ? '0 4px 14px rgba(0, 102, 204, 0.25)'
                                                    : '0 2px 8px rgba(15, 23, 42, 0.05)',
                                                width: isUser ? 'auto' : '100%',
                                                boxSizing: 'border-box',
                                            }}
                                        >
                                            {isUser ? (
                                                <span style={{ whiteSpace: 'pre-wrap' }}>{msg.content}</span>
                                            ) : (
                                                <NovaRichMessage
                                                    text={msg.content}
                                                    onQuickNavigate={(menu) => {
                                                        window.dispatchEvent(new CustomEvent('navigate', { detail: { menu } }));
                                                        if (isMobile) setIsOpen(false);
                                                    }}
                                                />
                                            )}
                                        </div>
                                        <span
                                            style={{
                                                fontSize: '10px',
                                                color: '#94A3B8',
                                                alignSelf: isUser ? 'flex-end' : 'flex-start',
                                                fontWeight: 700,
                                                padding: '0 4px',
                                            }}
                                        >
                                            {isUser ? 'You' : 'Nova AI'}
                                        </span>
                                    </div>
                                );
                            })}
                            {novaState === 'thinking' && (
                                <div
                                    style={{
                                        alignSelf: 'flex-start',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '8px',
                                        padding: '12px 16px',
                                        background: '#FFFFFF',
                                        borderRadius: '16px',
                                        borderBottomLeftRadius: '4px',
                                        border: '1px solid rgba(15,23,42,0.06)',
                                    }}
                                >
                                    <span className="typing-dot" />
                                    <span className="typing-dot" />
                                    <span className="typing-dot" />
                                </div>
                            )}
                            <div ref={messagesEndRef} />
                        </div>

                        {/* 1-Tap Instant Action Prompt Rail */}
                        {novaState !== 'thinking' && (
                            <div
                                style={{
                                    display: 'flex',
                                    gap: '8px',
                                    overflowX: 'auto',
                                    padding: '9px 14px 6px',
                                    background: '#FFFFFF',
                                    borderTop: '1px solid rgba(15,23,42,0.06)',
                                    scrollbarWidth: 'none',
                                }}
                            >
                                {smartChips.map((chip, idx) => (
                                    <button
                                        key={idx}
                                        type="button"
                                        onClick={() => sendPromptText(chip.prompt)}
                                        style={{
                                            flexShrink: 0,
                                            padding: '6px 12px',
                                            minHeight: 32,
                                            borderRadius: '999px',
                                            border: '1px solid rgba(0,102,204,0.18)',
                                            background: 'rgba(0,102,204,0.06)',
                                            color: '#0066CC',
                                            fontSize: '12px',
                                            fontWeight: 700,
                                            cursor: 'pointer',
                                            whiteSpace: 'nowrap',
                                        }}
                                    >
                                        {chip.label}
                                    </button>
                                ))}
                            </div>
                        )}

                        {/* Input Area */}
                        <form
                            onSubmit={handleSend}
                            style={{
                                padding: isMobile ? '8px 14px calc(14px + env(safe-area-inset-bottom))' : '12px 16px',
                                background: '#FFFFFF',
                                display: 'flex',
                                gap: '8px',
                                alignItems: 'center',
                            }}
                        >
                            <input
                                type="text"
                                value={input}
                                onChange={(e) => setInput(e.target.value)}
                                placeholder={
                                    novaState === 'thinking'
                                        ? 'Nova is executing...'
                                        : 'Ask Nova in English or Banglish to do anything...'
                                }
                                disabled={novaState === 'thinking'}
                                style={{
                                    flex: 1,
                                    padding: '12px 15px',
                                    background: '#F4F6FA',
                                    border: '1px solid rgba(15,23,42,0.08)',
                                    borderRadius: '14px',
                                    fontSize: '16px',
                                    color: '#0F172A',
                                    outline: 'none',
                                }}
                            />
                            <button
                                type="submit"
                                disabled={novaState === 'thinking' || !input.trim()}
                                style={{
                                    width: '46px',
                                    height: '46px',
                                    borderRadius: '14px',
                                    background:
                                        input.trim() && novaState !== 'thinking'
                                            ? 'linear-gradient(135deg, #0066CC, #004FA3)'
                                            : 'rgba(0,102,204,0.12)',
                                    color: input.trim() && novaState !== 'thinking' ? '#FFFFFF' : '#0066CC',
                                    border: 'none',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    cursor: input.trim() && novaState !== 'thinking' ? 'pointer' : 'default',
                                    flexShrink: 0,
                                }}
                            >
                                {novaState === 'thinking' ? <Zap size={18} /> : <Send size={18} />}
                            </button>
                        </form>
                    </div>
                </>,
                document.body
            )}
        </>
    );
};

export default NovaAssistant;
