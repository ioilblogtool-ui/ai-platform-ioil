'use client';

import { useState, useEffect, useRef } from 'react';
import { getSignedInUser } from '@/lib/session';
import { createClient } from '@/lib/supabase';
import {
  sendMessage, getConversations, getMessages, deleteConversation,
  getProjects, createProject, getTokenStats,
  getTasks, createTask, updateTask, deleteTask, searchConversationBodies,
} from '@/lib/api';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Brand from '@/components/Brand';
import Icon from '@/components/Icon';
import { SwitchService } from '@/components/ServiceNav';
import { LoadError } from '@/components/Card';
import { useDrawer } from '@/hooks/useDrawer';
import { clickable } from '@/lib/clickable';
import { bodySearchQuery, conversationToMarkdown, markdownFileName, withBodyMatches } from '@/lib/chat-export';
import { CHAT_MODELS, DEFAULT_CHAT_MODEL, loadChatModel, saveChatModel, toChatModel, type ChatModelKey } from '@/lib/chat-models';

type Message = { id?: string; role: 'user' | 'assistant'; content: string; tokens_used?: number };
type Conversation = { id: string; title: string; agent_type: string; created_at: string };
type Project = { id: string; name: string; description: string; stage: string };
type Task = { id: string; title: string; description?: string; status: 'todo' | 'in_progress' | 'done'; priority: number };
type Tab = 'chat' | 'board';

const PRIORITY = [
  { value: 2, label: '높음', color: 'var(--text)' },
  { value: 1, label: '보통', color: 'var(--text-secondary)' },
  { value: 0, label: '낮음', color: 'var(--text-muted)' },
];
const STATUS_NEXT: Record<string, Task['status']> = { todo: 'in_progress', in_progress: 'done', done: 'todo' };
const COLUMNS: { key: Task['status']; label: string }[] = [
  { key: 'todo', label: '할 일' },
  { key: 'in_progress', label: '진행 중' },
  { key: 'done', label: '완료' },
];

