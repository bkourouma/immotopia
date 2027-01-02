import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Alert, Button, ConfigProvider, Drawer, Modal, Result, Skeleton } from 'antd';
import type { TextAreaRef } from 'antd/es/input/TextArea';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ConversationHistory } from '../../components/copilot/ConversationHistory';
import { SavedAnalyses } from '../../components/copilot/SavedAnalyses';
import { AnalysisShares } from '../../components/copilot/AnalysisShares';
import { ShareAnalysisDialog } from '../../components/copilot/ShareAnalysisDialog';
import { ScheduledReports } from '../../components/copilot/ScheduledReports';
import { RentalAlerts } from '../../components/copilot/RentalAlerts';
import { AssistantTasks } from '../../components/copilot/AssistantTasks';
import { CreateAssistantTaskDialog } from '../../components/copilot/CreateAssistantTaskDialog';
import { NotifyColleaguesDialog } from '../../components/copilot/NotifyColleaguesDialog';
import { copilotService, type SavedAnalysis } from '../../services/copilot-service';
import { feedback } from '../../lib/feedback';
import { ArtifactPanel } from '../../components/copilot/artifact/ArtifactPanel';
import type { TableChartView } from '../../utils/copilot-artifact-chart';
import { filenameFromDisposition, saveBlob } from '../../utils/save-blob';
import { sanitizeArtifact } from '../../utils/copilot-artifact';
import { CopilotComposer } from '../../components/copilot/CopilotComposer';
import { CopilotComposerOptions } from '../../components/copilot/CopilotComposerOptions';
import { CopilotThread } from '../../components/copilot/CopilotThread';
import { getCopilotPageContext } from '../../components/copilot/copilot-page-context';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { HelpSectionTitle } from '../../help';
import { useCopilotChat } from '../../hooks/useCopilotChat';
import { useCopilotStatus } from '../../hooks/useCopilotStatus';
import { t } from '../../i18n/t';
import { isAssistantLanguage } from '../../i18n/assistant-language';
import { assistantComponentLocales } from '../../i18n/assistant-component-locales';
import { useAssistantTranslation } from '../../i18n/useAssistantTranslation';
import type { AssistantBriefingItem, CopilotPageContext, CopilotStatus } from '../../types/copilot';
import { AssistantHeader } from './AssistantHeader';
import { AssistantToolbar } from './AssistantToolbar';
import {
  MAX_RESULT_WIDTH,
  MIN_RESULT_WIDTH,
  ResultPaneDivider,
  readResultWidth,
  saveResultWidth
} from './ResultPaneDivider';
import './result-pane.css';
import './assistant-page.css';

/** Colonne de lecture : les messages ne s'étirent pas sur tout un grand écran. */
const READING_WIDTH = 820;

/** Largeur de la colonne des conversations (bureau), voir `.it-assistant-history`. */
const HISTORY_WIDTH = 300;
/** Gouttière et marges autour du panneau de résultats ancré (voir `.it-assistant-results`). */
const RESULTS_GUTTER = 32;

function cycleResultFocus(event: React.KeyboardEvent<HTMLDivElement>) {
  const { currentTarget, target, shiftKey } = event;
  if (event.key !== 'Tab' || !(target instanceof HTMLElement) || !currentTarget.contains(target)) return;
  const controls = Array.from(
    currentTarget.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, summary, [tabindex]')
  ).filter(control => control.tabIndex >= 0 && !control.matches(':disabled') && control.getClientRects().length > 0);
  const first = controls[0];
  const last = controls.at(-1);
  if (!first || !last || target !== (shiftKey ? first : last)) return;
  event.preventDefault();
  (shiftKey ? last : first).focus();
}

/**
 * Hauteur de la page, pour que seul le fil des messages défile. Sur cette page
 * la coquille n'affiche ni son en-tête ni sa barre d'onglets (voir `AppShell`) :
 * reste le bandeau d'accès support, nul hors accès. Sur ordinateur, le contenu
 * garde la marge de la coquille en haut et en bas ; sous 992 px, la page occupe
 * tout l'écran, sans marge.
 */
export function pageHeight(fullBleed: boolean): string {
  const top = '100dvh - var(--impersonation-banner-h, 0px)';
  return fullBleed ? `calc(${top})` : `calc(${top} - var(--page-padding) - var(--page-padding))`;
}

