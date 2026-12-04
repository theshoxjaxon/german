'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Activity, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CourseLangContext } from '@/lib/client/course';
import { tick, useLocalState, useNow } from '@/lib/client/hooks';
import { useT } from '@/lib/client/i18n';
import { store, useStore } from '@/lib/client/store';
import { langOf } from '@/lib/courses';
import { courseTitle } from '@/lib/site';
import { buildQueue, pickNext, type QueueItem } from '@/lib/queue';
import { EMPTY_FILTERS, SORTS, type Sort } from '@/lib/words-view';
import { AccountSheet, CheerSheet } from './AccountSheets';
import { AiSheet } from './AiSheet';
import { BrandMark } from './auth/AuthShell';
import { ClassView } from './ClassView';
import { STUDENT_CLASS_VISIBLE } from '@/lib/student-class';
import { CoursePicker, CoursePill, CourseSheet } from './CourseViews';
import { GuestActions, LockedView } from './GuestViews';
import { ReviewSession } from './ReviewSession';
import { SettingsSheet } from './SettingsSheet';
import { TestsView } from './tests/TestsView';
import { StatsView } from './StatsView';
import { StudyView } from './StudyView';
import { Avatar, Icon, type IconName } from './ui';
import { UIContext, type Layout, type SheetSpec, type Tab, type UI, type WordsQuery } from './ui-context';
import { CsvSheet, FieldsSheet, FilterSheet, MoreSheet, SortSheet } from './WordsSheets';
import { ImportSheet } from './ImportSheet';
import { DEFAULT_FIELDS, WordsView, isFieldList } from './WordsView';
import { WordSheet } from './WordSheet';
import { goal, visitParams } from '@/lib/client/metrica';
import { badgeText, refreshBadge, refreshMe, useFriendsMe } from '@/lib/client/friends';
import { usernameRowHidden } from '@/lib/friends';
import { UsernamePicker } from './friends/UsernamePicker';
import { LoginGate } from './friends/LoginGate';

const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'study', label: 'Study', icon: 'cards' },
  { id: 'words', label: 'Words', icon: 'table' },
  { id: 'tests', label: 'Tests', icon: 'clipboard' },
  ...(STUDENT_CLASS_VISIBLE ? [{ id: 'class' as const, label: 'Class', icon: 'people' as const }] : []),
  { id: 'stats', label: 'Progress', icon: 'chart' },
];
const DEFAULT_SORT: Sort = { key: 'source', dir: 'asc' };
const isTab = (v: unknown) => v === 'study' || v === 'words' || v === 'tests' || (v === 'class' && STUDENT_CLASS_VISIBLE) || v === 'stats';
const isLayout = (v: unknown) => v === 'table' || v === 'gallery';
const isSort = (v: unknown) =>
  !!v && typeof v === 'object' && (v as Sort).key in SORTS && ((v as Sort).dir === 'asc' || (v as Sort).dir === 'desc');

