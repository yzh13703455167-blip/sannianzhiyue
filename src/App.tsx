import { usePasswordAccount } from "./hooks/usePasswordAccount";
import { removeRetiredData } from "./domain/retiredData";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { FocusSheet } from "./components/FocusSheet";
import { FocusTimer } from "./components/FocusTimer";
import {
  createFocusSession,
  createPlannedFocusSession,
  completedDailyPlanIds,
  loadFocusPreset,
  loadFocusSession,
  saveFocusPreset,
  saveFocusSession,
  type FocusSession,
} from "./domain/focusSession";
import { DebugBar } from "./components/DebugBar";
import { CornerNav } from "./components/CornerNav";
import { QuestsPage } from "./components/QuestsPage";
import { DailyPlanList } from "./components/DailyPlanList";
import { AnnouncementsPage } from "./components/AnnouncementsPage";
import { CultivatorAvatar } from "./components/CultivatorAvatar";
import { ExpBar } from "./components/ExpBar";
import { FeedbackLayer } from "./components/FeedbackLayer";
import { RealmGallery } from "./components/RealmGallery";
import { RealmStoryDialog } from "./components/RealmStoryDialog";
import { RealmHeader } from "./components/RealmHeader";
import { SavePage } from "./components/SavePage";
import { TabBar } from "./components/TabBar";
import { AchievementsPage } from "./components/AchievementsPage";
import { StatsPage } from "./components/StatsPage";
import { LeaderboardPage } from "./components/LeaderboardPage";
import { TestBanner, TestPanel } from "./components/TestPanel";
import { IS_TEST } from "./config/variant";
import { avatarFor, breakDurationFor } from "./domain/avatar";
import { themeForLevel } from "./domain/theme";
import { detectPromotion, formatRealmPath } from "./domain/realm";
import type { TrainEvent } from "./domain/events";
import { storyForLevel } from "./data/realmStories";
import { totalActiveDays } from "./domain/stats";
import { useBumpKey, useReducedMotion } from "./hooks/useAnimation";
import { useViewportHeight } from "./hooks/useViewportHeight";
import { useTrainer } from "./hooks/useTrainer";
import { useCloudSync } from "./hooks/useCloudSync";
import { loadCloudConfig } from "./domain/cloud/local";
import { useLeaderboard } from "./hooks/useLeaderboard";
import { useStudySettings } from "./hooks/useStudySettings";
import { useDayKey } from "./hooks/useDayKey";
import { dailyPlansForDate, loadStudySettings } from "./domain/studySettings";
import { localDateKey } from "./domain/records";

type MainPage = "cultivate" | "stats" | "rank";
type Page = MainPage | "save" | "quests" | "announcements" | "focus-plans" | "achievements";

const NAV: Array<{ id: MainPage; label: string }> = [
  { id: "cultivate", label: "修炼室" },
  { id: "stats", label: "修行录" },
  { id: "rank", label: "排行榜" },
];

function fastFocusEnabled(): boolean {
  return IS_TEST && (
    new URLSearchParams(window.location.search).get("fastclock") === "1" ||
    localStorage.getItem("fastclock") === "1"
  );
}