/** Pourquoi l'assistant est indisponible, d'après l'état renvoyé par l'API. */
export function unavailableMessage(
  status: CopilotStatus | null,
  hasTenant: boolean
): { title: string; subTitle: string } {
  if (!hasTenant || status?.reason === 'NOT_FOUND') {
    return {
      title: t("Aucune agence n'est rattachée à cette page."),
      subTitle: t("Choisissez une agence pour utiliser l'assistant.")
    };
  }
  if (status?.reason === 'FORBIDDEN') {
    return {
      title: t("L'assistant n'est pas disponible pour ce compte."),
      subTitle: t("Il est réservé aux collaborateurs d'une agence.")
    };
  }
  return {
    title: t("L'assistant n'est pas activé pour cette agence."),
    subTitle: t("Demandez à un administrateur de l'activer.")
  };
}

const ChatPane: React.FC<{ tenantId: string; status: CopilotStatus; narrow: boolean; dockResults: boolean }> = ({
  tenantId,
  status,
  narrow,
  dockResults
}) => {
  const { language, selected, t } = useAssistantTranslation();
  const [savingLanguage, setSavingLanguage] = useState(false);
  async function changeLanguage(value: string) {
    setSavingLanguage(true);
    try {
      await copilotService.savePreferredLanguage(isAssistantLanguage(value) ? value : null);
    } catch {
      feedback.error(t('La langue de l’assistant n’a pas pu être enregistrée.'));
    } finally {
      setSavingLanguage(false);
    }
  }
  const location = useLocation();
  const { pathname } = location;
  const navigate = useNavigate();
  const dispatchedPrompt = useRef<string>();
  /** Contexte d'écran retenu à l'arrivée depuis le raccourci : consommé par la première question. */
  const launchContext = useRef<CopilotPageContext>();
  const chat = useCopilotChat(tenantId, true);
  const { conversationId, restoreConversation, reset, selectArtifact, artifacts } = chat;
  const [params, setParams] = useSearchParams();
  const activeId = params.get('c');
  const requestedArtifact = params.get('resultat');
  const versionParam = Number(params.get('version'));
  const requestedVersion = Number.isSafeInteger(versionParam) && versionParam > 0 ? versionParam : undefined;
  const sharedId = params.get('partage');
  const reportsOpen = params.get('rapports') === '1';
  const rentalAlertsOpen = params.get('alertes-locatives') === '1';
  const canOpenRentalAlerts = status.tools.some(tool =>
    ['prepare_lease_expiry_alert', 'prepare_declaration_alert', 'prepare_rent_arrears_alert'].includes(tool)
  );
  const taskId = params.get('tache') ?? undefined;
  const tasksOpen = !!taskId || params.get('taches') === '1';
  const [taskDraft, setTaskDraft] = useState<{ analysis?: SavedAnalysis }>();
  const [notificationDraft, setNotificationDraft] = useState<{ analysis?: SavedAnalysis }>();
  function closeRentalAlerts(closeDrawer: boolean) {
    setParams(
      previous => {
        const next = new URLSearchParams(previous);
        for (const key of ['regle', 'jours', 'bien', 'minimum', 'devise']) next.delete(key);
        if (closeDrawer) next.delete('alertes-locatives');
        return next;
      },
      { replace: true }
    );
  }
  const analysisConversation = params.get('fil');
  const analysisArtifact = params.get('analyse');
  const initialAnalysis =
    analysisConversation && analysisArtifact
      ? { conversationId: analysisConversation, artifactId: analysisArtifact }
      : undefined;
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [analysesOpen, setAnalysesOpen] = useState(false);
  const setReportsOpen = (open: boolean) =>
    setParams(previous => {
      const next = new URLSearchParams(previous);
      if (open) next.set('rapports', '1');
      else next.delete('rapports');
      return next;
    });
  const [sharesOpen, setSharesOpen] = useState(false);
  const [sharedConversation, setSharedConversation] = useState<string>();
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const [archivedThread, setArchivedThread] = useState(false);
  const [briefing, setBriefing] = useState<AssistantBriefingItem[]>([]);
  const [showBriefing, setShowBriefing] = useState(false);
  const [deep, setDeep] = useState(false);
  const selectConversation = (id: string | null) => {
    launchContext.current = undefined;
    reset();
    setArchivedThread(false);
    setDraft('');
    setFiles([]);
    setFocus(undefined);
    setHistoryOpen(false);
    setParams(previous => {
      const next = new URLSearchParams(previous);
      if (id) next.set('c', id);
      else next.delete('c');
      next.delete('resultat');
      next.delete('version');
      return next;
    });
  };
  useEffect(() => {
    if (!activeId || activeId === conversationId || !restoreConversation) {
      setLoadingHistory(false);
      return;
    }
    let cancelled = false;
    setLoadingHistory(true);
    void copilotService
      .getConversation(tenantId, activeId)
      .then(conversation => {
        if (cancelled) return;
        restoreConversation(conversation);
        setArchivedThread(conversation.archived);
      })
      .catch(() => {
        if (!cancelled) feedback.error(t('Cette conversation n’est pas disponible.'));
      })
      .finally(() => {
        if (!cancelled) setLoadingHistory(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeId, conversationId, restoreConversation, tenantId]);
  useEffect(() => {
    if (!activeId && conversationId) {
      setParams(
        previous => {
          const next = new URLSearchParams(previous);
          next.set('c', conversationId);
          return next;
        },
        { replace: true }
      );
    }
  }, [activeId, conversationId, setParams]);
  const isNewConversation = !activeId;
  useEffect(() => {
    setBriefing([]);
    setShowBriefing(false);
    if (!isNewConversation) return;
    const controller = new AbortController();
    void copilotService
      .getBriefing(tenantId, controller.signal)
      .then(items => {
        if (!controller.signal.aborted) setBriefing(items);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [isNewConversation, tenantId, language]);
  const { stop } = chat;
  const [draft, setDraft] = useState('');
  const [focus, setFocus] = useState<{ artifactId: string; version: number; title: string }>();
  useEffect(() => setFocus(undefined), [activeId, tenantId]);
  const [files, setFiles] = useState<File[]>([]);
  const inputRef = useRef<TextAreaRef>(null);
  const [regenerating, setRegenerating] = useState(false);
  const regeneration = useRef<AbortController>();
  useEffect(() => {
    setRegenerating(false);
    return () => {
      regeneration.current?.abort();
      regeneration.current = undefined;
    };
  }, [activeId, tenantId]);
  const streaming = regenerating || chat.status === 'streaming';
  const context = getCopilotPageContext(pathname);
  const send = chat.send;
  useEffect(() => {
    const launch = location.state as { prompt?: string; sourcePath?: string } | null;
    if (dispatchedPrompt.current === location.key) return;
    const originOf = (sourcePath?: string) => {
      const origin = sourcePath?.startsWith(`/tenant/${tenantId}/`) ? sourcePath : pathname;
      const [originPath, originQuery] = origin.split('?', 2);
      return getCopilotPageContext(originPath, originQuery);
    };
    if (launch?.prompt) {
      if (activeId) return;
      dispatchedPrompt.current = location.key;
      navigate(pathname, { replace: true, state: null });
      void send(launch.prompt, originOf(launch.sourcePath)).finally(() => setHistoryRefresh(value => value + 1));
      return;
    }
    if (typeof launch?.sourcePath !== 'string') return;
    // Raccourci de l'application : conversation neuve et vide, rien n'est envoyé.
    dispatchedPrompt.current = location.key;
    launchContext.current = originOf(launch.sourcePath);
    reset();
    setArchivedThread(false);
    setDraft('');
    setFiles([]);
    setFocus(undefined);
    const search = new URLSearchParams(location.search);
    for (const key of ['c', 'resultat', 'version']) search.delete(key);
    const query = search.toString();
    navigate({ pathname, search: query ? `?${query}` : '' }, { replace: true, state: null });
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [activeId, location.key, location.search, location.state, navigate, pathname, reset, send, tenantId]);
  const artifactCount = artifacts.length;
  const hasArtifacts = artifactCount > 0;
  const [desktopOpen, setDesktopOpen] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  // Le panneau est remonté à chaque agrandissement ou fermeture : ses graphiques vivent ici.
  const chartViews = useRef(new Map<string, TableChartView>());
  const [savedWidth, setSavedWidth] = useState(readResultWidth);
  const [maxWidth, setMaxWidth] = useState(MAX_RESULT_WIDTH);
  const frameRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLElement>(null);
  const historyRef = useRef<HTMLElement>(null);
  const conversationRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLElement>();
  const desktopFocusFrame = useRef<number>();
  const resultsRef = useRef<HTMLButtonElement>(null);
  const expandRef = useRef<HTMLButtonElement>(null);
  const dockId = useId();
  const width = Math.min(savedWidth, maxWidth);
  useEffect(
    () => () => {
      if (desktopFocusFrame.current !== undefined) cancelAnimationFrame(desktopFocusFrame.current);
    },
    []
  );
  useEffect(() => {
    const locked = expanded || (!dockResults && drawerOpen);
    historyRef.current?.toggleAttribute('inert', locked);
    conversationRef.current?.toggleAttribute('inert', locked);
  }, [dockResults, drawerOpen, expanded]);
  useEffect(() => {
    const frame = frameRef.current;
    if (!dockResults || !frame || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      // La zone de conversation démarre après la colonne des conversations et les marges du panneau.
      const usable = entry.contentRect.width - HISTORY_WIDTH - RESULTS_GUTTER;
      setMaxWidth(Math.max(MIN_RESULT_WIDTH, Math.min(MAX_RESULT_WIDTH, Math.floor(usable * 0.6))));
    });
    observer.observe(frame);
    return () => observer.disconnect();
  }, [dockResults]);
  useEffect(() => {
    if (!dockResults || !hasArtifacts) setExpanded(false);
  }, [dockResults, hasArtifacts]);
  useEffect(() => {
    if (artifactCount > 0) setDesktopOpen(true);
  }, [artifactCount, chat.selectedArtifactId]);
  useEffect(() => {
    if (artifactCount === 0) setDrawerOpen(false);
  }, [artifactCount]);

  const [versionLink, setVersionLink] = useState<{ id: string; version?: number; request: number }>();
  const viewedVersion = useRef<{ id: string; version?: number }>();
  const onViewVersion = useCallback((id: string, version?: number) => {
    viewedVersion.current = { id, version };
  }, []);
  const rememberVersion = () => {
    const view = viewedVersion.current;
    if (view) setVersionLink(previous => ({ ...view, request: previous?.request ?? 0 }));
  };
  const openResults = useCallback(() => {
    const trigger = document.activeElement;
    triggerRef.current = trigger instanceof HTMLElement && trigger !== document.body ? trigger : undefined;
    if (dockResults) {
      if (desktopFocusFrame.current !== undefined) cancelAnimationFrame(desktopFocusFrame.current);
      setDesktopOpen(true);
      desktopFocusFrame.current = requestAnimationFrame(() => {
        desktopFocusFrame.current = undefined;
        dockRef.current?.focus();
      });
    } else setDrawerOpen(true);
  }, [dockResults]);
  const openArtifact = useCallback(
    (id: string, version?: number) => {
      setVersionLink(previous => ({ id, version, request: (previous?.request ?? 0) + 1 }));
      selectArtifact(id);
      openResults();
    },
    [openResults, selectArtifact]
  );
  const openedResultLink = useRef<string>();
  useEffect(() => {
    if (!activeId || !requestedArtifact) {
      openedResultLink.current = undefined;
      return;
    }
    const link = JSON.stringify([activeId, requestedArtifact, requestedVersion]);
    if (openedResultLink.current === link || conversationId !== activeId) return;
    if (!artifacts.some(artifact => artifact.id === requestedArtifact)) return;
    openedResultLink.current = link;
    openArtifact(requestedArtifact, requestedVersion);
  }, [activeId, artifacts, conversationId, openArtifact, requestedArtifact, requestedVersion]);
  const restorePanelFocus = (clear = true) => {
    const trigger = triggerRef.current;
    if (clear) triggerRef.current = undefined;
    if (trigger?.isConnected) trigger.focus();
    else if (resultsRef.current) resultsRef.current.focus();
    else inputRef.current?.focus();
  };
  const focusExpand = () => requestAnimationFrame(() => expandRef.current?.focus());
  const collapse = () => {
    rememberVersion();
    setExpanded(false);
    focusExpand();
  };
  const closePanel = () => {
    if (expanded) {
      collapse();
    } else if (dockResults) {
      if (desktopFocusFrame.current !== undefined) cancelAnimationFrame(desktopFocusFrame.current);
      setDesktopOpen(false);
      desktopFocusFrame.current = requestAnimationFrame(() => {
        desktopFocusFrame.current = undefined;
        restorePanelFocus();
      });
    } else {
      setDrawerOpen(false);
      requestAnimationFrame(() => restorePanelFocus(false));
    }
  };
  const readVersion = useCallback(
    async (artifactId: string, version?: number) => {
      if (!conversationId) throw new Error(t('Cette version est indisponible.'));
      const result = await copilotService.getArtifactVersion(tenantId, conversationId, artifactId, version);
      const artifact = sanitizeArtifact(result.artifact);
      if (!artifact || artifact.id !== artifactId) throw new Error(t('Cette version est indisponible.'));
      return { ...result, artifact };
    },
    [conversationId, tenantId]
  );
  const panel = (
    <ArtifactPanel
      requireServerForData
      chartViews={chartViews.current}
      key={`${conversationId ?? ''}:${versionLink?.request ?? 0}`}
      initialVersion={versionLink?.id === chat.selectedArtifactId ? versionLink?.version : undefined}
      onReadVersion={conversationId && !streaming ? readVersion : undefined}
      artifacts={chat.artifacts}
      selectedId={chat.selectedArtifactId}
      onSelect={chat.selectArtifact}
      onClose={closePanel}
      onExpand={
        dockResults && !expanded
          ? () => {
              rememberVersion();
              setExpanded(true);
            }
          : undefined
      }
      expandButtonRef={expandRef}
      onViewVersion={onViewVersion}
      onSaveAnalysis={
        conversationId && !streaming
          ? async artifactId => {
              await copilotService.saveAnalysis(tenantId, { conversationId, artifactId });
              feedback.success(t('Analyse enregistrée.'));
            }
          : undefined
      }
      onFollowUp={
        conversationId && !streaming && !archivedThread
          ? (artifact, version) => {
              setFocus({ artifactId: artifact.id, version, title: artifact.title });
              setDraft(previous => previous || t('Explique les points importants de ce résultat.'));
              setExpanded(false);
              setDesktopOpen(false);
              setDrawerOpen(false);
              triggerRef.current = undefined;
              requestAnimationFrame(() => inputRef.current?.focus());
            }
          : undefined
      }
      onShowMore={
        conversationId && !streaming && !loadingHistory && !archivedThread && (!activeId || activeId === conversationId)
          ? (artifact, from) => {
              // Même effet que l'écrire, sans toucher au brouillon ni aux fichiers en attente.
              const text = t('Affiche la suite de « {{title}} » à partir de la ligne {{from}}.', {
                title: artifact.title,
                from
              });
              setExpanded(false);
              setDrawerOpen(false);
              void chat.send(text, launchContext.current ?? context, deep).finally(() => {
                setHistoryRefresh(value => value + 1);
              });
            }
          : undefined
      }
      onRefresh={
        conversationId && !streaming && chat.replaceArtifact
          ? async (artifactId, expectedVersion = 1) => {
              const artifact = sanitizeArtifact(
                (await copilotService.updateArtifactVersion(tenantId, conversationId, artifactId, { expectedVersion }))
                  .artifact
              );
              if (!artifact || artifact.id !== artifactId)
                throw new Error(t('Cette analyse ne peut pas être recalculée.'));
              chat.replaceArtifact?.(artifact, conversationId);
            }
          : undefined
      }
      onRewriteSection={
        conversationId && !streaming && !archivedThread
          ? (artifactId, change) => copilotService.rewriteArtifactSection(tenantId, conversationId, artifactId, change)
          : undefined
      }
      onEditVersion={
        conversationId && !streaming && chat.replaceArtifact
          ? async (artifactId, change) => {
              const result = await copilotService.updateArtifactVersion(tenantId, conversationId, artifactId, change);
              const artifact = sanitizeArtifact(result.artifact);
              if (!artifact || artifact.id !== artifactId) throw new Error(t('Cette version est indisponible.'));
              chat.replaceArtifact?.(artifact, conversationId);
            }
          : undefined
      }
      onDownloadFile={
        conversationId && !streaming
          ? async (artifactId, format, version) => {
              const file = await copilotService.downloadArtifact(tenantId, conversationId, artifactId, format, version);
              saveBlob(file.data, filenameFromDisposition(file.headers['content-disposition'], `ImmoTopia.${format}`));
            }
          : undefined
      }
    />
  );

  // Quitter la page arrête le flux en cours.
  useEffect(() => () => stop(), [stop]);
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.altKey || event.key.toLowerCase() !== 'n' || event.isComposing) return;
      event.preventDefault();
      reset();
      setArchivedThread(false);
      setDraft('');
      setFiles([]);
      setFocus(undefined);
      navigate(pathname);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate, pathname, reset]);

  const lastQuestion = [...chat.messages].reverse().find(message => message.role === 'user');
  const canRegenerate =
    conversationId &&
    activeId === conversationId &&
    !archivedThread &&
    !loadingHistory &&
    !streaming &&
    lastQuestion &&
    chat.messages.at(-1)?.role === 'assistant';

  async function regenerate() {
    if (!canRegenerate || !conversationId || !lastQuestion || !restoreConversation || regeneration.current) return;
    const controller = new AbortController();
    regeneration.current = controller;
    setRegenerating(true);
    try {
      let succeeded = false;
      await copilotService.streamChat(
        tenantId,
        {
          conversationId,
          regenerateTurnId: lastQuestion.id,
          messages: [{ role: 'user', content: lastQuestion.text }],
          deep
        },
        {
          signal: controller.signal,
          onEvent: event => {
            if (event.type === 'done') succeeded = event.reason === 'end_turn';
          }
        }
      );
      if (!succeeded) throw new Error();
      const updated = await copilotService.getConversation(tenantId, conversationId);
      if (regeneration.current === controller) restoreConversation(updated);
    } catch {
      if (!controller.signal.aborted) feedback.error(t('La réponse n’a pas pu être régénérée.'));
    } finally {
      if (regeneration.current === controller) {
        regeneration.current = undefined;
        setRegenerating(false);
      }
    }
  }

  const submit = (text: string) => {
    const value = text.trim() || (files.length ? t('Analyse les fichiers joints.') : '');
    if (!value || streaming || loadingHistory || archivedThread || (activeId && activeId !== conversationId)) return;
    const pageContext = launchContext.current ?? context;
    launchContext.current = undefined;
    setDraft('');
    setFiles([]);
    setFocus(undefined);
    const request = focus
      ? chat.send(value, pageContext, deep, files, { artifactId: focus.artifactId, version: focus.version })
      : files.length
        ? chat.send(value, pageContext, deep, files)
        : chat.send(value, pageContext, deep);
    void request.finally(() => {
      setHistoryRefresh(value => value + 1);
    });
  };

  const history = (
    <ConversationHistory
      tenantId={tenantId}
      activeId={activeId}
      disabled={streaming}
      refresh={historyRefresh}
      onSelect={selectConversation}
      onNew={() => selectConversation(null)}
      newDisabled={(chat.messages.length === 0 && !activeId) || streaming}
      onArchive={(id, archived) => {
        if (id === activeId) setArchivedThread(archived);
      }}
    />
  );

  const direction = language === 'ar' ? 'rtl' : 'ltr';
  return (
    <div
      ref={frameRef}
      className={`it-assistant-page${narrow ? ' it-assistant-page--narrow' : ''}`}
      dir={direction}
      lang={language}
      style={
        { height: pageHeight(narrow), '--it-assistant-reading-width': `${READING_WIDTH}px` } as React.CSSProperties
      }
    >
      <AssistantHeader backTo="/dashboard" />
      <div className="it-assistant-body">
        {sharedConversation && (
          <ShareAnalysisDialog
            tenantId={tenantId}
            reference={{ conversationId: sharedConversation }}
            onClose={() => setSharedConversation(undefined)}
          />
        )}
        {(analysesOpen || initialAnalysis) && (
          <SavedAnalyses
            key={analysisArtifact ?? ''}
            tenantId={tenantId}
            agencyTimeZone={status.agencyTimeZone}
            initialAnalysis={initialAnalysis}
            onCreateTask={analysis => setTaskDraft({ analysis })}
            onNotify={analysis => setNotificationDraft({ analysis })}
            onReportCreated={() => {
              setAnalysesOpen(false);
              setParams(previous => {
                const next = new URLSearchParams(previous);
                next.delete('fil');
                next.delete('analyse');
                next.set('rapports', '1');
                return next;
              });
            }}
            onClose={() => {
              setAnalysesOpen(false);
              if (initialAnalysis)
                setParams(
                  previous => {
                    const next = new URLSearchParams(previous);
                    next.delete('fil');
                    next.delete('analyse');
                    return next;
                  },
                  { replace: true }
                );
            }}
          />
        )}
        {reportsOpen && <ScheduledReports tenantId={tenantId} onClose={() => setReportsOpen(false)} />}
        {rentalAlertsOpen && (
          <RentalAlerts
            tenantId={tenantId}
            tools={status.tools}
            params={params}
            onClose={() => closeRentalAlerts(true)}
            onDraftClosed={() => closeRentalAlerts(false)}
          />
        )}
        {notificationDraft && (
          <NotifyColleaguesDialog
            tenantId={tenantId}
            analysis={notificationDraft.analysis}
            onClose={() => setNotificationDraft(undefined)}
          />
        )}
        {tasksOpen && (
          <AssistantTasks
            key={taskId ?? ''}
            tenantId={tenantId}
            focus={taskId}
            onCreate={() => setTaskDraft({})}
            onClose={() =>
              setParams(previous => {
                const next = new URLSearchParams(previous);
                next.delete('taches');
                next.delete('tache');
                return next;
              })
            }
          />
        )}
        {taskDraft && (
          <CreateAssistantTaskDialog
            tenantId={tenantId}
            analysis={taskDraft.analysis}
            onClose={() => setTaskDraft(undefined)}
            onCreated={id => {
              setTaskDraft(undefined);
              setAnalysesOpen(false);
              setParams(previous => {
                const next = new URLSearchParams(previous);
                next.delete('fil');
                next.delete('analyse');
                next.delete('taches');
                next.set('tache', id);
                return next;
              });
            }}
          />
        )}
        {(sharesOpen || sharedId) && (
          <AnalysisShares
            key={sharedId ?? ''}
            tenantId={tenantId}
            initialShareId={sharedId ?? undefined}
            onClose={() => {
              setSharesOpen(false);
              if (sharedId)
                setParams(
                  previous => {
                    const next = new URLSearchParams(previous);
                    next.delete('partage');
                    return next;
                  },
                  { replace: true }
                );
            }}
          />
        )}
        {!narrow ? (
          <nav ref={historyRef} className="it-assistant-history" aria-label={t('Historique des conversations')}>
            {history}
          </nav>
        ) : (
          <Drawer
            title={t('Historique des conversations')}
            placement={direction === 'rtl' ? 'right' : 'left'}
            open={historyOpen}
            onClose={() => setHistoryOpen(false)}
          >
            {history}
          </Drawer>
        )}
        <section ref={conversationRef} className="it-assistant-conversation" aria-label={t('Conversation')}>
          <AssistantToolbar
            title={<HelpSectionTitle title={t('Assistant')} helpId="communication.assistant.conversation" />}
            languageValue={selected ?? ''}
            onLanguageChange={value => void changeLanguage(value)}
            languageDisabled={streaming || savingLanguage}
            onOpenAnalyses={() => setAnalysesOpen(true)}
            onOpenReports={() => setReportsOpen(true)}
            onOpenTasks={() =>
              setParams(previous => {
                const next = new URLSearchParams(previous);
                next.set('taches', '1');
                return next;
              })
            }
            onOpenShares={() => setSharesOpen(true)}
            onOpenRentalAlerts={() =>
              setParams(previous => {
                const next = new URLSearchParams(previous);
                next.set('alertes-locatives', '1');
                return next;
              })
            }
            onOpenNotify={() => setNotificationDraft({})}
            onShareConversation={() => {
              if (conversationId) setSharedConversation(conversationId);
            }}
            canOpenRentalAlerts={canOpenRentalAlerts}
            canShareConversation={Boolean(conversationId && activeId === conversationId && !streaming)}
            showHistoryButton={narrow}
            onOpenHistory={() => setHistoryOpen(true)}
            hasResults={hasArtifacts}
            showResults={hasArtifacts && (!dockResults || !desktopOpen)}
            resultsCount={artifactCount}
            resultsRef={resultsRef}
            onOpenResults={openResults}
          />
          {!activeId && chat.messages.length === 0 && briefing.length > 0 && (
            <div className="it-assistant-briefing-wrap">
              <section className="it-assistant-briefing it-assistant-reading" aria-label={t('Briefing du jour')}>
                <h3 className="it-assistant-briefing-title">{t('Briefing du jour')}</h3>
                <ul className="it-assistant-briefing-list">
                  {briefing.slice(0, showBriefing ? briefing.length : 6).map(task => (
                    <li key={task.id} className="it-assistant-briefing-item">
                      <Link to={task.href}>{task.title}</Link>
                      <span className="it-assistant-briefing-desc">{task.description}</span>
                    </li>
                  ))}
                </ul>
                {briefing.length > 6 && (
                  <Button type="link" aria-expanded={showBriefing} onClick={() => setShowBriefing(value => !value)}>
                    {showBriefing ? t('Voir moins') : t('Voir tout')}
                  </Button>
                )}
              </section>
            </div>
          )}
          <CopilotThread
            chat={chat}
            tenantId={tenantId}
            status={status}
            pathname={pathname}
            onSuggestion={submit}
            maxWidth={READING_WIDTH}
            onOpenArtifact={openArtifact}
          />
          <div className="it-assistant-footer">
            <div className="it-assistant-reading">
              {loadingHistory ? (
                <Skeleton active paragraph={false} />
              ) : archivedThread ? (
                <Alert type="info" showIcon banner message={t('Cette conversation est archivée.')} />
              ) : (
                <>
                  <CopilotComposerOptions
                    deep={deep}
                    onDeepChange={setDeep}
                    disabled={streaming}
                    canRegenerate={Boolean(canRegenerate)}
                    regenerating={regenerating}
                    onRegenerate={() => void regenerate()}
                    focus={focus ? { title: focus.title } : undefined}
                    onClearFocus={() => setFocus(undefined)}
                  />
                  <CopilotComposer
                    key={activeId ?? 'new'}
                    autoFocus
                    transcribe={
                      status.transcription
                        ? (audio, signal, durationSeconds) =>
                            copilotService.transcribe(tenantId, audio, signal, durationSeconds)
                        : undefined
                    }
                    inputRef={inputRef}
                    value={draft}
                    onChange={setDraft}
                    files={files}
                    onFilesChange={setFiles}
                    onSubmit={submit}
                    onStop={() => {
                      if (regeneration.current) regeneration.current.abort();
                      else stop();
                    }}
                    streaming={streaming}
                    maxChars={status.limits.maxMessageChars || undefined}
                  />
                </>
              )}
            </div>
          </div>
        </section>
        {dockResults && desktopOpen && hasArtifacts && !expanded && (
          <aside
            ref={dockRef}
            id={dockId}
            tabIndex={-1}
            aria-label={t('Résultats et documents')}
            className="it-assistant-results"
            style={{ flex: `0 0 ${width}px` }}
          >
            <ResultPaneDivider
              label={t('Redimensionner le panneau de résultats')}
              width={width}
              maximum={maxWidth}
              rtl={direction === 'rtl'}
              controls={dockId}
              onResize={value => {
                setSavedWidth(value);
                saveResultWidth(value);
              }}
            />
            {panel}
          </aside>
        )}
      </div>
      {dockResults && (
        <Modal
          open={expanded}
          title={t('Résultats et documents')}
          onCancel={collapse}
          afterOpenChange={open => {
            if (!open) focusExpand();
          }}
          focusable={{ trap: true, focusTriggerAfterClose: false }}
          footer={null}
          closable={false}
          width="calc(100vw - 32px)"
          style={{ top: 16 }}
          styles={{ wrapper: { position: 'fixed' }, body: { height: 'calc(100dvh - 116px)' } }}
          destroyOnHidden
        >
          {expanded && (
            <div onKeyDown={cycleResultFocus} style={{ height: '100%' }}>
              {panel}
            </div>
          )}
        </Modal>
      )}
      {!dockResults && (
        <Drawer
          open={drawerOpen}
          onClose={closePanel}
          afterOpenChange={open => {
            if (!open && triggerRef.current) requestAnimationFrame(() => restorePanelFocus());
          }}
          title={t('Résultats et documents')}
          placement={direction === 'rtl' ? 'left' : 'right'}
          size={narrow ? '100%' : 'min(720px, 100%)'}
          focusable={{ trap: true, focusTriggerAfterClose: false }}
          destroyOnHidden
        >
          {panel}
        </Drawer>
      )}
    </div>
  );
};

/**
 * Page de chat plein écran d'ImmoCopilot (`/tenant/:tenantId/assistant`).
 * Même conversation que le tiroir, mais fil en haut, saisie fixée en bas et
 * panneau d'artefacts à droite (tiroir plein écran sous 992 px).
 */
const AssistantPage: React.FC = () => {
  const { tenantId } = useParams<{ tenantId: string }>();
  const { isDesktop, screens } = useBreakpoint();
  const status = useCopilotStatus(tenantId);
  const { language } = useAssistantTranslation();

  if (!tenantId) return <Result status="info" {...unavailableMessage(null, false)} />;
  if (!status) return <Skeleton active aria-label={t("Chargement de l'écran")} />;
  if (!status.enabled) return <Result status="info" {...unavailableMessage(status, true)} />;
  return (
    <ConfigProvider direction={language === 'ar' ? 'rtl' : 'ltr'} locale={assistantComponentLocales[language]}>
      <ChatPane
        key={tenantId}
        tenantId={tenantId}
        status={status}
        narrow={!isDesktop}
        dockResults={Boolean(screens.xl)}
      />
    </ConfigProvider>
  );
};

export default AssistantPage;