/** The app, on a course's page (/german, /english): `urlCourse` is the course in the address. */
export default function KarteikastenApp({ urlCourse }: { urlCourse?: string }) {
  const { me, guest, status, course } = useStore();
  const router = useRouter();
  const [opened, setOpened] = useState(false); // the address's course has been loaded
  const { t, lang } = useT();
  const [savedTab, setTab] = useLocalState<Tab>('kk.tab', 'study', isTab);
  const [layout, setLayout] = useLocalState<Layout>('kk.layout', 'table', isLayout);
  const [sort, setSort] = useLocalState<Sort>('kk.sort', DEFAULT_SORT, isSort);
  const [fields, setFields] = useLocalState<string[]>('kk.fields', DEFAULT_FIELDS, isFieldList);
  const [query, setQueryState] = useState<WordsQuery>({ q: '', filters: EMPTY_FILTERS });
  // A search or filter (by deck, say) belongs to one course: start fresh after switching.
  const [queryCourse, setQueryCourse] = useState(course?.id);
  if (queryCourse !== course?.id) {
    setQueryCourse(course?.id);
    setQueryState({ q: '', filters: EMPTY_FILTERS });
  }
  const picking = status === 'ready' && guest && !course; // a guest who hasn't picked a course yet
  const hasTests = (course?.tests ?? 0) > 0; // the Tests tab is there only for courses with mock tests
  const tab: Tab = savedTab === 'tests' && !hasTests ? 'study' : savedTab;
  const studied = langOf(course); // one object per language, so this only changes with the course
  const friends = useFriendsMe();
  const clock = useNow();
  const [laterAt, setLaterAt] = useLocalState<number | null>('kk.username.later', null, (v) => v === null || typeof v === 'number');
  const [pickingName, setPickingName] = useState(false);
  const [sheet, setSheet] = useState<SheetSpec | null>(null);
  const [sheetClosing, setSheetClosing] = useState(false);
  const [review, setReview] = useState<{ first: QueueItem | null; startedAt: number } | null>(null);
  const [toastState, setToastState] = useState<{ message: string; visible: boolean; id: number }>({ message: '', visible: false, id: 0 });
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const opener = useRef<HTMLElement | null>(null);

  const toast = useCallback((message: string) => setToastState((t) => ({ message, visible: true, id: t.id + 1 })), []);
  useEffect(() => {
    if (!toastState.visible) return;
    const t = setTimeout(() => setToastState((s) => ({ ...s, visible: false })), 3000);
    return () => clearTimeout(t);
  }, [toastState.visible, toastState.id]);

  const openSheet = useCallback((spec: SheetSpec) => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    if (!opener.current && document.activeElement instanceof HTMLElement) opener.current = document.activeElement;
    setSheetClosing(false);
    setSheet(spec);
  }, []);
  const closeSheet = useCallback(() => {
    setSheetClosing(true);
    if (closeTimer.current) clearTimeout(closeTimer.current);
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    closeTimer.current = setTimeout(() => {
      setSheet(null);
      setSheetClosing(false);
      if (opener.current?.isConnected) opener.current.focus({ preventScroll: true });
      opener.current = null;
    }, reduce ? 0 : 200);
  }, []);

  const startReview = useCallback(() => {
    const now = Date.now();
    goal('study_start', { course: store.getSnapshot().course?.id ?? '' });
    setReview({ first: pickNext(buildQueue(store.getSnapshot(), now), now), startedAt: now });
  }, []);
  const endReview = useCallback(() => {
    setReview(null);
    tick();
  }, []);

  // Load data, show save errors as toasts, and refresh when the app comes back to the foreground
  // (so progress made on your phone shows up on your laptop and the other way round).
  useEffect(() => {
    store.setErrorHandler(toast);
    let live = true;
    // The class is fetched right behind the data, so Class opens already filled in.
    void store.load(urlCourse).then(() => {
      if (!live) return;
      setOpened(true);
      if (store.getSnapshot().me) void store.loadClass();
    });
    const refresh = () => {
      if (document.hidden) return;
      tick();
      store.load();
      if (store.getSnapshot().classData) store.loadClass();
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [toast, urlCourse]);

  // The address follows the course: switching to English in the app shows /english (no reload)
  const courseId = course?.id;
  // Metrica: a new profile arrives as /app?joined=email|google (once), and what this visit is about
  useEffect(() => {
    if (!opened) return;
    const url = new URL(window.location.href);
    const joined = url.searchParams.get('joined');
    if (joined === 'email' || joined === 'google') {
      url.searchParams.delete('joined');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash); // first, so the goal carries the clean address
      goal('signup', { method: joined });
      queueMicrotask(() => setPickingName(true)); // a new profile picks its username right after sign-up (Google too)
    }
  }, [opened]);
  const signedIn = !!me;
  // The Friends entry: who I am to the friends layer, and the badge. On load, on focus and when the tab is shown again, never on a timer.
  useEffect(() => {
    if (!signedIn) return;
    void refreshMe();
    void refreshBadge();
    const again = () => { if (!document.hidden) void refreshBadge(); };
    document.addEventListener('visibilitychange', again);
    window.addEventListener('focus', again);
    return () => {
      document.removeEventListener('visibilitychange', again);
      window.removeEventListener('focus', again);
    };
  }, [signedIn]);
  const isTeacher = !!me?.teacher;
  useEffect(() => {
    if (opened && courseId) visitParams({ course: courseId, ui_lang: lang, signed_in: signedIn, teacher: isTeacher });
  }, [opened, courseId, lang, signedIn, isTeacher]);
  useEffect(() => {
    if (!opened || !courseId || !urlCourse) return;
    const want = `/${courseId}`;
    if (window.location.pathname !== want) window.history.replaceState(null, '', want + window.location.search + window.location.hash);
  }, [opened, courseId, urlCourse]);
  // …and so does the tab's title: the same one the server gave the page (search engines read it too)
  const courseName = course && t(langOf(course).name);
  useEffect(() => {
    if (opened && courseId && courseName && urlCourse) document.title = courseTitle(courseId, courseName);
  }, [opened, courseId, courseName, urlCourse]);

  // A guest without a course (the address named one that doesn't exist): pick one on the welcome page
  useEffect(() => {
    if (opened && picking && urlCourse) router.replace('/');
  }, [opened, picking, urlCourse, router]);

  // /lets-study-together arrives as /german#study: open the Class tab (its study card opens the page)
  useEffect(() => {
    if (STUDENT_CLASS_VISIBLE && window.location.hash === '#study') setTab('class');
  }, [setTab]);

  // Screen readers and the browser's spell checking follow the interface language.
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  // Escape closes the open sheet; "/" jumps to the word search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
      if (e.key === 'Escape' && sheet && !sheetClosing) {
        e.preventDefault();
        closeSheet();
      } else if (e.key === '/' && !typing && !sheet && !review && tab === 'words') {
        e.preventDefault();
        document.getElementById('w-search')?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [sheet, sheetClosing, closeSheet, review, tab]);

  const ui: UI = useMemo(
    () => ({
      tab, setTab, openSheet, closeSheet, sheetClosing, toast, startReview,
      query, setQuery: (update) => setQueryState(update),
      layout, setLayout, sort, setSort, fields, setFields,
    }),
    [tab, setTab, openSheet, closeSheet, sheetClosing, toast, startReview, query, layout, setLayout, sort, setSort, fields, setFields],
  );

  /*
   * Only the open tab is live. The others (and all of them while a study session covers the
   * screen) are hidden with React's <Activity>: they keep their state and scroll position, but
   * their updates wait until the browser is idle, so an answer never waits for the word table.
   */
  const view = (id: Tab) => (!picking && !review && tab === id ? 'visible' : 'hidden');

  return (
    <UIContext.Provider value={ui}>
      <CourseLangContext value={studied}>
        <div className="app">
          <header className="appbar">
            <span className="appbar-brand">
              <BrandMark size={26} />
              <span className="appbar-word">Karteikasten</span>
            </span>
            <CoursePill />
            {me ? (
              <Link className="icon-btn fr-entry" href="/friends" prefetch={false} aria-label={friends.badge > 0 ? t('Friends. Requests: {n}', { n: friends.badge }) : t('Friends')}>
                <Icon name="people" />
                {friends.badge > 0 && <span className="fr-badge" aria-hidden="true">{badgeText(friends.badge)}</span>}
              </Link>
            ) : (
              <button className="icon-btn fr-entry" aria-label={t('Friends')} onClick={() => openSheet({ kind: 'friends-gate' })}><Icon name="people" /></button>
            )}
            {me && (
              <button className="appbar-user" onClick={() => openSheet({ kind: 'account' })} aria-label={t('Your profile, {name}', { name: me.displayName })}>
                <span className="appbar-name">{me.displayName.split(' ')[0]}</span>
                <Avatar id={me.id} name={me.displayName} src={me.avatarUrl} size="sm" />
              </button>
            )}
            {guest && <GuestActions />}
          </header>
          <main className="views">
            {picking && <section className="view"><CoursePicker /></section>}
            <Activity mode={view('study')}>
              <section className="view" aria-label={t('Study')}>
                {me && friends.status === 'ready' && !friends.me?.username && !usernameRowHidden(laterAt, clock) && (
                  <div className="fr fr-uname-row" style={{ minHeight: 0, background: 'var(--surface)', padding: '8px 8px 8px 16px' }}>
                    <span>{t('Pick a username so friends can find you.')}</span>
                    <button className="btn" onClick={() => setPickingName(true)}>{t('Pick a username')}</button>
                  </div>
                )}
                <StudyView />
              </section>
            </Activity>
            {/* Guests practise the flashcards and browse the words (read-only); Class and Progress come with a free profile. */}
            <Activity mode={view('words')}>
              <section className="view view-words" aria-label={t('Words')}><WordsView /></section>
            </Activity>
            {hasTests && (
              <Activity mode={view('tests')}>
                <section className="view" aria-label={t('Tests')}>{guest ? <LockedView feature="tests" /> : <TestsView active={tab === 'tests'} />}</section>
              </Activity>
            )}
            {STUDENT_CLASS_VISIBLE && (
              <Activity mode={view('class')}>
                <section className="view" aria-label={t('Class')}>
                  {guest ? <LockedView feature="class" /> : <ClassView active={tab === 'class'} />}
                </section>
              </Activity>
            )}
            <Activity mode={view('stats')}>
              <section className="view" aria-label={t('Progress')}>{guest ? <LockedView feature="stats" /> : <StatsView />}</section>
            </Activity>
          </main>
          <nav className="tabbar" aria-label={t('Sections')} hidden={picking}>
            {TABS.filter((tb) => tb.id !== 'tests' || hasTests).map((tb) => {
              const locked = guest && (tb.id === 'class' || tb.id === 'stats' || tb.id === 'tests');
              return (
                <button key={tb.id} className="tab" aria-current={tab === tb.id ? 'page' : 'false'} onClick={() => setTab(tb.id)}
                  aria-label={locked ? t('{label} (needs a profile)', { label: t(tb.label) }) : undefined}>
                  <span className="tab-ic">
                    <Icon name={tb.icon} />
                    {locked && <span className="tab-lock"><Icon name="lock" /></span>}
                  </span>
                  {t(tb.label)}
                </button>
              );
            })}
          </nav>
        </div>

        {review && <ReviewSession first={review.first} startedAt={review.startedAt} onClose={endReview} />}
        {sheet && <SheetHost spec={sheet} />}
        {pickingName && <div className="fr" style={{ minHeight: 0, background: 'transparent', padding: 0 }}><UsernamePicker onClose={() => setPickingName(false)} onLater={() => { setLaterAt(Date.now()); setPickingName(false); }} onDone={() => { setPickingName(false); void refreshMe(); }} /></div>}
        <div className={`toast${toastState.visible ? ' show' : ''}`} role="status" aria-live="polite">
          {t(toastState.message)}
        </div>
      </CourseLangContext>
    </UIContext.Provider>
  );
}

function SheetHost({ spec }: { spec: SheetSpec }) {
  switch (spec.kind) {
    case 'word':
      return <WordSheet key={spec.id ?? 'new'} id={spec.id} />;
    case 'import':
      return <ImportSheet />;
    case 'ai':
      return <AiSheet />;
    case 'filter':
      return <FilterSheet />;
    case 'sort':
      return <SortSheet />;
    case 'fields':
      return <FieldsSheet />;
    case 'more':
      return <MoreSheet />;
    case 'settings':
      return <SettingsSheet />;
    case 'csv':
      return <CsvSheet text={spec.text} />;
    case 'account':
      return <AccountSheet />;
    case 'cheer':
      return <CheerSheet to={spec.to} />;
    case 'course':
      return <CourseSheet />;
    case 'friends-gate':
      return <LoginGate />;
  }
}