export default function App() {
  useViewportHeight();
  useEffect(() => {
    removeRetiredData();
  }, []);
  const trainer = useTrainer();

  const reduced = useReducedMotion();
  const [page, setPage] = useState<Page>("cultivate");
  const mainRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [page]);
  /** 从哪一页进的藏书阁，返回时就回哪一页 */
  const [saveReturn, setSaveReturn] = useState<Page>("cultivate");
  const [questsReturn, setQuestsReturn] = useState<"cultivate" | "focus-plans">("cultivate");
  const [burstKey, bumpBurst] = useBumpKey();
  const [focusOpen, setFocusOpen] = useState(false);
  const [lastFocus, setLastFocus] = useState(loadFocusPreset);
  const [session, setSession] = useState<FocusSession | null>(loadFocusSession);
  const changeSession = useCallback((next: FocusSession | null) => {
    saveFocusSession(next);
    setSession(next);
  }, []);
  const [debug, setDebug] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [storyId, setStoryId] = useState<string | null>(null);
  const [previewFeedback, setPreviewFeedback] = useState<TrainEvent | null>(null);
  useEffect(() => setPreviewFeedback(null), [trainer.lastEvent]);

  const workspaceChanged = useCallback(
    () => changeSession(loadFocusSession()),
    [changeSession],
  );
  const cloud = useCloudSync({
    onWorkspaceChange: workspaceChanged,
    records: trainer.records,
    mutation: trainer.mutation,
    hadLocalSave: trainer.hadLocalSave,
    onApply: trainer.applyRemote,
    onReplaceLocal: trainer.replaceWithRemote,
    notify: trainer.notify,
  });

  const passwordAccount = usePasswordAccount(cloud);
  const syncNeedsLogin = !cloud.state.config || (
    cloud.state.config.kind === "account" && passwordAccount.phase === "needs-login"
  );
  const { verifySession } = passwordAccount;
  const { syncOnOpen } = cloud.actions;
  const accountVaultId = cloud.state.config?.vaultId;
  const foregroundSync = !IS_TEST && page === "cultivate" && !session && !syncNeedsLogin;
  useEffect(() => {
    if (!foregroundSync || !accountVaultId) return;
    const refresh = () => { void syncOnOpen(); };
    const reconnected = () => { void syncOnOpen(true); };
    // Settle before requesting so a rapid page switch can cancel this entry trigger.
    const onEnter = window.setTimeout(refresh, 0);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pageshow", refresh);
    window.addEventListener("online", reconnected);
    return () => {
      window.clearTimeout(onEnter);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pageshow", refresh);
      window.removeEventListener("online", reconnected);
    };
  }, [foregroundSync, accountVaultId, syncOnOpen]);
  useEffect(() => {
    if (page !== "save") return;
    let cancelled = false;
    const config = loadCloudConfig();
    if (config && config.kind !== "account") {
      void syncOnOpen();
    } else {
      void verifySession().then((verified) => {
        if (verified && !cancelled) void syncOnOpen();
      });
    }
    return () => { cancelled = true; };
  }, [page, verifySession, syncOnOpen]);

  const theme = themeForLevel(trainer.level);
  const story = storyForLevel(trainer.level);
  const visual = avatarFor(trainer.level);

  const leaderboard = useLeaderboard({
    exp: trainer.totals.exp,
    realm: formatRealmPath(trainer.level),
    records: trainer.records,
    visible: page === "rank",
  });

  const promotion = trainer.lastEvent?.promotion;
  const breakKind =
    promotion && promotion.kind !== "none" ? promotion.kind : null;
  const breakKey = breakKind ? trainer.lastEvent!.id : null;
  const breakMs = breakKind ? breakDurationFor(breakKind) : 0;
  const absorbMs = trainer.lastEvent?.animMs ?? 1500;
  const { settings } = useStudySettings();
  const today = useDayKey();
  const completedPlans = completedDailyPlanIds(trainer.records);
  const nextPlan = dailyPlansForDate(settings.dailyPlans, today).find(plan => !completedPlans.has(plan.id));
  const lastCategory = settings.categories.find(
    category => category.id === lastFocus?.categoryId && !category.archived,
  );
  const repeatFocus = lastCategory ? lastFocus : null;

  const startFocus = useCallback(
    (label: string, minutes: number, categoryId?: string) => {
      setFocusOpen(false);
      if (session || loadFocusSession()) return;
      changeSession(
        createFocusSession(label, minutes, categoryId, Date.now(), fastFocusEnabled()),
      );
      if (categoryId) {
        const preset = { categoryId, minutes };
        saveFocusPreset(preset);
        setLastFocus(preset);
      }
    },
    [changeSession, session],
  );
  const startDailyPlan = (id: string) => {
    if (session || loadFocusSession() || completedPlans.has(id)) return;
    const now = Date.now();
    const plan = loadStudySettings().dailyPlans?.find(
      entry => entry.id === id && !entry.removed && entry.date === localDateKey(now),
    );
    if (plan) changeSession(createPlannedFocusSession(plan, now, fastFocusEnabled()));
  };
  const startFromHome = () => {
    if (nextPlan) {
      startDailyPlan(nextPlan.id);
      return;
    }
    if (repeatFocus) {
      const category = loadStudySettings().categories.find(
        entry => entry.id === repeatFocus.categoryId && !entry.archived,
      );
      if (category) {
        startFocus(category.name, repeatFocus.minutes, category.id);
        return;
      }
    }
    setFocusOpen(true);
  };
  const quickFocus = Boolean(nextPlan || repeatFocus);
  const homeFocusTitle = nextPlan ? "开始今日计划" : repeatFocus ? "继续上次修炼" : "开始修炼";
  const homeFocusDetail = nextPlan ? `${nextPlan.title} · ${nextPlan.minutes} 分钟` : repeatFocus && lastCategory
    ? `${lastCategory.name} · ${repeatFocus.minutes} 分钟`
    : "每专注 6 秒 · 获得 1 EXP";
  const finishFocus = useCallback(
    (done: FocusSession) => {
      // 先可靠保存完整轮，经验反馈留到休整结束时再展示。
      trainer.settleFocus(done, true);
    },
    [trainer.settleFocus],
  );
  const finishRest = useCallback((done: FocusSession) => {
    // 恢复旧会话或休整中刷新后也能看到反馈；结算仍按sessionId幂等。
    const event = trainer.settleFocus(done,true) ?? trainer.replayFocusFeedback(done);
    setPage("cultivate");
    changeSession(null);
    if (event && event.expGain>0) bumpBurst();
  },[trainer.settleFocus,trainer.replayFocusFeedback,changeSession,bumpBurst]);

  /** 底部标签：单纯切页，不再有“再点一次弹选择页”的行为 */
  const handleNav = useCallback((target: Page) => {
    setPage(target);
  }, []);

  const openSave = useCallback(() => {
    if (page === "save") return;
    setSaveReturn(page);
    setPage("save");
  }, [page]);

  const closeSave = useCallback(() => {
    setPage(saveReturn === "save" ? "cultivate" : saveReturn);
  }, [saveReturn]);

  const returnToFocusSetup = () => {
    setPage("cultivate");
    setFocusOpen(true);
  };
  const activeNav = NAV.findIndex((item) => item.id === page);

  return (
    <div
      className={`app${reduced ? " is-reduced" : ""}`}
      style={
        {
          "--aura": theme.aura,
          "--aura-soft": theme.auraSoft,
          "--aura-glow": theme.glow,
        } as React.CSSProperties
      }
    >
      <div className="app__backdrop" aria-hidden="true" />

      <TestBanner />

      {trainer.notice && (
        <div className="notice" role="alert">
          <span>{trainer.notice}</span>
          <button
            type="button"
            className="notice__close"
            onClick={trainer.dismissNotice}
            aria-label="关闭提示"
          >
            关闭
          </button>
        </div>
      )}

      <main ref={mainRef} className={`app__main${activeNav < 0 ? " app__main--subpage" : ""}${page === "cultivate" && !debug ? " app__main--landscape-home" : ""}`}>
        {page === "cultivate" && (
          <div className="page page--cultivate page--board-english">
            <CornerNav
              mode="entry"
              onEntry={openSave}
              onBack={closeSave}
              onGallery={() => setGalleryOpen(true)}
              onAnnouncements={() => setPage("announcements")}
              onAchievements={() => setPage("achievements")}
              onDebug={
                IS_TEST
                  ? () => {
                      setPage("cultivate");
                      setDebug(true);
                    }
                  : undefined
              }
            />
            <div className="corner-right">
              <button
                type="button"
                className="corner-nav"
                onClick={() => { setQuestsReturn("cultivate"); setPage("quests"); }}
                aria-label="修炼之约"
                title="修炼之约"
              >
                <svg
                  viewBox="0 0 24 24"
                  width="21"
                  height="21"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M6.5 3.5h11v17l-2.2-1.6-2.2 1.6-2.2-1.6-2.2 1.6-2.2-1.6Z" />
                  <path d="M9.5 8h5M9.5 11.5h5M9.5 15h3" />
                </svg>
              </button>
            </div>

            <div className="realm-header-wrap">
              <RealmHeader progress={trainer.progress} flashKey={burstKey} />
            </div>

            {IS_TEST && debug && (
              <DebugBar
                exp={trainer.totals.exp}
                debugExp={trainer.debugExp}
                onAdd={(amount) => Boolean(trainer.addDebugExp(amount))}
                onWithdraw={trainer.withdrawDebugExp}
                onClose={() => setDebug(false)}
              />
            )}

            {IS_TEST && <TestPanel
              records={trainer.records}
              onJump={trainer.jumpTo}
              onReset={() => { trainer.resetAll(); trainer.dismissNotice(); }}
              onDebug={() => setDebug(true)}
              onStory={() => setStoryId(story?.id ?? "current")}
              onPreviewEnergy={() => {
                const exp=trainer.totals.exp;
                setPreviewFeedback({id:`preview_${Date.now()}`,buttonId:'preview-energy',type:'custom',words:25,expGain:250,beforeExp:exp,afterExp:exp,promotion:detectPromotion(exp,exp),animMs:4200,at:Date.now()});
              }}
            />}

            <CultivatorAvatar
              framing="home"
              onOpen={() => setStoryId(story?.id ?? "current")}
              visual={visual}
              theme={theme}
              absorbKey={burstKey}
              absorbMs={absorbMs}
              breakKey={breakKey}
              breakKind={breakKind}
              breakMs={breakMs}
              ascended={trainer.progress.ascended}
              reduced={reduced}
            />

            <div className="home-details">
              {story && (
                <button
                  type="button"
                  className="xy-strip"
                  onClick={() => setStoryId(story.id)}
                  aria-haspopup="dialog"
                  aria-expanded={storyId !== null}
                  aria-label={`${story.range}，${story.title}，展开修炼回忆录`}
                >
                  <span className="xy-strip__line">{story.title}</span>
                  <span className="xy-strip__open" aria-hidden="true">
                    ›
                  </span>
                  <span className="xy-strip__summary">{story.brief}</span>
                </button>
              )}

              <div className="home-progress">
                <ExpBar
                  progress={trainer.progress}
                  pulseKey={burstKey}
                  durationMs={absorbMs}
                  reduced={reduced}
                />

                <div className="home-focus-actions">
                  <button
                    type="button"
                    className={`focus-start${quickFocus ? " focus-start--direct" : ""}`}
                    onClick={startFromHome}
                  >
                    {quickFocus && <span className="focus-start__play" aria-hidden="true">▶</span>}
                    <span className="focus-start__text">
                      <span className="focus-start__main">{homeFocusTitle}</span>
                      <span className="focus-start__sub">{homeFocusDetail}</span>
                    </span>
                  </button>
                  {quickFocus && <button className="focus-start-options" type="button" onClick={() => setFocusOpen(true)}>
                    {nextPlan ? "普通修炼" : "选择其他"}
                  </button>}
                </div>
                <div className="home-today">
                  今日专注 <b>{Math.floor(trainer.totals.todayFocusMinutes)}</b>{" "}
                  分钟
                </div>
                <button type="button" className="account-entry" onClick={openSave}>
                  {passwordAccount.account &&
                  passwordAccount.phase !== "needs-login"
                    ? `修行者 ${passwordAccount.account.username} · 账号与同步`
                    : "登录 / 注册 · 同步修炼进度"}
                </button>
              </div>
            </div>
          </div>
        )}

        {page === "stats" && (
          <StatsPage
            corner={null}
            records={trainer.records}
            totals={trainer.totals}
            progress={trainer.progress}
            streak={trainer.streak}
            activeDays={totalActiveDays(trainer.records)}
            sync={IS_TEST ? undefined : {
              state: cloud.state,
              needsLogin: syncNeedsLogin,
              onSync: syncNeedsLogin ? openSave : () => void cloud.actions.syncNow(),
            }}
          />
        )}

        {page === "rank" && (
          <LeaderboardPage
            corner={null}
            state={leaderboard.state}
            progress={trainer.progress}
            totals={trainer.totals}
            onRefresh={leaderboard.actions.refresh}
            actions={leaderboard.actions}
            onSaveNickname={leaderboard.actions.setNickname}
            onOpenSave={openSave}
          />
        )}

        {page === "quests" && (
          <QuestsPage
            corner={
              <CornerNav
                mode="back"
                onEntry={openSave}
                onBack={() => setPage(questsReturn)}
              />
            }
            records={trainer.records}
            onStartPlan={startDailyPlan}
          />
        )}

        {page === "focus-plans" && (
          <div className="page page--focus-plans">
            <CornerNav mode="back" onEntry={openSave} onBack={returnToFocusSetup} />
            <header className="page-head">
              <h1 className="page-head__title">计划修炼</h1>
              <button type="button" className="study-link" onClick={returnToFocusSetup}>普通修炼</button>
            </header>
            <DailyPlanList
              records={trainer.records}
              onStartPlan={startDailyPlan}
              onManage={() => { setQuestsReturn("focus-plans"); setPage("quests"); }}
            />
          </div>
        )}

        {page === "achievements" && (
          <AchievementsPage records={trainer.records} corner={
            <CornerNav mode="back" onEntry={openSave} onBack={() => setPage("cultivate")} />
          } />
        )}

        {page === "announcements" && (
          <AnnouncementsPage corner={
            <CornerNav mode="back" onEntry={openSave} onBack={() => setPage("cultivate")} />
          } />
        )}

        {page === "save" && (
          <SavePage
            corner={
              <CornerNav mode="back" onEntry={openSave} onBack={closeSave} />
            }
            records={trainer.records}
            onReplace={trainer.replaceRecords}
            onReset={trainer.resetAll}
            snapshots={trainer.snapshots}
            onRestoreSnapshot={trainer.restoreSnapshot}
            cloud={cloud}
            passwordAccount={passwordAccount}
          />
        )}
      </main>

      {activeNav >= 0 && <TabBar
        items={NAV}
        active={activeNav}
        reduced={reduced}
        onChange={(index) => handleNav(NAV[index].id)}
      />}

      <RealmGallery
        open={galleryOpen}
        onClose={() => setGalleryOpen(false)}
        levelIndex={trainer.level.index}
      />
      <RealmStoryDialog
        storyId={storyId}
        currentLevelIndex={trainer.level.index}
        onClose={() => setStoryId(null)}
      />

      <FocusSheet
        open={focusOpen}
        preset={repeatFocus ?? undefined}
        onClose={() => setFocusOpen(false)}
        onStart={startFocus}
        onOpenPlans={() => { setFocusOpen(false); setPage("focus-plans"); }}
      />

      <FocusTimer
        session={session}
        onFinish={finishFocus}
        onChange={changeSession}
        onClose={finishRest}
        onAbandon={(ended) => {
          const event = trainer.settleFocus(ended, false);
          if (event && event.expGain > 0) bumpBurst();
          changeSession(null);
        }}
        visual={visual}
        theme={theme}
        reduced={reduced}
      />

      <FeedbackLayer
        event={session ? null : previewFeedback ?? trainer.lastEvent}
        reduced={reduced}
        visual={visual}
        theme={theme}
        ascended={trainer.progress.ascended}
      />
    </div>
  );
}