export default function Dashboard() {
  const router = useRouter();
  const supabase = createClient();

  const [user, setUser] = useState<any>(null);
  const [tab, setTab] = useState<Tab>('chat');
  const { open: menuOpen, show: showMenu, close: closeMenu, dismiss: dismissMenu, drawer, menuButton } = useDrawer('chat');
  const [projects, setProjects] = useState<Project[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [search, setSearch] = useState('');
  // 본문 검색 결과. 지금 검색어(query)와 같을 때만 쓴다
  const [bodySearch, setBodySearch] = useState<{ query: string; matches: Record<string, string>; failed: boolean } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [input, setInput] = useState('');
  // 화면에 연 대화를 바꿀 때마다 view가 1씩 커진다. 답이나 목록이 늦게 와도 지금 화면의 것인지 구분한다
  const [view, setView] = useState(0);
  const viewRef = useRef(0);
  const convRef = useRef<string | null>(null);
  const projectRef = useRef<string | undefined>(undefined);
  const [pending, setPending] = useState<{ view: number; convId: string | null }[]>([]);
  const loading = pending.some(p => p.view === view || (p.convId !== null && p.convId === activeConvId));
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState(false);
  const [model, setModel] = useState<ChatModelKey>(DEFAULT_CHAT_MODEL);
  const [showNewProject, setShowNewProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  // 불러오지 못한 목록의 오류 문구. 비어 있는 것과 구분한다
  const [loadErrors, setLoadErrors] = useState<{ projects?: string; conversations?: string; tasks?: string }>({});
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // 보드
  const [tasks, setTasks] = useState<Task[]>([]);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [addingCol, setAddingCol] = useState<Task['status'] | null>(null);

  // 토큰
  const [totalTokens, setTotalTokens] = useState(0);
  const [convTokens, setConvTokens] = useState<Record<string, number>>({});

  useEffect(() => { checkUser(); setModel(loadChatModel()); }, []);
  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  async function checkUser() {
    const user = await getSignedInUser();
    if (!user) { router.push('/auth'); return; }
    setUser(user);
    loadProjects();
    loadConversations();
    loadStats();
  }

  async function loadStats() {
    try {
      const s = await getTokenStats();
      setTotalTokens(s.total_tokens || 0);
      setConvTokens(s.per_conversation || {});
    } catch {}
  }

  /** err를 주지 않으면 오류를 지운다 */
  function setLoadError(list: keyof typeof loadErrors, err?: any) {
    setLoadErrors(prev => ({ ...prev, [list]: err && (err.message || '잠시 후 다시 시도하세요') }));
  }

  async function loadProjects() {
    try {
      setProjects(await getProjects());
      setLoadError('projects');
    } catch (err) { setLoadError('projects', err); }
  }

  /** keep: 같은 목록을 새로 고칠 때. 실패해도 보던 목록을 남긴다 */
  async function loadConversations(projectId?: string, keep = false) {
    try {
      const list = await getConversations(projectId);
      if (projectRef.current !== projectId) return;
      setConversations(list);
      setLoadError('conversations');
    } catch (err) {
      if (projectRef.current !== projectId) return;
      if (!keep) setConversations([]); // 다른 프로젝트의 대화를 남기지 않는다
      setLoadError('conversations', err);
    }
  }

  async function loadTasks(projectId: string) {
    try {
      const list = await getTasks(projectId);
      if (projectRef.current !== projectId) return;
      setTasks(list);
      setLoadError('tasks');
    } catch (err) {
      if (projectRef.current !== projectId) return;
      setTasks([]);
      setLoadError('tasks', err);
    }
  }

  async function selectProject(id: string) {
    setActiveProjectId(id);
    projectRef.current = id;
    loadConversations(id);
    loadTasks(id);
  }

  /** 화면을 다른 대화(null이면 새 대화)로 바꾼다 */
  function switchView(convId: string | null) {
    viewRef.current += 1;
    convRef.current = convId;
    setView(viewRef.current);
    setActiveConvId(convId);
    setMessages([]);
    setOpening(false);
    setOpenError(false);
    return viewRef.current;
  }

  async function openConversation(convId: string) {
    const opened = switchView(convId);
    setOpening(true);
    try {
      const saved = await getMessages(convId);
      if (viewRef.current === opened) setMessages(saved);
    } catch {
      if (viewRef.current === opened) setOpenError(true);
    } finally {
      if (viewRef.current === opened) setOpening(false);
    }
  }

  // 새 대화는 프로젝트가 있어야 만들 수 있다 (conversations.project_id NOT NULL)
  const needsProject = !activeConvId && !activeProjectId;

  async function handleSend() {
    if (!input.trim() || loading || opening || openError || needsProject) return;
    const text = input.trim();
    const convId = activeConvId;
    const request = { view, convId };
    // 보낸 뒤 다른 대화를 열었으면 그 화면에 답을 붙이지 않는다. 답은 서버에 저장돼 있어 다시 열면 보인다
    const sameView = () => viewRef.current === view;
    const reopened = () => !sameView() && convId !== null && convRef.current === convId;
    setInput('');
    setPending(prev => [...prev, request]);
    setMessages(prev => [...prev, { role: 'user', content: text }]);
    try {
      const res = await sendMessage({
        conversation_id: convId || undefined,
        project_id: activeProjectId || undefined,
        message: text,
        model,
      });
      if (!convId) {
        if (sameView()) {
          convRef.current = res.conversation_id;
          setActiveConvId(res.conversation_id);
        }
        loadConversations(projectRef.current, true);
      }
      if (sameView()) setMessages(prev => [...prev, { role: 'assistant', content: res.message, tokens_used: res.tokens_used }]);
      else if (reopened()) openConversation(res.conversation_id);
      setTotalTokens(t => t + (res.tokens_used || 0));
      setConvTokens(prev => ({
        ...prev,
        [res.conversation_id]: (prev[res.conversation_id] || 0) + (res.tokens_used || 0),
      }));
    } catch (err: any) {
      if (sameView() || reopened()) setMessages(prev => [...prev, { role: 'assistant', content: `오류: ${err.message}` }]);
    } finally {
      setPending(prev => prev.filter(p => p !== request));
    }
  }

  async function handleNewProject() {
    if (!newProjectName.trim()) return;
    try {
      const proj = await createProject({ name: newProjectName });
      setProjects(prev => [proj, ...prev]);
      setNewProjectName('');
      setShowNewProject(false);
    } catch (err: any) {
      alert(`프로젝트를 만들지 못했습니다: ${err.message}`);
    }
  }

  async function handleDeleteConv({ id, title }: Conversation) {
    if (!confirm(`대화 “${title}”을(를) 삭제할까요? 메시지도 함께 지워지고 되돌릴 수 없습니다.`)) return;
    try {
      await deleteConversation(id);
    } catch (err: any) {
      alert(`대화를 삭제하지 못했습니다: ${err.message}`);
      return;
    }
    setConversations(prev => prev.filter(c => c.id !== id));
    if (convRef.current === id) switchView(null);
  }

  // 화면에는 전송 오류 문구가 섞일 수 있어 저장된 메시지를 다시 받아 내보낸다
  async function handleExport(convId: string) {
    const title = conversations.find(c => c.id === convId)?.title || '대화';
    setExporting(true);
    try {
      const saved: Message[] = await getMessages(convId);
      const url = URL.createObjectURL(new Blob([conversationToMarkdown(title, saved)], { type: 'text/markdown;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = markdownFileName(title);
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      alert(`대화를 내보내지 못했습니다: ${err.message}`);
    } finally {
      setExporting(false);
    }
  }

  async function handleAddTask(status: Task['status']) {
    if (!newTaskTitle.trim() || !activeProjectId) return;
    try {
      const t = await createTask({ project_id: activeProjectId, title: newTaskTitle, status, priority: 1 });
      setTasks(prev => [...prev, t]);
      setNewTaskTitle('');
      setAddingCol(null);
    } catch (err: any) {
      alert(`할 일을 추가하지 못했습니다: ${err.message}`);
    }
  }

  async function handleMoveTask(task: Task) {
    const next = STATUS_NEXT[task.status];
    try {
      const updated = await updateTask(task.id, { status: next });
      setTasks(prev => prev.map(t => t.id === task.id ? updated : t));
    } catch (err: any) {
      alert(`할 일을 옮기지 못했습니다: ${err.message}`);
    }
  }

  async function handlePriorityTask(task: Task) {
    const next = task.priority === 2 ? 0 : task.priority + 1;
    try {
      const updated = await updateTask(task.id, { priority: next });
      setTasks(prev => prev.map(t => t.id === task.id ? updated : t));
    } catch (err: any) {
      alert(`우선순위를 바꾸지 못했습니다: ${err.message}`);
    }
  }

  async function handleDeleteTask({ id, title }: Task) {
    if (!confirm(`할 일 “${title}”을(를) 삭제할까요? 되돌릴 수 없습니다.`)) return;
    try {
      await deleteTask(id);
    } catch (err: any) {
      alert(`할 일을 삭제하지 못했습니다: ${err.message}`);
      return;
    }
    setTasks(prev => prev.filter(t => t.id !== id));
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    router.push('/auth');
  }

  function newChat() { switchView(null); }

  // 본문 검색: 입력이 멈추고 0.3초 뒤 서버에 묻는다
  const bodyQuery = bodySearchQuery(search);
  useEffect(() => {
    if (!bodyQuery) return;
    let stale = false;
    const timer = setTimeout(() => {
      searchConversationBodies(bodyQuery)
        .then(res => { if (!stale) setBodySearch({ query: bodyQuery, matches: Object.fromEntries((res?.data ?? []).map(d => [d.conversation_id, d.snippet])), failed: false }); })
        .catch(() => { if (!stale) setBodySearch({ query: bodyQuery, matches: {}, failed: true }); });
    }, 300);
    return () => { stale = true; clearTimeout(timer); };
  }, [bodyQuery]);
  const currentBody = bodyQuery && bodySearch?.query === bodyQuery ? bodySearch : null;
  const bodySearching = Boolean(bodyQuery) && !currentBody;
  const shownConversations = withBodyMatches(conversations, search, currentBody?.matches ?? {});

  const viewTitle = tab === 'chat'
    ? (activeConvId ? conversations.find(c => c.id === activeConvId)?.title || '대화' : '새 대화')
    : (activeProjectId ? projects.find(p => p.id === activeProjectId)?.name : '프로젝트 보드');
  const fmtTokens = (n: number) => n >= 1000 ? `${(n / 1000).toFixed(1)}k` : `${n}`;

  return (
    <div className="ui-shell ui-shell-fixed" style={{ background: 'var(--bg)', color: 'var(--text)', fontFamily: 'var(--font-sans)', fontSize: 14 }}>

      <div className="ui-mobilebar">
        <button ref={menuButton} type="button" className="ui-btn ui-btn-ghost ui-btn-icon" aria-label="메뉴 열기" aria-expanded={menuOpen} aria-controls="chat-menu" onClick={showMenu}><Icon name="menu" size={20} /></button>
        <span style={{ flex: 1, minWidth: 0, fontSize: 16, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{viewTitle}</span>
        {tab === 'chat' && <button type="button" onClick={newChat} className="ui-btn ui-btn-ghost ui-btn-icon" aria-label="새 대화 시작"><Icon name="plus" size={20} /></button>}
      </div>
      {menuOpen && <div className="ui-backdrop" aria-hidden="true" onClick={closeMenu} />}

      {/* 사이드바 */}
      <aside ref={drawer} id="chat-menu" className="ui-sidebar ui-sidebar-chat" data-open={menuOpen || undefined}>

        <div style={{ padding: '20px 22px 12px' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
            <Brand />
            <button type="button" className="ui-btn ui-btn-ghost ui-btn-icon ui-sidebar-close" aria-label="메뉴 닫기" onClick={closeMenu}><Icon name="x" size={20} /></button>
          </div>
          <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, lineHeight: '20px', color: 'var(--text-secondary)' }}>
            <Icon name="chat" /> AI 채팅
          </div>
        </div>

        {/* 탭 */}
        <div style={{ display: 'flex', padding: '10px 12px 0', gap: 6 }}>
          {(['chat', 'board'] as Tab[]).map(t => (
            <button key={t} onClick={() => setTab(t)} aria-pressed={tab === t} className={`ui-btn ui-btn-sm ${tab === t ? '' : 'ui-btn-ghost'}`} style={{ flex: 1 }}>
              {t === 'chat' ? '채팅' : '보드'}
            </button>
          ))}
        </div>

        {/* 새 대화 버튼 (채팅 탭일 때만) */}
        {tab === 'chat' && (
          <div style={{ padding: '10px 12px 6px' }}>
            <button onClick={() => { newChat(); dismissMenu(); }} className="ui-btn" style={{ width: '100%' }}><Icon name="plus" /> 새 대화</button>
          </div>
        )}

        {/* 프로젝트 섹션 */}
        <div style={{ padding: tab === 'chat' ? '0 12px 8px' : '10px 12px 8px' }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '4px 4px 6px' }}>프로젝트</div>
          {loadErrors.projects && <LoadError what="프로젝트를" message={loadErrors.projects} onRetry={loadProjects} />}
          {projects.map(p => (
            <button key={p.id} onClick={() => { selectProject(p.id); if (tab === 'board') dismissMenu(); }} className="ui-nav" aria-current={activeProjectId === p.id ? 'page' : undefined} title={p.name}>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.name}</span>
            </button>
          ))}
          {showNewProject ? (
            <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
              <input
                value={newProjectName}
                onChange={e => setNewProjectName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleNewProject()}
                placeholder="프로젝트명"
                autoFocus
                style={{ flex: 1, background: 'var(--surface-raised)', border: '1px solid var(--border-strong)', borderRadius: 8, color: 'var(--text)', fontSize: 12, padding: '5px 8px',  }}
              />
              <button onClick={handleNewProject} className="ui-btn ui-btn-sm ui-btn-icon ui-btn-primary" aria-label="프로젝트 추가"><Icon name="plus" /></button>
            </div>
          ) : (
            <button onClick={() => setShowNewProject(true)} className="ui-nav"><Icon name="plus" /> 새 프로젝트</button>
          )}
        </div>

        {/* 대화 목록 (채팅 탭) */}
        {tab === 'chat' && (
          <div className="ui-chat-list">
            <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '4px 4px 6px' }}>대화</div>
            {loadErrors.conversations && <LoadError what="대화 목록을" message={loadErrors.conversations} onRetry={() => loadConversations(projectRef.current, true)} />}
            {conversations.length > 0 && (
              <input
                type="search"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="제목·내용 검색" aria-label="대화 제목·내용 검색"
                className="ui-input"
                style={{ boxSizing: 'border-box', width: '100%', height: 32, padding: '0 10px', fontSize: 12, marginBottom: 6 }}
              />
            )}
            {currentBody?.failed && (
              <div role="status" style={{ fontSize: 12, color: 'var(--danger)', padding: '6px 10px' }}>내용 검색에 실패해 제목만 찾았습니다</div>
            )}
            {conversations.length > 0 && shownConversations.length === 0 && (
              <div role="status" style={{ fontSize: 12, color: 'var(--text-muted)', padding: '6px 10px' }}>{bodySearching ? '내용을 찾는 중…' : '맞는 대화가 없습니다'}</div>
            )}
            {shownConversations.map(({ item: c, snippet }) => (
              <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                <button onClick={() => { openConversation(c.id); dismissMenu(); }} className="ui-nav" aria-current={activeConvId === c.id ? 'page' : undefined} title={c.title} style={{ minWidth: 0 }}>
                  <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.title}</span>
                    {snippet && <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis' }}>{snippet}</span>}
                  </span>
                  {convTokens[c.id] > 0 && <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--text-muted)' }}>{fmtTokens(convTokens[c.id])}</span>}
                </button>
                <button onClick={() => handleDeleteConv(c)} className="ui-btn ui-btn-ghost ui-btn-sm ui-btn-icon" aria-label={`${c.title} 삭제`} title="대화 삭제"><Icon name="x" size={14} /></button>
              </div>
            ))}
          </div>
        )}

        {tab === 'board' && <div style={{ flex: 1 }} />}

        {/* 하단: 토큰 + 로그아웃 */}
        <div style={{ padding: '12px 12px 16px' }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '0 10px 8px', display: 'flex', justifyContent: 'space-between' }}>
            <span>총 토큰</span>
            <span style={{ color: 'var(--text)', fontFamily: 'var(--font-mono)' }}>{fmtTokens(totalTokens)}</span>
          </div>
          <Link href="/dashboard" className="ui-nav"><Icon name="grid" /> Content Ops</Link>
          <SwitchService />
          <button onClick={handleLogout} className="ui-nav" title={user?.email}><Icon name="logout" /> 로그아웃</button>
        </div>
      </aside>

      {/* 메인 영역 */}
      {tab === 'chat' ? (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          {/* 상단바 */}
          <div className="ui-chat-head" data-empty={!activeConvId || undefined} style={{ justifyContent: 'space-between' }}>
            <span className="ui-desktop-only" style={{ fontSize: 16, fontWeight: 500 }}>{viewTitle}</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              {activeConvId && convTokens[activeConvId] > 0 && (
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  이 대화 {fmtTokens(convTokens[activeConvId])} 토큰
                </span>
              )}
              {activeConvId && (
                <button onClick={() => handleExport(activeConvId)} disabled={exporting || loading} className="ui-btn ui-btn-ghost ui-btn-sm">
                  <Icon name="download" /> {exporting ? '내보내는 중' : 'Markdown 내보내기'}
                </button>
              )}
            </div>
          </div>

          {/* 메시지 */}
          <div style={{ flex: 1, overflow: 'auto' }}>
            <div className="ui-chat-body" style={{ boxSizing: 'border-box', minHeight: '100%', width: '100%', maxWidth: 800, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 24 }}>
            {opening && <div role="status" style={{ margin: 'auto', fontSize: 13, color: 'var(--text-muted)' }}>대화를 불러오는 중…</div>}
            {openError && activeConvId && (
              <div role="alert" style={{ margin: 'auto', textAlign: 'center', fontSize: 13, color: 'var(--danger)' }}>
                <div style={{ marginBottom: 12 }}>대화를 불러오지 못했습니다</div>
                <button onClick={() => openConversation(activeConvId)} className="ui-btn ui-btn-sm">다시 시도</button>
              </div>
            )}
            {messages.length === 0 && !opening && !openError && (
              <div style={{ margin: 'auto', textAlign: 'center', color: 'var(--text-muted)' }}>
                <div style={{ marginBottom: 12 }}><Icon name="chat" size={20} /></div>
                <div style={{ fontSize: 16, color: 'var(--text-secondary)', marginBottom: 6 }}>무엇을 도와드릴까요?</div>
                <div style={{ fontSize: 13 }}>아래에 메시지를 입력해보세요</div>
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: m.role === 'user' ? 'flex-end' : 'flex-start', gap: 4 }}>
                <div style={{ width: '100%', display: 'flex', justifyContent: m.role === 'user' ? 'flex-end' : 'flex-start' }}>
                                    <div style={{
                    ...(m.role === 'user'
                      ? { maxWidth: '80%', padding: '12px 16px', borderRadius: 12, background: 'var(--surface-raised)' }
                      : { width: '100%' }),
                    fontSize: 14, lineHeight: '24px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
                  }}>
                    {m.content}
                  </div>
                </div>
                {m.role === 'assistant' && m.tokens_used && m.tokens_used > 0 && (
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', paddingLeft: 0 }}>{m.tokens_used.toLocaleString()} 토큰</div>
                )}
              </div>
            ))}
            {loading && (
              <div style={{ display: 'flex', gap: 10 }}>
                                <div role="status" aria-label="답변 작성 중" style={{ padding: '8px 0', display: 'flex', gap: 4 }}>
                  {[0, 1, 2].map(i => (
                    <div key={i} style={{ width: 5, height: 5, borderRadius: '50%', background: 'var(--text-muted)', animation: `blink 1.2s ${i * 0.2}s infinite` }} />
                  ))}
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
            </div>
          </div>

          {/* 입력창 */}
          <div className="ui-chat-input" style={{ boxSizing: 'border-box', width: '100%', maxWidth: 800, margin: '0 auto' }}>
            {needsProject && (
              <div role="status" style={{ fontSize: 12, color: 'var(--text)', marginBottom: 8 }}>
                메뉴에서 프로젝트를 선택하거나 새로 만든 뒤 대화를 시작하세요.
              </div>
            )}
            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
              <textarea
                value={input}
                onChange={e => setInput(e.target.value)}
                // 휴대폰 자판에는 Shift+Enter가 없어 Enter를 줄바꿈으로 둔다
                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !window.matchMedia('(pointer: coarse)').matches) { e.preventDefault(); handleSend(); } }}
                placeholder="메시지를 입력하세요" aria-label="메시지"
                rows={1}
                style={{
                  flex: 1, background: 'var(--surface-raised)', border: '1px solid var(--border-strong)',
                  borderRadius: 8, color: 'var(--text)', fontSize: 14, padding: '11px 14px',
                  resize: 'none', fontFamily: 'inherit', lineHeight: 1.5,
                  minHeight: 44, maxHeight: 120,
                }}
              />
              <button onClick={handleSend} disabled={loading || opening || openError || !input.trim() || needsProject} className="ui-btn ui-btn-primary ui-btn-lg">보내기</button>
            </div>
            <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, fontSize: 12, lineHeight: '16px', color: 'var(--text-muted)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                모델
                <select
                  value={model}
                  onChange={e => { const key = toChatModel(e.target.value); setModel(key); saveChatModel(key); }}
                  className="ui-input"
                  style={{ width: 'auto', height: 32, padding: '0 8px', fontSize: 12 }}
                >
                  {CHAT_MODELS.map(m => <option key={m.key} value={m.key}>{m.label} · {m.name}</option>)}
                </select>
                <span>{CHAT_MODELS.find(m => m.key === model)?.hint}</span>
              </label>
              <span className="ui-desktop-only">Enter로 보내고 Shift+Enter로 줄을 바꿉니다.</span>
            </div>
          </div>
        </div>
      ) : (
        /* 칸반 보드 */
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <div className="ui-chat-head" data-empty={!activeProjectId || undefined} style={{ gap: 10 }}>
            <span className="ui-desktop-only" style={{ fontSize: 16, fontWeight: 500 }}>{viewTitle}</span>
            {activeProjectId && !loadErrors.tasks && (
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {tasks.length}개 할 일
              </span>
            )}
          </div>

          {!activeProjectId ? (
            <div style={{ margin: 'auto', textAlign: 'center', color: 'var(--text-muted)' }}>
              <div style={{ marginBottom: 12 }}><Icon name="grid" size={20} /></div>
              <div style={{ fontSize: 14, color: 'var(--text-secondary)' }}>메뉴에서 프로젝트를 선택하세요</div>
            </div>
          ) : loadErrors.tasks ? (
            <LoadError what="할 일을" message={loadErrors.tasks} onRetry={() => loadTasks(activeProjectId)} />
          ) : (
            <div className="ui-board">
              {COLUMNS.map(col => {
                const colTasks = tasks.filter(t => t.status === col.key);
                return (
                  <div key={col.key} className="ui-board-col" style={{ background: 'var(--surface)', borderRadius: 8, border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                    {/* 컬럼 헤더 */}
                    <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{col.label}</span>
                      <span style={{ fontSize: 12, color: 'var(--text-muted)', background: 'var(--surface-raised)', borderRadius: 8, padding: '2px 8px' }}>{colTasks.length}</span>
                    </div>

                    {/* 할 일 카드 */}
                    <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8, minHeight: 60 }}>
                      {colTasks.map(task => {
                        const pri = PRIORITY.find(p => p.value === task.priority) || PRIORITY[1];
                        return (
                          <div key={task.id} style={{ background: 'var(--surface-raised)', borderRadius: 8, padding: '10px 12px', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 6 }}>
                              <span style={{ fontSize: 13, color: 'var(--text)', lineHeight: 1.4, flex: 1 }}>{task.title}</span>
                              <button onClick={() => handleDeleteTask(task)} aria-label="할 일 삭제" title="할 일 삭제" style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 12, flexShrink: 0, padding: 0, lineHeight: 1 }}><Icon name="x" /></button>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                              <button onClick={() => handlePriorityTask(task)} style={{
                                background: 'none', border: `1px solid color-mix(in srgb, ${pri.color} 20%, transparent)`, borderRadius: 8,
                                color: pri.color, fontSize: 12, cursor: 'pointer', padding: '2px 8px',
                              }}>
                                {pri.label}
                              </button>
                              {col.key !== 'done' && (
                                <button onClick={() => handleMoveTask(task)} style={{
                                  background: 'none', border: '1px solid var(--border)', borderRadius: 8,
                                  color: 'var(--text-secondary)', fontSize: 12, cursor: 'pointer', padding: '3px 8px',
                                }}>
                                  {col.key === 'todo' ? <>시작 <Icon name="arrow-right" /></> : <>완료 <Icon name="arrow-right" /></>}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}

                      {/* 할 일 추가 */}
                      {addingCol === col.key ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <input
                            value={newTaskTitle}
                            onChange={e => setNewTaskTitle(e.target.value)}
                            onKeyDown={e => { if (e.key === 'Enter') handleAddTask(col.key); if (e.key === 'Escape') { setAddingCol(null); setNewTaskTitle(''); } }}
                            placeholder="할 일 이름 (Enter 추가)"
                            autoFocus
                            style={{ background: 'var(--surface-raised)', border: '1px solid var(--border-strong)', borderRadius: 8, color: 'var(--text)', fontSize: 12, padding: '8px 10px', fontFamily: 'inherit' }}
                          />
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button onClick={() => handleAddTask(col.key)} style={{ flex: 1, background: 'var(--action)', border: 'none', borderRadius: 8, color: 'var(--on-action)', fontSize: 12, padding: '6px', cursor: 'pointer', fontWeight: 500 }}>추가</button>
                            <button onClick={() => { setAddingCol(null); setNewTaskTitle(''); }} style={{ flex: 1, background: 'var(--surface-raised)', border: 'none', borderRadius: 8, color: 'var(--text-secondary)', fontSize: 12, padding: '6px', cursor: 'pointer' }}>취소</button>
                          </div>
                        </div>
                      ) : (
                        <button onClick={() => { setAddingCol(col.key); setNewTaskTitle(''); }} style={{ background: 'none', border: '1px dashed var(--border)', borderRadius: 8, color: 'var(--text-muted)', fontSize: 12, padding: '8px', cursor: 'pointer', width: '100%' }}>
                          + 할 일 추가
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <style>{`
        @keyframes blink { 0%,80%,100%{opacity:.2} 40%{opacity:1} }
      `}</style>
    </div>
  );
}
