import { DetailLinkIcon } from './ui/DetailLinkIcon';
import { withViewTransition } from './ui/viewTransition';
import { Button as UIButton, Input as UIInput } from './ui/controls';
import { t as uiCopy } from './i18n';
import { hasStoredLang, chooseLang } from './lang';
import { LanguagePick } from './views/LanguagePick';
import { trace, TraceTools } from './trace';
import { GameWindow, type ScreenRequest, type ScreenRoute } from './views/GameWindow';

import { regionName } from './i18n';
import { MarketWindow, useMarketScope } from './views/MarketWindow';
import { RegionWindow } from './views/RegionWindow';
import { PolicyPanel } from './views/PolicyPanel';
import { ResearchPanel } from './views/ResearchPanel';
import type { PopRequest } from './views/PopTable';
import { eventDestination } from './eventDestination';
import { NumericValue } from './NumericValue';
import { PeopleIndicators } from './views/PeopleIndicators';
import { taxCollectionRatio } from './systemMetrics';
import { useCallback, useEffect, useRef, useState, useMemo } from 'react';
import type { ReactNode } from 'react';
import {
  Menu,
  LayoutPanelLeft,
  X,
  FolderOpen,
  FilePlus2,
  Save,
  Sun,
  Moon,
  Pause,
  Play,
  SkipForward,
  Map,
  HardHat,
  Users,
  Package,
  Factory,
  Landmark,
  FlaskConical,
  ChartNoAxesCombined,
  Bell,
} from 'lucide-react';
import { WindowWorkspace } from './views/WindowWorkspace';
import type { WindowId } from './views/WindowWorkspace';
import { Sprite } from './sprites';
import { companyById, creditLimit, playerCompany, regionById } from '@econ/sim';
import type { GoodId, GameEvent, PopClass } from '@econ/sim';
import { useGame } from './useGame';
import { Bar } from './ui';
import { dateParts, money, signedMoney } from './format';
import { companyName, eventText, setLang, useLang, useT } from './i18n';
import { RegionMap } from './views/RegionMap';
import { RegionPanel } from './views/RegionPanel';

import { FinancePanel } from './views/FinancePanel';
import { unreadNewsCount } from './news';

// 1배속 = 하루 0.96초 (1년 약 5.8분). 10배속은 디버그용
const BASE_TPS = 25 / 24;
const SPEEDS = [1, 2, 3, 4, 10].map((x) => ({ label: `${x}×`, tps: BASE_TPS * x }));
const THEME_KEY = 'estera-theme';
const PLAYER_ID = 100;

function loadTheme(): 'light' | 'dark' {
  try {
    return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

/** 버튼 하나로 여닫는 작은 팝오버. 바깥을 누르거나 Esc 를 누르면 닫힌다 */
function Popover({
  button,
  label,
  children,
  className = '',
}: {
  button: ReactNode;
  label: string;
  children: (close: () => void) => ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    trigger.current?.focus();
  }, []);
  useEffect(() => {
    if (!open) return;
    ref.current?.querySelector<HTMLButtonElement>('.popover-panel button:enabled')?.focus();
    const dismissOutside = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('focusin', dismissOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('focusin', dismissOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close]);
  return (
    <div className={`popover ${className}`} ref={ref}>
      <UIButton
        className="icon-btn"
        ref={trigger}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={label}
        data-help={label}
        onClick={() => setOpen(!open)}
      >
        {button}
      </UIButton>
      {open && (
        <div className="popover-panel" role="dialog" aria-label={label}>
          {children(close)}
        </div>
      )}
    </div>
  );
}

export function App() {
  const game = useGame();
  // Hour and toast messages only affect the chrome; window actions depend on these snapshots.
  const windowGame = useMemo(
    () => game,
    [game.world, game.history, game.constructionActivity, game.lastReadTick, game.speed, game.pauseReason, game.prefs],
  );
  const [langChosen, setLangChosen] = useState(hasStoredLang);
  const [opened, setOpened] = useState<WindowId[]>(['map']);
  const [layoutReset, setLayoutReset] = useState(0);
  const [screenRequest, setScreenRequest] = useState<ScreenRequest | null>(null);
  const openLinkedWindow = useCallback((route: ScreenRoute) => {
    trace('window', { id: route.kind, action: 'open' });
    setOpened((current) => [...current.filter((w) => w !== route.kind), route.kind]);
    setScreenRequest((p) => ({ target: route.kind, route, sequence: (p?.sequence ?? 0) + 1 }));
  }, []);
  useEffect(() => {
    if (game.researchCompleted > 0) openLinkedWindow({ kind: 'research' });
  }, [game.researchCompleted, openLinkedWindow]);
  const requestScreen = useCallback(
    (target: WindowId, route: ScreenRoute) =>
      setScreenRequest((p) => ({ target, route, sequence: (p?.sequence ?? 0) + 1 })),
    [],
  );
  const showWindow = useCallback((id: WindowId) => {
    trace('window', { id, action: 'open' });
    setOpened((current) => (id === 'map' ? current : [...current.filter((w) => w !== id), id]));
  }, []);
  const [popRequest, setPopRequest] = useState<PopRequest | null>(null);
  const [buildingRequest, setBuildingRequest] = useState<{ id: number; sequence: number } | null>(null);
  const [regionTabRequest, setRegionTabRequest] = useState({ tab: 'overview' as 'overview' | 'industry', sequence: 0 });
  const showRegionBuildings = () => {
    setRegionTabRequest((r) => ({ tab: 'industry', sequence: r.sequence + 1 }));
    showWindow('region');
  };
  const [regionId, setRegionId] = useState(1);
  const selectRegion = useCallback(
    (id: number) => {
      requestScreen('region', { kind: 'region', regionId: id });
      setRegionId(id);
      setRegionTabRequest((r) => ({ tab: 'overview', sequence: r.sequence + 1 }));
      showWindow('region');
    },
    [requestScreen, showWindow],
  );
  const [good, setGood] = useState<GoodId>('food');
  const [theme, setTheme] = useState<'light' | 'dark'>(loadTheme);
  const { world } = game;
  const marketScope = 'world' as const;
  const lang = useLang();
  const T = useT();

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = T.title;
  }, [lang, T]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* 저장소를 못 쓰면 이번 세션만 */
    }
  }, [theme]);

  // 단축키: Space 재생/정지, 1~5 속도 (입력 칸에 글을 쓰는 중에는 무시)
  const lastSpeed = useRef(SPEEDS[0].tps);
  if (game.speed > 0) lastSpeed.current = game.speed;
  const gameRef = useRef(game);
  gameRef.current = game;
  const togglePlayback = useCallback(() => {
    gameRef.current.setSpeed(gameRef.current.speed > 0 ? 0 : lastSpeed.current);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))
      )
        return;
      if (t?.closest('button, a, [role=button], [tabindex]') && !t.closest('.time-controls [aria-keyshortcuts]'))
        return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) togglePlayback();
      } else if (/^[1-5]$/.test(e.key)) {
        gameRef.current.setSpeed(SPEEDS[Number(e.key) - 1].tps);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [togglePlayback]);

  if (!langChosen)
    return (
      <LanguagePick
        onPick={(lang) => {
          chooseLang(lang);
          setLangChosen(true);
        }}
      />
    );
  if (!world)
    return (
      <div className="boot" role="status" aria-label={T.booting}>
        <Sprite name="crest" size={48} />
      </div>
    );
  const me = playerCompany(world);
  const region = regionById(world, regionId);
  const viewCompany = (id: number) => {
    const company = companyById(world, id);
    if (!company) return;
    requestScreen('trends', { kind: 'trends', kingdomId: company.kingdomId });
    setPopRequest(null);
    showWindow('trends');
  };

  const openPops = (regionId: number, prof: PopClass) => {
    setRegionId(regionId);
    setPopRequest((p) => ({ regionId, prof, sequence: (p?.sequence ?? 0) + 1 }));
    showWindow('region');
  };
  const openBuilding = (id: number) => {
    const b = world.buildings.find((b) => b.id === id);
    if (b) {
      requestScreen('region', { kind: 'region', regionId: b.regionId, buildingId: id });
      setRegionId(b.regionId);
      setBuildingRequest((p) => ({ id, sequence: (p?.sequence ?? 0) + 1 }));
      showWindow('region');
    }
  };
  const openEvent = (event: GameEvent) => {
    const destination = eventDestination(world, event);
    if (!destination) return;
    if (destination.kind === 'building') {
      requestScreen('region', { kind: 'region', regionId: destination.regionId, buildingId: destination.id });
      setRegionId(destination.regionId);
      setBuildingRequest((previous) => ({ id: destination.id, sequence: (previous?.sequence ?? 0) + 1 }));
      showWindow('region');
    } else if (destination.kind === 'region') selectRegion(destination.id);
    else if (destination.kind === 'company') viewCompany(destination.id);
    else openLinkedWindow(destination);
  };
  const selectGood = (id: GoodId) => {
    setGood(id);
    showWindow('market');
  };
  const kingdom = world.kingdoms.find((k) => k.id === me?.kingdomId);
  const collection = taxCollectionRatio(kingdom);
  const limit = me ? creditLimit(world, me) : 0;
  const debtRatio = me && limit > 0 ? me.debt / limit : 0;
  const unread = unreadNewsCount(world, game.lastReadTick);
  const [datePart, timePart] = dateParts(world.tick, game.hour);
  const running = game.speed > 0;
  const playbackLabel = running ? T.pause : T.resumeTime;
  const pauseEvent = game.pauseReason.event;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="crest">
            <Sprite name="crest" size={48} />
          </span>
          <div className="brand-text">
            <span className="brand-name">
              {T.title}
              {me ? ` · ${companyName(me)}` : ''}
            </span>
            <span className="date">
              {T.datePrefix}
              {datePart} {timePart && <small>{timePart}</small>}
            </span>
          </div>
        </div>

        {me && (
          <div className="ledger">
            <PeopleIndicators metrics={world.metrics} kingdomId={me.kingdomId} />
            <UIButton
              className={`chip loan-chip ${debtRatio >= 1 ? 'bad' : debtRatio >= 0.7 ? 'warn' : ''}`}
              onClick={() => openLinkedWindow({ kind: 'state', tab: 'budget' })}
              aria-label={T.finance}
              data-help={`${T.system.netTreasury}\n${T.cash}: ${me.cash.toFixed(2)} · ${T.loan}: ${me.debt.toFixed(2)}`}
            >
              <span className="chip-label">
                <Sprite name="coin" size={24} />
                {T.treasury}
              </span>
              <span className="chip-value">
                <span className={me.cash - me.debt < 0 ? 'neg' : undefined}>
                  <NumericValue value={me.cash - me.debt} format="money" />
                </span>{' '}
                / <NumericValue value={limit} format="money" />
              </span>
            </UIButton>
            <dl className={`chip ${me.lastWeekProfit >= 0 ? 'good' : 'bad'}`}>
              <dt>{T.lastWeekPL}</dt>
              <dd>
                <NumericValue value={me.lastWeekProfit} format="signedMoney" />
              </dd>
            </dl>
            <dl className={`chip ${collection < 0.8 ? 'warn' : ''}`}>
              <dt>{T.taxCollection}</dt>
              <dd>{Math.round(collection * 100)}%</dd>
              <Bar value={collection} tone={collection < 0.8 ? 'gold' : 'pos'} size="sm" label={T.taxCollection} />
            </dl>
          </div>
        )}

        <div className="controls">
          <div className="segmented time-controls" role="group" aria-label={T.speedGroup}>
            <UIButton
              className="seg-play"
              aria-label={playbackLabel}
              aria-keyshortcuts="Space"
              data-help={playbackLabel}
              onClick={togglePlayback}
            >
              {running ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
            </UIButton>
            {SPEEDS.map((s, index) => (
              <UIButton
                key={s.tps}
                aria-pressed={game.speed === s.tps}
                onClick={() => game.setSpeed(s.tps)}
                data-help={`${s.label} (${index + 1})`}
                aria-keyshortcuts={String(index + 1)}
                aria-label={`${s.label} (${index + 1})`}
              >
                {s.label}
              </UIButton>
            ))}
            <UIButton onClick={game.stepOnce} disabled={running} data-help={T.stepDay} aria-label={T.stepDay}>
              <SkipForward size={14} aria-hidden="true" />
            </UIButton>
          </div>

          {!running && pauseEvent && (
            <UIButton className="pause-reason" data-help={eventText(pauseEvent)} onClick={() => openEvent(pauseEvent)}>
              {game.pauseReason.kind === 'danger' ? T.reasonDanger : T.reasonResearch}
              <DetailLinkIcon />
            </UIButton>
          )}
          <UIButton
            className="icon-btn bell"
            aria-label={T.notifications(unread)}
            data-help={T.notifications(unread)}
            onClick={() =>
              opened.includes('news')
                ? showWindow('news')
                : withViewTransition(() => showWindow('news'), '.window-news')
            }
          >
            <Sprite name="bell" size={20} />
            {unread > 0 && <span className="badge">{unread > 99 ? '99+' : unread}</span>}
          </UIButton>

          <Popover label={T.menu} button={<Menu size={18} aria-hidden="true" />}>
            {(close) => (
              <div className="menu">
                <TraceTools />
                <UIButton
                  onClick={() => {
                    game.save();
                    close();
                  }}
                >
                  <Save size={16} aria-hidden="true" /> {T.save}
                </UIButton>
                <UIButton
                  onClick={() => {
                    game.load();
                    close();
                  }}
                >
                  <FolderOpen size={16} aria-hidden="true" /> {T.load}
                </UIButton>
                <UIButton
                  onClick={() => {
                    if (confirm(T.confirmNewGame)) {
                      game.newGame();
                    }
                    close();
                  }}
                >
                  <FilePlus2 size={16} aria-hidden="true" /> {T.newGame}
                </UIButton>
                <UIButton
                  onClick={() => {
                    setLayoutReset((n) => n + 1);
                    close();
                  }}
                >
                  <LayoutPanelLeft size={16} aria-hidden="true" /> {T.resetLayout}
                </UIButton>
                <hr />
                <label className="check">
                  <UIInput
                    type="checkbox"
                    checked={game.prefs.pauseOnDanger}
                    onChange={(e) => game.setPrefs({ pauseOnDanger: e.target.checked })}
                  />
                  {T.pauseOnDanger}
                </label>
                <UIButton
                  onClick={() =>
                    withViewTransition(() => {
                      const next = theme === 'dark' ? 'light' : 'dark';
                      document.documentElement.dataset.theme = next;
                      setTheme(next);
                    }, '.topbar,.desktop-dock,.strategy-panel:not([hidden])')
                  }
                >
                  {theme === 'dark' ? (
                    <>
                      <Sun size={16} aria-hidden="true" /> {T.dayTheme}
                    </>
                  ) : (
                    <>
                      <Moon size={16} aria-hidden="true" /> {T.nightTheme}
                    </>
                  )}
                </UIButton>
                <hr />
                <div className="lang-switch" role="group" aria-label={T.language}>
                  <span className="lbl">{T.language}</span>
                  <div className="segmented">
                    <UIButton aria-pressed={lang === 'ko'} lang="ko" onClick={() => setLang('ko')}>
                      KO
                    </UIButton>
                    <UIButton aria-pressed={lang === 'en'} lang="en" onClick={() => setLang('en')}>
                      EN
                    </UIButton>
                  </div>
                </div>
              </div>
            )}
          </Popover>
        </div>
      </header>

      <WindowWorkspace
        opened={opened}
        onOpened={setOpened}
        layoutReset={layoutReset}
        windows={[
          {
            id: 'map',
            title: T.paneMap,
            icon: <Map size={18} />,
            content: <RegionMap world={world} selected={regionId} onSelect={selectRegion} />,
          },
          ...(
            [
              { id: 'region', title: T.system.region, icon: <Users size={18} /> },
              { id: 'market', title: T.market, icon: <Package size={18} /> },
              { id: 'trends', title: uiCopy().screenText['statistics'], icon: <ChartNoAxesCombined size={18} /> },
              { id: 'news', title: T.news, icon: <Bell size={18} />, badge: unread },
              { id: 'state', title: T.stateTitle, icon: <Landmark size={18} /> },
              { id: 'construction', title: T.construct, icon: <HardHat size={18} /> },
              { id: 'research', title: T.research, icon: <FlaskConical size={18} /> },
            ] as const
          ).map((w) => ({
            ...w,
            content: (
              <GameWindow
                id={w.id}
                active={opened.includes(w.id)}
                game={windowGame}
                mapRegionId={regionId}
                request={screenRequest}
                onOpenWindow={openLinkedWindow}
              />
            ),
          })),
        ]}
      />

      <div className="toasts" aria-live="polite">
        {game.toasts.map((toast) => {
          const { event, id, kind } = toast;
          const message = eventText(toast);
          return (
            <div key={id} className={`toast ${kind}`}>
              {event && eventDestination(world, event) ? (
                <UIButton
                  className="event-link"
                  onClick={() => {
                    openEvent(event);
                    game.dismissToast(id);
                  }}
                >
                  {message} <DetailLinkIcon />
                </UIButton>
              ) : (
                <span>{message}</span>
              )}
              <UIButton
                className="toast-close icon-btn"
                aria-label={T.screenText.close}
                onClick={() => game.dismissToast(id)}
              >
                <X size={14} aria-hidden="true" />
              </UIButton>
            </div>
          );
        })}
      </div>
    </div>
  );
}
