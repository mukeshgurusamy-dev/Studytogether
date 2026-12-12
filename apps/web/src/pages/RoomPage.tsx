import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowUpRight,
  Bell,
  BellOff,
  Bookmark,
  BrainCircuit,
  CheckCircle2,
  Download,
  Eraser,
  Eye,
  EyeOff,
  FileText,
  Hand,
  Headphones,
  HelpCircle,
  Highlighter,
  Image as ImageIcon,
  KeyRound,
  LayoutGrid,
  Lock,
  LogOut,
  MessageSquare,
  Mic,
  MicOff,
  Monitor,
  Moon,
  MoreHorizontal,
  MousePointer2,
  PenTool,
  Plus,
  Radio,
  Redo2,
  Sparkles,
  Square,
  StickyNote,
  Sun,
  ThumbsUp,
  Timer,
  Type,
  Undo2,
  Upload,
  Users,
  Video as VideoIcon,
  X,
} from 'lucide-react';
import { ROOM_LIMITS, type PanelConfig } from '@studytogether/shared';
import AttachmentPreview from '../components/AttachmentPreview';
import ConceptPollPanel, { type ConceptPollItem } from '../components/ConceptPollPanel';
import CreatorInviteCard from '../components/CreatorInviteCard';
import FocusPomodoroBar, { formatTimerClock, type SyncedTimerState } from '../components/FocusPomodoroBar';
import NotificationToasts, { playNotificationChime, type RoomToast } from '../components/NotificationToasts';
import PanelGrid from '../components/PanelGrid';
import RichMathText from '../components/RichMathText';
import { focusAudio, type FocusNoiseKind } from '../lib/focus-audio';
import type { RemoteCursorState } from '../engine/CursorOverlay';
import {
  clearEphemeralLiveDraw,
  resetEphemeralPresence,
  upsertEphemeralCursor,
  upsertEphemeralLiveDraw,
} from '../engine/live-presence';
import { createScreenShareWithMixedAudio, SessionRecorder } from '../engine/recorder';
import ScreenShareSurface from '../engine/ScreenShareSurface';
import UniversalFileSurface from '../engine/UniversalFileSurface';
import VideoSurface from '../engine/VideoSurface';
import { useSmoothScrollSync } from '../hooks/useSmoothScrollSync';
import {
  deletePrivateFile,
  enqueuePendingDraft,
  getBookmarksForRoom,
  getPendingDrafts,
  getPrivateFilesForRoom,
  getPrivateNotesForRoom,
  removePendingDraft,
  saveBookmark,
  saveFlashcard,
  savePrivateFile,
  savePrivateNote,
  type BookmarkRecord,
  type PrivateFileRecord,
} from '../lib/offline-db';
import { useRoomStore } from '../store/useRoomStore';

export default function RoomPage() {
  const { roomId = '' } = useParams();
  const navigate = useNavigate();
  const wsRef = useRef<WebSocket | null>(null);
  const mainScrollRef = useRef<HTMLElement>(null);

  const store = useRoomStore();
  const [drawerTab, setDrawerTab] = useState<'qa' | 'participants' | 'notes' | null>(() =>
    typeof window !== 'undefined' && window.innerWidth >= 768 ? 'qa' : null
  );
  const drawerTabRef = useRef(drawerTab);
  drawerTabRef.current = drawerTab;
  const [toasts, setToasts] = useState<RoomToast[]>([]);
  const [unreadQaCount, setUnreadQaCount] = useState(0);
  const [notifMuted, setNotifMuted] = useState(false);
  const notifMutedRef = useRef(notifMuted);
  notifMutedRef.current = notifMuted;
  const myQuestionTempIdsRef = useRef<Set<string>>(new Set());

  const pushToast = useCallback(
    (
      toast: Omit<RoomToast, 'id' | 'createdAt'>,
      chimePriority: 'normal' | 'high' = 'normal'
    ) => {
      const id = crypto.randomUUID();
      setToasts((prev) => [{ ...toast, id, createdAt: Date.now() }, ...prev].slice(0, 3));
      if (!notifMutedRef.current) {
        playNotificationChime(chimePriority);
      }
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 6000);
    },
    []
  );

  useEffect(() => {
    if (drawerTab === 'qa') {
      setUnreadQaCount(0);
    }
  }, [drawerTab]);
  const [qaFilter, setQaFilter] = useState<'unanswered' | 'supported' | 'mine'>('unanswered');
  const [questionBody, setQuestionBody] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [pendingPin, setPendingPin] = useState<{ x: number; y: number } | null>(null);
  const [pendingAttachmentKey, setPendingAttachmentKey] = useState<string | null>(null);
  const [replyTarget, setReplyTarget] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [replyAttachmentKey, setReplyAttachmentKey] = useState<string | null>(null);
  const [myNoteText, setMyNoteText] = useState('');
  const [privateNotesMap, setPrivateNotesMap] = useState<Record<string, string>>({});
  const [noteStatus, setNoteStatus] = useState<'Saved on this device' | 'Saving...'>('Saved on this device');
  const [savedCardIds, setSavedCardIds] = useState<Set<string>>(() => new Set());
  const [bookmarks, setBookmarks] = useState<BookmarkRecord[]>([]);
  const [polls, setPolls] = useState<ConceptPollItem[]>([]);
  const [privateFiles, setPrivateFiles] = useState<PrivateFileRecord[]>([]);
  const [openPrivateFile, setOpenPrivateFile] = useState<{
    file: PrivateFileRecord;
    objectUrl: string;
  } | null>(null);
  const openPrivateFileRef = useRef(openPrivateFile);
  openPrivateFileRef.current = openPrivateFile;
  const [remoteCursors, setRemoteCursors] = useState<Record<string, RemoteCursorState>>({});
  const [editRequest, setEditRequest] = useState<{ participantId: string; displayName: string } | null>(null);
  const [templateRequest, setTemplateRequest] = useState<{
    requesterId: string;
    requesterName: string;
    template: 'blank' | 'dot' | 'grid' | 'ruled' | 'cornell';
  } | null>(null);
  const [speakingQueue, setSpeakingQueue] = useState<Array<{ participantId: string; displayName: string; skipped: boolean }>>([]);
  const [autoAdmit, setAutoAdmit] = useState(false);
  const [lowDataMode, setLowDataMode] = useState(false);
  const [confusionHeatmap, setConfusionHeatmap] = useState<Record<string, number>>({});
  const [liveCaption, setLiveCaption] = useState<string | null>(null);
  const [captionsEnabled, setCaptionsEnabled] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const speechRef = useRef<any>(null);
  const [flagCounts, setFlagCounts] = useState<Record<string, number>>({});
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [showHostMenu, setShowHostMenu] = useState(false);
  const [showTimerMenu, setShowTimerMenu] = useState(false);
  const [showInviteMenu, setShowInviteMenu] = useState(false);
  const [roomTitle, setRoomTitle] = useState('');
  const [roomPasscode, setRoomPasscode] = useState('');
  const [focusNoise, setFocusNoise] = useState<FocusNoiseKind>('off');
  const [timerState, setTimerState] = useState<SyncedTimerState>({
    mode: 'focus',
    running: false,
    remainingSec: 25 * 60,
    durationSec: 25 * 60,
    updatedAt: Date.now(),
  });
  const [displayRemainingSec, setDisplayRemainingSec] = useState(25 * 60);
  const timerDoneChimeRef = useRef(false);
  const [focusedPanelId, setFocusedPanelId] = useState<string | null>(null);
  const supportsScreenShare =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && 'getDisplayMedia' in navigator.mediaDevices);
  const isIosNonStandalone =
    typeof window !== 'undefined' &&
    /iphone|ipad|ipod/i.test(window.navigator.userAgent) &&
    !window.matchMedia('(display-mode: standalone)').matches;
  const [pendingVideoTs, setPendingVideoTs] = useState<number | null>(null);
  const [videoSyncMap, setVideoSyncMap] = useState<Record<string, { isPlaying: boolean; currentTime: number }>>({});
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  screenStreamRef.current = screenStream;
  const sendOfferToViewerRef = useRef<(viewerId: string, stream: MediaStream) => Promise<void>>(
    async () => {}
  );
  const [isScreenShareActive, setIsScreenShareActive] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [slowDownCount, setSlowDownCount] = useState(0);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const voicePeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const [voiceJoined, setVoiceJoined] = useState(false);
  const [micMuted, setMicMuted] = useState(true);
  const [remoteAudioStreams, setRemoteAudioStreams] = useState<Record<string, MediaStream>>({});
  const recorderRef = useRef<SessionRecorder | null>(null);
  const screenCleanupRef = useRef<(() => void) | null>(null);
  const lastSeenSeqRef = useRef<number>(0);
  const wasDisconnectedRef = useRef<boolean>(false);

  const isCreator = store.me?.role === 'creator';
  const canEdit = Boolean(store.me?.can_edit);
  const activeDoc =
    store.documents.find((d) => d.id === store.activeDocId) ??
    store.documents[0] ?? {
      id: 'wb-default',
      kind: 'whiteboard' as const,
      slot_index: 1,
      version: 1,
      title: 'Shared Whiteboard',
      r2_key: null,
      page_count: 1,
      is_active: 1,
    };

  const sendWs = useCallback((payload: unknown) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  useEffect(() => {
    let closedByUser = false;
    let reconnectTimer: number | undefined;

    const connect = () => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws/rooms/${roomId}`);
      wsRef.current = ws;

      ws.onopen = async () => {
        useRoomStore.getState().setConnectionState('saved');
        const drafts = await getPendingDrafts(roomId);
        for (const d of drafts) {
          if (d.kind === 'question' && d.id !== undefined) {
            ws.send(d.payloadJson);
            await removePendingDraft(d.id);
          }
        }
      };

      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data);
        const s = useRoomStore.getState();
        switch (msg.type) {
          case 'ROOM_STATE': {
            if (wasDisconnectedRef.current) {
              const prevSeq = lastSeenSeqRef.current;
              const newOps = (msg.state.operations ?? []).filter((o: any) => o.seq > prevSeq).length;
              const newQs = (msg.state.questions ?? []).filter((q: any) => q.seq > prevSeq).length;
              if (newOps > 0 || newQs > 0) {
                s.setBannerNotice(
                  `What you missed while offline: ${newOps} new annotation(s) and ${newQs} new question(s).`
                );
              }
              wasDisconnectedRef.current = false;
            }
            s.hydrateRoomState(msg.state);
            if (typeof msg.state.title === 'string') {
              setRoomTitle(msg.state.title);
            }
            if (typeof msg.state.passcode === 'string') {
              setRoomPasscode(msg.state.passcode);
            }
            setIsScreenShareActive(Boolean(msg.state.screenShare?.active));
            if (msg.state.timer) {
              setTimerState(msg.state.timer);
            }
            if (Array.isArray(msg.state.polls)) {
              setPolls(msg.state.polls);
            }
            const maxOp = (msg.state.operations ?? []).reduce((m: number, o: any) => Math.max(m, o.seq), 0);
            const maxQ = (msg.state.questions ?? []).reduce((m: number, q: any) => Math.max(m, q.seq), 0);
            lastSeenSeqRef.current = Math.max(lastSeenSeqRef.current, maxOp, maxQ);
            break;
          }
          case 'PARTICIPANT_WAITING':
            s.addWaitingParticipant(msg.participant);
            pushToast(
              {
                kind: 'waiting',
                title: `${msg.participant.displayName} wants to join`,
                body: 'Waiting in the lobby for admission.',
                actionTab: 'participants',
              },
              'normal'
            );
            break;
          case 'PARTICIPANTS_UPDATED':
            s.setParticipants(msg.participants);
            if (s.me?.role === 'creator' && screenStreamRef.current) {
              const activeStream = screenStreamRef.current;
              for (const p of msg.participants ?? []) {
                if (
                  p.status === 'admitted' &&
                  p.id !== s.me.id &&
                  !peersRef.current.has(p.id)
                ) {
                  void sendOfferToViewerRef.current(p.id, activeStream);
                }
              }
            }
            break;
          case 'PERMISSION_CHANGED':
            s.updatePermission(msg.participantId, msg.canEdit);
            break;
          case 'OP_BROADCAST':
            lastSeenSeqRef.current = Math.max(lastSeenSeqRef.current, msg.op.seq ?? 0);
            s.addOperation(msg.op);
            break;
          case 'OP_UNDONE':
            s.markOpUndone(msg.opId);
            break;
          case 'OP_REDONE':
            lastSeenSeqRef.current = Math.max(lastSeenSeqRef.current, msg.op.seq ?? 0);
            s.addOperation(msg.op);
            break;
          case 'OP_MOVED':
            s.updateOperationPayload(msg.opId, msg.payload);
            break;
          case 'CURSOR_BROADCAST':
            upsertEphemeralCursor({
              participantId: msg.participantId,
              displayName: msg.displayName,
              docId: msg.docId,
              page: msg.page,
              x: msg.x,
              y: msg.y,
              isLaser: Boolean(msg.isLaser),
              updatedAt: Date.now(),
            });
            break;
          case 'LIVE_DRAW_BROADCAST':
            if (msg.kind === 'clear') {
              clearEphemeralLiveDraw(msg.participantId);
            } else {
              upsertEphemeralLiveDraw({
                participantId: msg.participantId,
                docId: msg.docId,
                docVersion: msg.docVersion,
                page: msg.page,
                kind: msg.kind,
                payload: msg.payload,
                updatedAt: Date.now(),
              });
            }
            break;
          case 'DOCUMENT_ADDED': {
            const newDoc = {
              ...msg.document,
              slot_index: msg.document.slotIndex,
              r2_key: msg.document.r2Key,
              page_count: msg.document.pageCount,
            };
            s.addDocument(newDoc);
            const isSource = msg.actorId && msg.actorId === s.me?.id;
            // Only auto-focus if the uploader is me, OR if the creator uploaded and I'm following.
            // Never hijack the creator's view when an editor drops a new file!
            if (isSource) {
              s.setActiveView(newDoc.id, 1);
              if (s.me?.role === 'creator') {
                s.applyPresenterNavigate(newDoc.id, 1);
              }
            } else if (msg.actorRole === 'creator') {
              s.applyPresenterNavigate(newDoc.id, 1);
            }
            if (!isSource) {
              pushToast(
                {
                  kind: 'info',
                  title: `${msg.actorName || 'Member'} added ${newDoc.title}`,
                  body: 'Available now in Class Materials.',
                },
                'normal'
              );
            }
            break;
          }
          case 'DOCUMENT_DELETED': {
            s.removeDocument(msg.docId);
            const isSource = msg.actorId && msg.actorId === s.me?.id;
            if (!isSource) {
              pushToast(
                {
                  kind: 'info',
                  title: `${msg.actorName || 'Member'} dropped ${msg.docTitle || 'a file'}`,
                  body: 'Removed from Class Materials.',
                },
                'normal'
              );
            }
            break;
          }
          case 'DOC_CONTENT_UPDATED': {
            s.setDocEdit(msg.docId, msg.edit);
            break;
          }
          case 'DOC_COLLAB_UPDATED': {
            s.setDocCollab(msg.docId, msg.collab);
            break;
          }
          case 'PRESENTER_NAVIGATED':
            s.applyPresenterNavigate(msg.presenter.docId, msg.presenter.page);
            break;
          case 'PRESENTER_SCROLLED':
            s.setPresenterScroll(msg.panelId, {
              docId: msg.docId,
              scrollRatioY: msg.scrollRatioY,
              scrollRatioX: msg.scrollRatioX,
              zoom:
                typeof msg.zoom === 'number'
                  ? msg.zoom
                  : s.presenterScrolls[msg.panelId]?.docId === msg.docId
                  ? s.presenterScrolls[msg.panelId]?.zoom
                  : undefined,
              updatedAt: Date.now(),
            });
            break;
          case 'LAYOUT_UPDATED':
            s.applyPresenterLayout(msg.layout);
            break;
          case 'BOARD_TEMPLATE_UPDATED':
            s.setBoardTemplate(msg.template);
            break;
          case 'BOARD_TEMPLATE_REQUESTED':
            setTemplateRequest({
              requesterId: msg.requesterId,
              requesterName: msg.requesterName,
              template: msg.template,
            });
            pushToast(
              {
                kind: 'waiting',
                title: `${msg.requesterName} requested board style`,
                body: `Wants to switch the shared board to "${msg.template}".`,
              },
              'high'
            );
            break;
          case 'BOARD_TEMPLATE_PENDING':
            pushToast(
              {
                kind: 'info',
                title: 'Board style request sent',
                body: `Waiting for creator to approve "${msg.template}" layout.`,
              },
              'normal'
            );
            break;
          case 'BOARD_TEMPLATE_DECLINED':
            pushToast(
              {
                kind: 'info',
                title: 'Board style request declined',
                body: `Creator kept the current board style.`,
              },
              'normal'
            );
            break;
          case 'VIDEO_SYNCED':
            setVideoSyncMap((prev) => ({
              ...prev,
              [msg.docId]: { isPlaying: msg.isPlaying, currentTime: msg.currentTime },
            }));
            break;
          case 'SCREEN_SHARE_UPDATED':
            setIsScreenShareActive(msg.active);
            if (!msg.active) {
              setScreenStream(null);
              peersRef.current.forEach((pc) => pc.close());
              peersRef.current.clear();
            }
            break;
          case 'RTC_SIGNALED': {
            void handleRtcSignal(msg.fromParticipantId, msg.signalType, msg.payload);
            break;
          }
          case 'QUESTION_ADDED': {
            lastSeenSeqRef.current = Math.max(lastSeenSeqRef.current, msg.question.seq ?? 0);
            const isMineByTemp = Boolean(
              msg.clientTempId && myQuestionTempIdsRef.current.has(msg.clientTempId)
            );
            if (isMineByTemp && msg.clientTempId) {
              myQuestionTempIdsRef.current.delete(msg.clientTempId);
            }
            const isMine =
              isMineByTemp ||
              Boolean(s.me?.id && msg.question.author_id && msg.question.author_id === s.me.id);
            s.addQuestion({ ...msg.question, isMine });
            if (!isMine) {
              if (drawerTabRef.current !== 'qa') {
                setUnreadQaCount((c) => c + 1);
              }
              const asker = msg.question.is_anonymous
                ? 'Anonymous student'
                : msg.question.author_display || 'A member';
              pushToast(
                {
                  kind: 'question',
                  title: `New question from ${asker}`,
                  body: msg.question.body,
                  actionTab: 'qa',
                },
                s.me?.role === 'creator' ? 'high' : 'normal'
              );
            }
            break;
          }
          case 'QUESTION_REPLIED': {
            s.addReply(msg.reply);
            const isMyReply = Boolean(
              s.me?.id && msg.reply.author_id && msg.reply.author_id === s.me.id
            );
            if (!isMyReply) {
              if (drawerTabRef.current !== 'qa') {
                setUnreadQaCount((c) => c + 1);
              }
              const parentQ = s.questions.find((q) => q.id === msg.reply.question_id);
              const replier = msg.reply.is_anonymous
                ? 'Anonymous'
                : msg.reply.author_display || 'A member';
              if (parentQ?.isMine) {
                pushToast(
                  {
                    kind: 'reply_mine',
                    title: `${replier} answered your question`,
                    body: msg.reply.body,
                    actionTab: 'qa',
                  },
                  'high'
                );
              } else {
                pushToast(
                  {
                    kind: 'reply',
                    title: `${replier} replied in Q&A`,
                    body: msg.reply.body,
                    actionTab: 'qa',
                  },
                  'normal'
                );
              }
            }
            break;
          }
          case 'QUESTION_SUPPORTED':
            s.updateQuestionSupport(msg.questionId, msg.supporterCount);
            break;
          case 'QUESTION_RESOLVED':
            s.updateQuestionResolution(msg.questionId, msg.status);
            break;
          case 'ERROR_PERMISSION_REVOKED':
            s.markOpUndone(msg.opId);
            s.setBannerNotice(msg.message);
            void enqueuePendingDraft({
              roomId,
              kind: 'revoked_op',
              payloadJson: JSON.stringify({ opId: msg.opId }),
              createdAt: Date.now(),
            });
            break;
          case 'SLOW_DOWN_COUNT':
            setSlowDownCount(msg.count);
            break;
          case 'EDIT_REQUESTED':
            setEditRequest({ participantId: msg.participantId, displayName: msg.displayName });
            break;
          case 'SPEAKING_QUEUE_UPDATED':
            setSpeakingQueue(msg.queue);
            break;
          case 'QUESTION_FLAGGED':
            setFlagCounts((prev) => ({ ...prev, [msg.questionId]: msg.flagCount }));
            break;
          case 'AUTO_ADMIT_UPDATED':
            setAutoAdmit(Boolean(msg.enabled));
            break;
          case 'CONFUSION_HEATMAP_UPDATED':
            setConfusionHeatmap(msg.heatmap ?? {});
            break;
          case 'CAPTION_BROADCAST':
            setLiveCaption(msg.caption?.text ?? null);
            break;
          case 'TIMER_UPDATED':
            if (msg.timer) {
              timerDoneChimeRef.current = false;
              setTimerState(msg.timer);
            }
            break;
          case 'POLLS_UPDATED':
            if (Array.isArray(msg.polls)) {
              setPolls(msg.polls);
              if (msg.event === 'created' && msg.polls[0]) {
                if (drawerTabRef.current !== 'qa') setUnreadQaCount((c) => c + 1);
                pushToast(
                  {
                    kind: 'question',
                    title: 'New Concept Check Poll',
                    body: msg.polls[0].question,
                    actionTab: 'qa',
                  },
                  'normal'
                );
              }
            }
            break;
          case 'BANNER_NOTICE':
          case 'ERROR':
            if (msg.message) s.setBannerNotice(msg.message);
            break;
          case 'REMOVED_FROM_ROOM':
            closedByUser = true;
            s.setBannerNotice(`Removed from classroom: ${msg.reason}. Your download snapshot is ready.`);
            navigate(`/export/${roomId}`);
            break;
          case 'LEFT_SNAPSHOT_READY':
          case 'ROOM_ENDED':
            closedByUser = true;
            navigate(`/export/${roomId}`);
            break;
        }
      };

      ws.onclose = () => {
        if (!closedByUser) {
          wasDisconnectedRef.current = true;
          useRoomStore.getState().setConnectionState('reconnecting');
          reconnectTimer = window.setTimeout(connect, 1500);
        }
      };
    };

    connect();
    void getBookmarksForRoom(roomId).then(setBookmarks);
    void getPrivateFilesForRoom(roomId).then(setPrivateFiles);
    void getPrivateNotesForRoom(roomId).then((notes) => {
      const map: Record<string, string> = {};
      for (const n of notes) {
        map[n.id] = n.text;
      }
      setPrivateNotesMap(map);
    });
    void navigator.storage?.persist?.().catch(() => {});
    return () => {
      closedByUser = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
      resetEphemeralPresence();
    };
  }, [roomId, navigate]);

  // Local smooth 1s countdown derived from synced Pomodoro timestamp
  useEffect(() => {
    const computeRemaining = () => {
      if (!timerState.running) return timerState.remainingSec;
      const elapsed = Math.floor((Date.now() - timerState.updatedAt) / 1000);
      return Math.max(0, timerState.remainingSec - elapsed);
    };
    setDisplayRemainingSec(computeRemaining());
    if (!timerState.running) return;
    const id = window.setInterval(() => {
      const rem = computeRemaining();
      setDisplayRemainingSec(rem);
      if (rem === 0 && !timerDoneChimeRef.current) {
        timerDoneChimeRef.current = true;
        if (!notifMutedRef.current) playNotificationChime('high');
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [timerState]);

  // Clean up media streams, recorder, SpeechRecognition, peer connections, focus audio, and private object URLs on unmount
  useEffect(() => {
    return () => {
      focusAudio.stop();
      if (openPrivateFileRef.current) {
        URL.revokeObjectURL(openPrivateFileRef.current.objectUrl);
      }
      recorderRef.current?.stop();
      if (speechRef.current) {
        const rec = speechRef.current;
        speechRef.current = null;
        try {
          rec.stop();
        } catch {
          // ignore
        }
      }
      screenCleanupRef.current?.();
      screenCleanupRef.current = null;
      peersRef.current.forEach((pc) => pc.close());
      peersRef.current.clear();
      voiceStreamRef.current?.getTracks().forEach((t) => t.stop());
      voiceStreamRef.current = null;
      voicePeersRef.current.forEach((pc) => pc.close());
      voicePeersRef.current.clear();
    };
  }, []);

  // Whiteboard Pro keyboard shortcuts (V/P/H/A/R/T/E/L and Ctrl+Z undo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const s = useRoomStore.getState();
      if (!s.me?.can_edit) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          if (!s.redoStagedOperation()) {
            sendWs({ type: 'OP_REDO' });
          }
        } else {
          if (!s.undoStagedOperation()) {
            sendWs({ type: 'OP_UNDO' });
          }
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        if (!s.redoStagedOperation()) {
          sendWs({ type: 'OP_REDO' });
        }
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const shortcutMap: Record<string, Parameters<typeof s.setTool>[0]> = {
        v: 'select',
        p: 'pen',
        h: 'highlighter',
        a: 'arrow',
        r: 'rect',
        t: 'text',
        e: 'eraser',
        l: 'laser',
      };
      const tool = shortcutMap[e.key.toLowerCase()];
      if (tool) {
        e.preventDefault();
        s.setTool(tool);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sendWs]);

  const handleAddPrivateFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) {
      store.setBannerNotice('Private file exceeds 50 MB local browser storage limit.');
      return;
    }
    const record: PrivateFileRecord = {
      id: crypto.randomUUID(),
      roomId,
      name: file.name,
      mimeType: file.type || 'application/octet-stream',
      size: file.size,
      blob: file,
      createdAt: Date.now(),
    };
    await savePrivateFile(record);
    setPrivateFiles((prev) => [record, ...prev]);
    handleOpenPrivateFile(record);
  };

  const handleOpenPrivateFile = (file: PrivateFileRecord) => {
    setOpenPrivateFile((prev) => {
      if (prev) URL.revokeObjectURL(prev.objectUrl);
      return { file, objectUrl: URL.createObjectURL(file.blob) };
    });
  };

  const handleClosePrivateFile = () => {
    setOpenPrivateFile((prev) => {
      if (prev) URL.revokeObjectURL(prev.objectUrl);
      return null;
    });
  };

  const handleDeletePrivateFile = async (id: string) => {
    await deletePrivateFile(id);
    setPrivateFiles((prev) => prev.filter((f) => f.id !== id));
    setOpenPrivateFile((prev) => {
      if (prev && prev.file.id === id) {
        URL.revokeObjectURL(prev.objectUrl);
        return null;
      }
      return prev;
    });
  };

  const handleUploadMaterial = async (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: 'pdf' | 'image' | 'video' | 'other'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const maxBytes =
      kind === 'pdf'
        ? ROOM_LIMITS.MAX_PDF_BYTES
        : kind === 'image'
        ? ROOM_LIMITS.MAX_IMAGE_BYTES
        : kind === 'video'
        ? ROOM_LIMITS.MAX_VIDEO_BYTES
        : ROOM_LIMITS.MAX_OTHER_BYTES;
    if (file.size > maxBytes) {
      store.setBannerNotice(`File exceeds ${maxBytes / (1024 * 1024)} MB limit.`);
      return;
    }

    const existingSlots = store.documents.filter((d) => d.kind === kind).length;
    const slotIndex = Math.min(
      existingSlots + 1,
      kind === 'pdf'
        ? ROOM_LIMITS.MAX_PDF_SLOTS
        : kind === 'image'
        ? ROOM_LIMITS.MAX_IMAGE_SLOTS
        : kind === 'video'
        ? ROOM_LIMITS.MAX_VIDEO_SLOTS
        : ROOM_LIMITS.MAX_OTHER_SLOTS
    );

    const uploadRes = await fetch(
      `/api/rooms/${roomId}/media?kind=${kind}&filename=${encodeURIComponent(file.name)}`,
      {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': file.type || 'application/octet-stream' },
        body: file,
      }
    );
    if (!uploadRes.ok) return;
    const { r2Key } = await uploadRes.json();

    await fetch(`/api/rooms/${roomId}/documents`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind,
        slotIndex,
        title: file.name,
        r2Key,
        pageCount: 1,
      }),
    });
  };

  const handleAskQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!questionBody.trim()) return;
    const clientTempId = crypto.randomUUID();
    myQuestionTempIdsRef.current.add(clientTempId);
    const payload = {
      type: 'QUESTION_ADD',
      clientTempId,
      docId: activeDoc.id,
      docVersion: activeDoc.version,
      page: store.activePage,
      anchorX: pendingPin?.x ?? null,
      anchorY: pendingPin?.y ?? null,
      videoTimestamp: pendingVideoTs,
      body: questionBody,
      isAnonymous,
      attachmentR2Key: pendingAttachmentKey,
    };

    if (wsRef.current?.readyState === WebSocket.OPEN) {
      sendWs(payload);
    } else {
      await enqueuePendingDraft({
        roomId,
        kind: 'question',
        payloadJson: JSON.stringify(payload),
        createdAt: Date.now(),
      });
      store.setBannerNotice('Offline: question saved on this device and will send on reconnect.');
    }

    setQuestionBody('');
    setPendingPin(null);
    setPendingVideoTs(null);
    setPendingAttachmentKey(null);
    if (store.tool === 'ask_pin') store.setTool('pen');
  };

  const handleUploadAttachment = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'question' | 'reply' = 'question'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > ROOM_LIMITS.MAX_OTHER_BYTES) {
      store.setBannerNotice('Attachment exceeds 25 MB limit.');
      return;
    }
    const res = await fetch(
      `/api/rooms/${roomId}/media?kind=attachment&filename=${encodeURIComponent(file.name)}`,
      {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': file.type || 'application/octet-stream' },
        body: file,
      }
    );
    if (res.ok) {
      const { r2Key } = await res.json();
      if (target === 'reply') {
        setReplyAttachmentKey(r2Key);
      } else {
        setPendingAttachmentKey(r2Key);
      }
    }
  };

  const handleSaveBookmark = async () => {
    const bm: BookmarkRecord = {
      id: crypto.randomUUID(),
      roomId,
      docId: activeDoc.id,
      docTitle: activeDoc.title,
      page: store.activePage,
      label: `Saved moment (${activeDoc.title} · p.${store.activePage})`,
      createdAt: Date.now(),
    };
    await saveBookmark(bm);
    setBookmarks((prev) => [...prev, bm]);
    sendWs({ type: 'BOOKMARK_SIGNAL', docId: activeDoc.id, page: store.activePage });
    store.setBannerNotice(`Bookmarked ${activeDoc.title} (Page ${store.activePage}) to My Notes.`);
  };

  const noteKey = `${roomId}:${activeDoc.id}:${store.activePage}`;

  useEffect(() => {
    setMyNoteText(privateNotesMap[noteKey] ?? '');
  }, [noteKey, privateNotesMap]);

  const handleSaveNote = async (text: string) => {
    setMyNoteText(text);
    setPrivateNotesMap((prev) => ({ ...prev, [noteKey]: text }));
    setNoteStatus('Saving...');
    await savePrivateNote({
      id: noteKey,
      roomId,
      docId: activeDoc.id,
      page: store.activePage,
      text,
      strokesJson: '[]',
      updatedAt: Date.now(),
    });
    setNoteStatus('Saved on this device');
  };

  const handleSaveAsFlashcard = async (cardKey: string, front: string, back: string) => {
    if (!front.trim()) return;
    const { createEmptyCard } = await import('ts-fsrs');
    const card = createEmptyCard();
    await saveFlashcard({
      id: `${roomId}:${cardKey}`,
      roomId,
      roomTitle: activeDoc.title,
      front: front.trim(),
      back: back.trim() || 'Review session notes',
      cardJson: JSON.stringify(card),
      dueAt: Date.now(),
      createdAt: Date.now(),
    });
    setSavedCardIds((prev) => new Set(prev).add(cardKey));
    store.setBannerNotice('Saved FSRS Flashcard on this device — review anytime from Hub!');
  };

  const handleRtcSignal = async (
    fromId: string,
    signalType: 'offer' | 'answer' | 'ice',
    payload: unknown
  ) => {
    const isVoice = Boolean(payload && typeof payload === 'object' && '__voice' in (payload as any));
    const inner = isVoice ? (payload as any).data : payload;
    const targetMap = isVoice ? voicePeersRef.current : peersRef.current;

    let pc = targetMap.get(fromId);
    if (!pc && signalType === 'offer') {
      pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
      targetMap.set(fromId, pc);
      if (isVoice && voiceStreamRef.current) {
        voiceStreamRef.current.getTracks().forEach((track) => pc!.addTrack(track, voiceStreamRef.current!));
      }
      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          sendWs({
            type: 'RTC_SIGNAL',
            targetParticipantId: fromId,
            signalType: 'ice',
            payload: isVoice ? { __voice: true, data: ev.candidate } : ev.candidate,
          });
        }
      };
      pc.ontrack = (ev) => {
        const stream = ev.streams[0] ?? new MediaStream([ev.track]);
        if (isVoice) {
          setRemoteAudioStreams((prev) => ({ ...prev, [fromId]: stream }));
        } else {
          setScreenStream(stream);
        }
      };
    }
    if (!pc) return;
    if (signalType === 'offer') {
      await pc.setRemoteDescription(new RTCSessionDescription(inner as RTCSessionDescriptionInit));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      sendWs({
        type: 'RTC_SIGNAL',
        targetParticipantId: fromId,
        signalType: 'answer',
        payload: isVoice ? { __voice: true, data: answer } : answer,
      });
    } else if (signalType === 'answer') {
      await pc.setRemoteDescription(new RTCSessionDescription(inner as RTCSessionDescriptionInit));
    } else if (signalType === 'ice') {
      await pc.addIceCandidate(new RTCIceCandidate(inner as RTCIceCandidateInit));
    }
  };

  const joinQuietVoice = async () => {
    if (voiceJoined) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: false,
      });
      // Start muted by default so students never feel forced to speak
      stream.getAudioTracks().forEach((t) => {
        t.enabled = false;
      });
      voiceStreamRef.current = stream;
      setMicMuted(true);
      setVoiceJoined(true);

      const others = admittedParticipants.filter((p) => p.id !== store.me?.id);
      for (const peer of others) {
        if (voicePeersRef.current.has(peer.id)) continue;
        const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
        voicePeersRef.current.set(peer.id, pc);
        stream.getTracks().forEach((track) => {
          const sender = pc.addTrack(track, stream);
          const params = sender.getParameters();
          if (!params.encodings || params.encodings.length === 0) params.encodings = [{}];
          params.encodings[0].maxBitrate = 24_000;
          void sender.setParameters(params).catch(() => {});
        });
        pc.onicecandidate = (ev) => {
          if (ev.candidate) {
            sendWs({
              type: 'RTC_SIGNAL',
              targetParticipantId: peer.id,
              signalType: 'ice',
              payload: { __voice: true, data: ev.candidate },
            });
          }
        };
        pc.ontrack = (ev) => {
          const remStream = ev.streams[0] ?? new MediaStream([ev.track]);
          setRemoteAudioStreams((prev) => ({ ...prev, [peer.id]: remStream }));
        };
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendWs({
          type: 'RTC_SIGNAL',
          targetParticipantId: peer.id,
          signalType: 'offer',
          payload: { __voice: true, data: offer },
        });
      }
      store.setBannerNotice('Joined Quiet Library Voice (muted by default — click Mic to speak).');
    } catch {
      store.setBannerNotice('Microphone access declined or unavailable.');
    }
  };

  const toggleVoiceMute = () => {
    const nextMuted = !micMuted;
    voiceStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    setMicMuted(nextMuted);
  };

  const leaveQuietVoice = () => {
    voiceStreamRef.current?.getTracks().forEach((t) => t.stop());
    voiceStreamRef.current = null;
    voicePeersRef.current.forEach((pc) => pc.close());
    voicePeersRef.current.clear();
    setRemoteAudioStreams({});
    setVoiceJoined(false);
    setMicMuted(true);
  };

  const sendOfferToViewer = useCallback(
    async (viewerId: string, stream: MediaStream) => {
      if (peersRef.current.has(viewerId)) return;
      const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
      peersRef.current.set(viewerId, pc);
      stream.getTracks().forEach((track) => {
        const sender = pc.addTrack(track, stream);
        if (track.kind === 'video') {
          const params = sender.getParameters();
          if (!params.encodings || params.encodings.length === 0) {
            params.encodings = [{}];
          }
          params.encodings[0].maxBitrate = 1_500_000;
          params.encodings[0].maxFramerate = 15;
          (params as any).degradationPreference = 'maintain-resolution';
          void sender.setParameters(params).catch(() => {});
        }
      });
      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          sendWs({
            type: 'RTC_SIGNAL',
            targetParticipantId: viewerId,
            signalType: 'ice',
            payload: ev.candidate,
          });
        }
      };
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      sendWs({
        type: 'RTC_SIGNAL',
        targetParticipantId: viewerId,
        signalType: 'offer',
        payload: offer,
      });
    },
    [sendWs]
  );
  sendOfferToViewerRef.current = sendOfferToViewer;

  const startScreenShare = async () => {
    try {
      const { combinedStream: stream, cleanup } = await createScreenShareWithMixedAudio();
      screenCleanupRef.current = cleanup;
      screenStreamRef.current = stream;
      setScreenStream(stream);
      setIsScreenShareActive(true);
      sendWs({ type: 'SCREEN_SHARE_STATE', active: true });

      // Automatically record screen share + mixed audio to R2 so students can download it
      if (!recorderRef.current) {
        recorderRef.current = new SessionRecorder(
          roomId,
          (active) => setIsRecording(active),
          (msg) => store.setBannerNotice(msg)
        );
      }
      recorderRef.current.startWithStream(stream);

      const viewers = admittedParticipants.filter((p) => p.id !== store.me?.id);
      for (const viewer of viewers) {
        await sendOfferToViewer(viewer.id, stream);
      }

      stream.getVideoTracks()[0].onended = () => stopScreenShare();
    } catch {
      store.setBannerNotice('Screen sharing was cancelled or is unsupported on this browser.');
    }
  };

  const stopScreenShare = () => {
    recorderRef.current?.stop();
    screenCleanupRef.current?.();
    screenCleanupRef.current = null;
    screenStream?.getTracks().forEach((t) => t.stop());
    setScreenStream(null);
    setIsScreenShareActive(false);
    peersRef.current.forEach((pc) => pc.close());
    peersRef.current.clear();
    sendWs({ type: 'SCREEN_SHARE_STATE', active: false });
  };

  const togglePresenterCaptions = () => {
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      store.setBannerNotice(
        'Generating live captions requires Chrome, Edge, or Safari (students on any browser can still read them).'
      );
      return;
    }
    if (captionsEnabled) {
      speechRef.current?.stop();
      speechRef.current = null;
      setCaptionsEnabled(false);
      return;
    }
    const rec = new SpeechRec();
    rec.continuous = true;
    rec.interimResults = false;
    rec.lang = 'en-US';
    rec.onresult = (event: any) => {
      const last = event.results[event.results.length - 1];
      if (last?.isFinal) {
        const text = String(last[0]?.transcript ?? '').trim();
        if (text) {
          const liveState = useRoomStore.getState();
          sendWs({
            type: 'CAPTION_LINE',
            docId: liveState.activeDocId,
            page: liveState.activePage,
            text,
          });
        }
      }
    };
    rec.onend = () => {
      if (speechRef.current) {
        try {
          rec.start();
        } catch {
          // ignore restart error
        }
      }
    };
    speechRef.current = rec;
    rec.start();
    setCaptionsEnabled(true);
  };

  const toggleRecording = () => {
    if (!recorderRef.current) {
      recorderRef.current = new SessionRecorder(
        roomId,
        (active) => setIsRecording(active),
        (msg) => store.setBannerNotice(msg)
      );
    }
    if (isRecording) {
      recorderRef.current.stop();
    } else {
      void recorderRef.current.start();
    }
  };

  useEffect(() => {
    if (!screenStream || isCreator) return;
    screenStream.getVideoTracks().forEach((t) => {
      t.enabled = !lowDataMode;
    });
  }, [lowDataMode, screenStream, isCreator]);

  const handleSetPanelCount = (count: number) => {
    const existing = store.panels;
    const nextPanels: PanelConfig[] = Array.from({ length: count }, (_, idx) => {
      const pid = `p${idx + 1}`;
      return (
        existing[idx] ?? {
          panelId: pid,
          docId: store.documents[idx]?.id ?? activeDoc.id,
          page: 1,
          videoTime: 0,
          isPlaying: false,
        }
      );
    });
    store.setLayout({ panelCount: count, panels: nextPanels });
    sendWs({ type: 'LAYOUT_UPDATE', panelCount: count, panels: nextPanels });
  };

  const handleChangePanelDoc = (panelId: string, docId: string, page = 1) => {
    const nextPanels = store.panels.map((p) =>
      p.panelId === panelId ? { ...p, docId, page } : p
    );
    store.setLayout({ panelCount: store.panelCount, panels: nextPanels });
    const isPrimaryLiveGrid = panelId === 'p1';
    if (isPrimaryLiveGrid || !isCreator) {
      store.setActiveView(docId, page);
    }
    if (isCreator) {
      sendWs({ type: 'LAYOUT_UPDATE', panelCount: store.panelCount, panels: nextPanels });
      if (isPrimaryLiveGrid) {
        sendWs({ type: 'PRESENTER_NAVIGATE', docId, page });
      }
    } else if (store.followPresenter) {
      store.setFollowPresenter(false);
    }
  };

  useSmoothScrollSync({
    containerRef: mainScrollRef,
    isCreator: isCreator && !openPrivateFile,
    followPresenter: store.followPresenter && !openPrivateFile,
    syncedScroll: openPrivateFile ? undefined : store.presenterScrolls['main'],
    onSendScroll:
      isCreator && !openPrivateFile
        ? (scrollRatioY, scrollRatioX) =>
            sendWs({
              type: 'PRESENTER_SCROLL',
              panelId: 'main',
              docId: activeDoc.id,
              scrollRatioY,
              scrollRatioX,
            })
        : undefined,
  });

  const waitingParticipants = store.participants.filter((p) => p.status === 'waiting');
  const admittedParticipants = store.participants.filter((p) => p.status === 'admitted');
  const filteredQuestions = store.questions.filter((q) => {
    if (qaFilter === 'unanswered') return q.resolution_status !== 'understood';
    if (qaFilter === 'mine') return q.isMine;
    return true;
  });

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-[#F8F7F4] text-[#18181B]">
      {/* Responsive 2-Tier Studio Header (320px Small Mobile -> 4K/TV) */}
      <header className="shrink-0 border-b border-[#E2DFD7] bg-white">
        {/* Row 1: Brand, Live Status & Controls */}
        <div className="flex min-h-12 items-center justify-between gap-2 px-2.5 sm:px-4 3xl:px-6">
          <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#18181B] text-[11px] font-bold text-[#F8F7F4] md:hidden">
              ST
            </span>
            <span className="font-display hidden text-sm font-bold tracking-tight md:inline 4xl:text-base">
              StudyTogether
            </span>
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                store.connectionState === 'saved'
                  ? 'bg-[#F0FDF4] text-[#15803D]'
                  : 'bg-[#FFFBEB] text-[#B45309]'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  store.connectionState === 'saved' ? 'bg-[#15803D]' : 'bg-[#B45309]'
                }`}
              />
              <span className="hidden sm:inline">
                {store.connectionState === 'saved' ? 'Saved' : 'Reconnecting'}
              </span>
            </span>

            {waitingParticipants.length > 0 && isCreator && (
              <button
                onClick={() => setDrawerTab('participants')}
                className="shrink-0 rounded-full bg-[#EFF6FF] px-2 py-0.5 text-[11px] font-semibold text-[#2563EB]"
              >
                {waitingParticipants.length} waiting
              </button>
            )}
            {isCreator && confusionHeatmap[`${activeDoc.id}:${store.activePage}`] >= 2 && (
              <span className="hidden shrink-0 rounded-full bg-[#FEF2F2] px-2 py-0.5 text-[11px] font-medium text-[#B91C1C] lg:inline">
                p.{store.activePage} · {confusionHeatmap[`${activeDoc.id}:${store.activePage}`]} bookmarks
              </span>
            )}
            {slowDownCount > 0 && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#FFFBEB] px-2 py-0.5 text-[11px] font-medium text-[#B45309]">
                <span>{slowDownCount} slow</span>
                {isCreator && (
                  <button onClick={() => sendWs({ type: 'SLOW_DOWN_CLEAR' })} className="underline">
                    Ack
                  </button>
                )}
              </span>
            )}
          </div>

          {/* Right Controls: Compact Popover on <1024px, Full Studio Bar on >=1024px */}
          <div className="relative flex shrink-0 items-center gap-1.5 sm:gap-2">
            {/* Desktop Host Controls (>=1024px) */}
            {isCreator && (
              <div className="hidden xl:flex items-center gap-1.5">
                <div className="flex items-center gap-0.5 rounded-md border border-[#E2DFD7] bg-[#F8F7F4] px-1.5 py-0.5 text-xs">
                  <LayoutGrid className="mr-1 h-3.5 w-3.5 text-[#52525B]" />
                  {[1, 2, 3, 4].map((n) => (
                    <button
                      key={n}
                      onClick={() => handleSetPanelCount(n)}
                      className={`rounded px-1.5 py-0.5 font-medium ${
                        store.panelCount === n ? 'bg-[#18181B] text-white' : 'text-[#52525B]'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
                <button
                  onClick={togglePresenterCaptions}
                  title="Stream free browser live captions to all students"
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                    captionsEnabled
                      ? 'border-[#2563EB] bg-[#EFF6FF] text-[#2563EB]'
                      : 'border-[#E2DFD7] bg-white hover:bg-[#F1EFEA]'
                  }`}
                >
                  {captionsEnabled ? 'CC ON' : 'CC'}
                </button>
                <button
                  onClick={toggleRecording}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                    isRecording
                      ? 'border-[#B91C1C] bg-[#FEF2F2] text-[#B91C1C]'
                      : 'border-[#E2DFD7] bg-white hover:bg-[#F1EFEA]'
                  }`}
                >
                  <span
                    className={`mr-1.5 inline-block h-2 w-2 rounded-full ${
                      isRecording ? 'bg-[#B91C1C]' : 'bg-zinc-400'
                    }`}
                  />
                  {isRecording ? 'Recording' : 'Record'}
                </button>
                {supportsScreenShare && (
                  <button
                    onClick={isScreenShareActive ? stopScreenShare : startScreenShare}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                      isScreenShareActive
                        ? 'border-[#B91C1C] bg-[#FEF2F2] text-[#B91C1C]'
                        : 'border-[#E2DFD7] bg-white hover:bg-[#F1EFEA]'
                    }`}
                  >
                    <Monitor className="mr-1 inline h-3.5 w-3.5" />
                    {isScreenShareActive ? 'Sharing' : 'Share'}
                  </button>
                )}
              </div>
            )}

            {/* Mobile/Tablet Host Tools Dropdown (<1024px) */}
            {isCreator && (
              <div className="relative xl:hidden">
                <button
                  onClick={() => {
                    setShowHostMenu((v) => !v);
                    setShowAddMenu(false);
                  }}
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-[#E2DFD7] bg-white px-2.5 text-xs font-medium hover:bg-[#F1EFEA]"
                >
                  <MoreHorizontal className="h-4 w-4" />
                  <span className="hidden sm:inline">Host</span>
                </button>
                {showHostMenu && (
                  <div
                    className={`absolute right-0 top-10 z-40 w-52 space-y-1.5 rounded-xl border p-2.5 text-xs shadow-lg ${
                      store.boardTheme === 'dark'
                        ? 'border-zinc-700 bg-zinc-900 text-zinc-100'
                        : 'border-[#E2DFD7] bg-white text-[#18181B]'
                    }`}
                  >
                    <div
                      className={`hidden md:flex items-center justify-between border-b pb-1 ${
                        store.boardTheme === 'dark' ? 'border-zinc-800' : 'border-[#E2DFD7]'
                      }`}
                    >
                      <span className={store.boardTheme === 'dark' ? 'text-zinc-400' : 'text-[#52525B]'}>
                        Grid panels
                      </span>
                      <div className="flex gap-1">
                        {[1, 2, 3, 4].map((n) => (
                          <button
                            key={n}
                            onClick={() => {
                              handleSetPanelCount(n);
                              setShowHostMenu(false);
                            }}
                            className={`rounded px-2 py-0.5 font-medium ${
                              store.panelCount === n
                                ? 'bg-[#2563EB] text-white'
                                : store.boardTheme === 'dark'
                                ? 'bg-zinc-800 text-zinc-200'
                                : 'bg-[#F1EFEA]'
                            }`}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                    </div>
                    <button
                      onClick={() => {
                        togglePresenterCaptions();
                        setShowHostMenu(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 ${
                        store.boardTheme === 'dark' ? 'hover:bg-zinc-800' : 'hover:bg-[#F1EFEA]'
                      }`}
                    >
                      <span>Live Captions (CC)</span>
                      <span className="font-semibold text-[#2563EB]">{captionsEnabled ? 'ON' : 'OFF'}</span>
                    </button>
                    <button
                      onClick={() => {
                        toggleRecording();
                        setShowHostMenu(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 ${
                        store.boardTheme === 'dark' ? 'hover:bg-zinc-800' : 'hover:bg-[#F1EFEA]'
                      }`}
                    >
                      <span>Record Session</span>
                      <span className="font-semibold text-[#B91C1C]">{isRecording ? 'STOP' : 'START'}</span>
                    </button>
                    {supportsScreenShare && (
                      <button
                        onClick={() => {
                          if (isScreenShareActive) stopScreenShare();
                          else void startScreenShare();
                          setShowHostMenu(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 ${
                          store.boardTheme === 'dark' ? 'hover:bg-zinc-800' : 'hover:bg-[#F1EFEA]'
                        }`}
                      >
                        <span>Share Screen</span>
                        <span>{isScreenShareActive ? 'Stop' : 'Start'}</span>
                      </button>
                    )}
                    <button
                      onClick={() => sendWs({ type: 'END_ROOM' })}
                      className="w-full rounded-md bg-[#FEF2F2] px-2.5 py-1.5 text-left font-semibold text-[#B91C1C]"
                    >
                      End classroom for all
                    </button>
                  </div>
                )}
              </div>
            )}

            {!isCreator && (
              <button
                onClick={() => setLowDataMode((v) => !v)}
                title="Pause heavy screen video to save ~87% cellular data"
                className={`h-8 rounded-md border px-2 text-xs font-medium ${
                  lowDataMode
                    ? 'border-[#15803D] bg-[#F0FDF4] text-[#15803D]'
                    : 'border-[#E2DFD7] bg-white text-[#52525B]'
                }`}
              >
                {lowDataMode ? 'Low-Data ON' : 'Low-Data'}
              </button>
            )}

            <div className="relative">
              <button
                onClick={() => {
                  setShowTimerMenu((v) => !v);
                  setShowHostMenu(false);
                  setShowAddMenu(false);
                  setShowInviteMenu(false);
                }}
                title="Shared Pomodoro timer, focus noise & personal goals"
                className={`inline-flex h-8 items-center gap-1 rounded-md border px-2 text-xs font-medium ${
                  timerState.running
                    ? 'border-[#2563EB]/40 bg-[#EFF6FF] text-[#2563EB]'
                    : 'border-[#E2DFD7] bg-white text-[#18181B] hover:bg-[#F1EFEA]'
                }`}
              >
                <Timer className="h-3.5 w-3.5" />
                <span className="font-mono-code text-[11px]">{formatTimerClock(displayRemainingSec)}</span>
              </button>
              {showTimerMenu && (
                <FocusPomodoroBar
                  roomId={roomId}
                  canControl={isCreator || canEdit}
                  timer={timerState}
                  displayRemainingSec={displayRemainingSec}
                  noise={focusNoise}
                  onChangeNoise={setFocusNoise}
                  onUpdateTimer={(next) => {
                    timerDoneChimeRef.current = false;
                    setTimerState({ ...next, updatedAt: Date.now() });
                    sendWs({ type: 'TIMER_UPDATE', ...next });
                  }}
                  onClose={() => setShowTimerMenu(false)}
                />
              )}
            </div>

            {!voiceJoined ? (
              <button
                onClick={() => void joinQuietVoice()}
                title="Optional Quiet Library Voice (audio-only, muted by default)"
                className="inline-flex h-8 items-center gap-1 rounded-md border border-[#E2DFD7] bg-white px-2 text-xs font-medium text-[#18181B] hover:bg-[#F1EFEA]"
              >
                <Headphones className="h-3.5 w-3.5 text-[#2563EB]" />
                <span className="hidden lg:inline">Voice</span>
              </button>
            ) : (
              <div className="inline-flex h-8 items-center overflow-hidden rounded-md border border-[#2563EB]/40 bg-[#EFF6FF] text-xs font-semibold">
                <button
                  onClick={toggleVoiceMute}
                  title={micMuted ? 'Click to unmute mic' : 'Click to mute mic'}
                  className={`inline-flex h-full items-center gap-1 px-2 ${
                    micMuted ? 'text-[#52525B] hover:bg-blue-100' : 'bg-[#2563EB] text-white'
                  }`}
                >
                  {micMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                  <span className="hidden sm:inline">{micMuted ? 'Muted' : 'Live'}</span>
                </button>
                <button
                  onClick={leaveQuietVoice}
                  title="Leave voice room"
                  className="flex h-full items-center px-1.5 text-[#52525B] hover:bg-red-50 hover:text-red-600"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            )}

            <button
              onClick={() => store.setBoardTheme(store.boardTheme === 'dark' ? 'paper' : 'dark')}
              className={`inline-flex h-8 cursor-pointer items-center justify-center rounded-md border px-2 text-xs font-medium ${
                store.boardTheme === 'dark'
                  ? 'border-zinc-700 bg-[#18181B] text-amber-300'
                  : 'border-[#E2DFD7] bg-white text-[#18181B] hover:bg-[#F1EFEA]'
              }`}
              title={
                store.boardTheme === 'dark'
                  ? 'Switch to Light Mode (personal view)'
                  : 'Switch to Dark Mode (personal view)'
              }
            >
              {store.boardTheme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>

            <button
              onClick={() => setNotifMuted((m) => !m)}
              className={`inline-flex h-8 items-center justify-center rounded-md border px-2 text-xs font-medium ${
                notifMuted
                  ? 'border-[#E2DFD7] bg-[#F8F7F4] text-[#71717A]'
                  : 'border-[#E2DFD7] bg-white text-[#18181B] hover:bg-[#F1EFEA]'
              }`}
              title={notifMuted ? 'Notification sound muted (click to unmute)' : 'Notification sound ON (click to mute)'}
            >
              {notifMuted ? <BellOff className="h-3.5 w-3.5" /> : <Bell className="h-3.5 w-3.5" />}
            </button>

            {isCreator && (
              <div className="relative">
                <button
                  onClick={() => {
                    setShowInviteMenu((v) => !v);
                    setShowTimerMenu(false);
                    setShowHostMenu(false);
                    setShowAddMenu(false);
                  }}
                  title="Class join link & 6-character password"
                  className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs font-semibold transition ${
                    showInviteMenu
                      ? 'border-[#2563EB] bg-[#EFF6FF] text-[#2563EB]'
                      : 'border-[#E2DFD7] bg-white text-[#18181B] hover:bg-[#F1EFEA]'
                  }`}
                >
                  <KeyRound className="h-3.5 w-3.5 text-[#2563EB]" />
                  <span className="hidden sm:inline">Invite</span>
                </button>
                {showInviteMenu && (
                  <CreatorInviteCard
                    roomId={roomId}
                    roomTitle={roomTitle || undefined}
                    passcode={roomPasscode}
                    onPasscodeGenerated={setRoomPasscode}
                    variant="popover"
                    onClose={() => setShowInviteMenu(false)}
                  />
                )}
              </div>
            )}

            <button
              onClick={() => setDrawerTab(drawerTab === 'participants' ? null : 'participants')}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-[#E2DFD7] px-2 text-xs font-medium hover:bg-[#F1EFEA]"
              title="Participants"
            >
              <Users className="h-3.5 w-3.5" />
              <span>{admittedParticipants.length}</span>
            </button>

            <button
              onClick={() => sendWs({ type: 'LEAVE_EARLY' })}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-[#E2DFD7] px-2 sm:px-2.5 text-xs font-medium hover:bg-[#F1EFEA]"
              title="Leave & Download"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Leave</span>
            </button>

            {isCreator && (
              <button
                onClick={() => sendWs({ type: 'END_ROOM' })}
                className="hidden xl:inline-flex h-8 items-center rounded-md bg-[#B91C1C] px-2.5 text-xs font-medium text-white hover:bg-red-800"
              >
                End class
              </button>
            )}
          </div>
        </div>

        {/* Row 2: Dedicated Full-Width Numbered Class Materials Strip + Private Files View Strip */}
        <div className="flex items-center justify-between gap-2 border-t border-[#E2DFD7] bg-[#F8F7F4] px-2.5 py-1.5 sm:px-4 3xl:px-6">
          <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
            {store.documents.map((doc, idx) => {
              const isLive = !openPrivateFile && activeDoc.id === doc.id;
              return (
                <div
                  key={doc.id}
                  className={`inline-flex shrink-0 items-center rounded-md text-xs font-medium transition ${
                    isLive
                      ? 'bg-[#18181B] text-white'
                      : 'border border-[#E2DFD7] bg-white text-[#52525B] hover:text-[#18181B]'
                  }`}
                >
                  <button
                    onClick={() => {
                      handleClosePrivateFile();
                      handleChangePanelDoc(store.panels[0]?.panelId ?? 'p1', doc.id, 1);
                    }}
                    title={doc.title}
                    className="inline-flex cursor-pointer items-center gap-1.5 px-2.5 py-1"
                  >
                    <span className="max-w-[120px] truncate sm:max-w-[180px]">
                      {idx + 1}. {doc.kind === 'whiteboard' ? 'Whiteboard' : doc.title}
                    </span>
                    {isLive && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />}
                  </button>
                  {canEdit && doc.kind !== 'whiteboard' && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (window.confirm(`Remove "${doc.title}" from class materials?`)) {
                          sendWs({ type: 'DELETE_DOCUMENT', docId: doc.id });
                        }
                      }}
                      title={`Delete ${doc.title}`}
                      className={`mr-1 cursor-pointer rounded p-0.5 transition ${
                        isLive
                          ? 'text-zinc-300 hover:bg-white/15 hover:text-white'
                          : 'text-[#71717A] hover:bg-red-50 hover:text-red-600'
                      }`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}

            {/* Divider + User's Own Private Files View Pills (100% local, invisible to everyone else) */}
            <span className="mx-0.5 h-4 w-px shrink-0 bg-[#D4D0C5]" />
            {privateFiles.map((pf) => {
              const isSelected = openPrivateFile?.file.id === pf.id;
              return (
                <div
                  key={pf.id}
                  className={`inline-flex shrink-0 items-center rounded-md text-xs font-medium transition ${
                    isSelected
                      ? 'bg-emerald-700 text-white'
                      : 'border border-emerald-200 bg-emerald-50/70 text-emerald-900 hover:bg-emerald-100/80'
                  }`}
                >
                  <button
                    onClick={() => handleOpenPrivateFile(pf)}
                    title={`Private file (only you can see): ${pf.name}`}
                    className="inline-flex cursor-pointer items-center gap-1.5 px-2.5 py-1"
                  >
                    <Lock className="h-3 w-3 shrink-0" />
                    <span className="max-w-[120px] truncate sm:max-w-[170px]">{pf.name}</span>
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      if (window.confirm(`Delete private file "${pf.name}" from this device?`)) {
                        void handleDeletePrivateFile(pf.id);
                      }
                    }}
                    title={`Delete private file ${pf.name}`}
                    className={`mr-1 cursor-pointer rounded p-0.5 transition ${
                      isSelected
                        ? 'text-emerald-100 hover:bg-white/15 hover:text-white'
                        : 'text-emerald-700 hover:bg-red-50 hover:text-red-600'
                    }`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
            <label
              title="Add a private file stored only on your device (hidden from host, editors & peers)"
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-dashed border-emerald-300 bg-white px-2 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-50"
            >
              <Lock className="h-3 w-3" /> + Private
              <input type="file" className="hidden" onChange={handleAddPrivateFile} />
            </label>
          </div>

          {canEdit && (
            <div className="relative shrink-0">
              {/* Inline upload chips on >=1280px (Desktop / 4K), compact "+ Add" menu on <1280px */}
              <div className="hidden 2xl:flex items-center gap-1.5">
                <label className="cursor-pointer rounded-md border border-[#E2DFD7] bg-white px-2.5 py-1 text-xs font-medium hover:bg-[#F1EFEA]">
                  <Upload className="mr-1 inline h-3 w-3" /> PDF
                  <input type="file" accept="application/pdf" className="hidden" onChange={(e) => handleUploadMaterial(e, 'pdf')} />
                </label>
                <label className="cursor-pointer rounded-md border border-[#E2DFD7] bg-white px-2.5 py-1 text-xs font-medium hover:bg-[#F1EFEA]">
                  <ImageIcon className="mr-1 inline h-3 w-3" /> Image
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => handleUploadMaterial(e, 'image')} />
                </label>
                <label className="cursor-pointer rounded-md border border-[#E2DFD7] bg-white px-2.5 py-1 text-xs font-medium hover:bg-[#F1EFEA]">
                  <VideoIcon className="mr-1 inline h-3 w-3" /> Video
                  <input type="file" accept="video/*" className="hidden" onChange={(e) => handleUploadMaterial(e, 'video')} />
                </label>
                <label className="cursor-pointer rounded-md border border-[#E2DFD7] bg-white px-2.5 py-1 text-xs font-medium hover:bg-[#F1EFEA]">
                  <Upload className="mr-1 inline h-3 w-3" /> Others
                  <input type="file" className="hidden" onChange={(e) => handleUploadMaterial(e, 'other')} />
                </label>
              </div>

              <div className="2xl:hidden">
                <button
                  onClick={() => {
                    setShowAddMenu((v) => !v);
                    setShowHostMenu(false);
                  }}
                  className="inline-flex items-center gap-1 rounded-md bg-[#2563EB] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                >
                  <Plus className="h-3.5 w-3.5" /> Add
                </button>
                {showAddMenu && (
                  <div
                    className={`absolute right-0 top-9 z-40 w-44 space-y-1 rounded-xl border p-1.5 text-xs shadow-lg ${
                      store.boardTheme === 'dark'
                        ? 'border-zinc-700 bg-zinc-900 text-zinc-100'
                        : 'border-[#E2DFD7] bg-white text-[#18181B]'
                    }`}
                  >
                    <label
                      className={`flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 ${
                        store.boardTheme === 'dark' ? 'hover:bg-zinc-800' : 'hover:bg-[#F1EFEA]'
                      }`}
                    >
                      <Upload className="h-3.5 w-3.5 text-[#2563EB]" /> Upload PDF
                      <input type="file" accept="application/pdf" className="hidden" onChange={(e) => { setShowAddMenu(false); void handleUploadMaterial(e, 'pdf'); }} />
                    </label>
                    <label
                      className={`flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 ${
                        store.boardTheme === 'dark' ? 'hover:bg-zinc-800' : 'hover:bg-[#F1EFEA]'
                      }`}
                    >
                      <ImageIcon className="h-3.5 w-3.5 text-[#2563EB]" /> Upload Image
                      <input type="file" accept="image/*" className="hidden" onChange={(e) => { setShowAddMenu(false); void handleUploadMaterial(e, 'image'); }} />
                    </label>
                    <label
                      className={`flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 ${
                        store.boardTheme === 'dark' ? 'hover:bg-zinc-800' : 'hover:bg-[#F1EFEA]'
                      }`}
                    >
                      <VideoIcon className="h-3.5 w-3.5 text-[#2563EB]" /> Upload Video
                      <input type="file" accept="video/*" className="hidden" onChange={(e) => { setShowAddMenu(false); void handleUploadMaterial(e, 'video'); }} />
                    </label>
                    <label
                      className={`flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 ${
                        store.boardTheme === 'dark' ? 'hover:bg-zinc-800' : 'hover:bg-[#F1EFEA]'
                      }`}
                    >
                      <Upload className="h-3.5 w-3.5 text-[#2563EB]" /> Any Other File
                      <input type="file" className="hidden" onChange={(e) => { setShowAddMenu(false); void handleUploadMaterial(e, 'other'); }} />
                    </label>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </header>

      {editRequest && isCreator && (
        <div className="flex items-center justify-between bg-[#EFF6FF] px-4 py-1.5 text-xs text-[#18181B] border-b border-[#E2DFD7]">
          <span>
            <strong>{editRequest.displayName}</strong> is requesting editing access.
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                sendWs({
                  type: 'TOGGLE_EDIT',
                  participantId: editRequest.participantId,
                  canEdit: true,
                });
                setEditRequest(null);
              }}
              className="rounded bg-[#2563EB] px-2.5 py-0.5 font-semibold text-white"
            >
              Grant
            </button>
            <button onClick={() => setEditRequest(null)} className="text-[#52525B]">
              Dismiss
            </button>
          </div>
        </div>
      )}
      {templateRequest && isCreator && (
        <div className="flex items-center justify-between border-b border-[#E2DFD7] bg-[#EFF6FF] px-4 py-1.5 text-xs text-[#18181B]">
          <span>
            <strong>{templateRequest.requesterName}</strong> wants to switch the shared board to{' '}
            <strong className="capitalize">{templateRequest.template}</strong>.
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                sendWs({
                  type: 'BOARD_TEMPLATE_DECIDE',
                  requesterId: templateRequest.requesterId,
                  template: templateRequest.template,
                  approved: true,
                });
                setTemplateRequest(null);
              }}
              className="cursor-pointer rounded bg-[#15803D] px-2.5 py-0.5 font-semibold text-white hover:bg-emerald-700"
            >
              Approve
            </button>
            <button
              onClick={() => {
                sendWs({
                  type: 'BOARD_TEMPLATE_DECIDE',
                  requesterId: templateRequest.requesterId,
                  template: templateRequest.template,
                  approved: false,
                });
                setTemplateRequest(null);
              }}
              className="cursor-pointer text-[#52525B] hover:text-[#18181B]"
            >
              Decline
            </button>
          </div>
        </div>
      )}
      {store.bannerNotice && (
        <div className="flex items-center justify-between bg-[#FFFBEB] px-4 py-1.5 text-xs text-[#B45309] border-b border-[#E2DFD7]">
          <span>{store.bannerNotice}</span>
          <button onClick={() => store.setBannerNotice(null)} className="font-semibold">
            Dismiss
          </button>
        </div>
      )}

      {/* Main Workspace + Collapsible Side Drawer */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <main
          ref={mainScrollRef}
          className={`relative flex min-h-0 flex-1 flex-col overflow-hidden p-2 sm:p-3 transition-colors ${
            store.boardTheme === 'dark' ? 'bg-[#0F0F12]' : 'bg-[#F8F7F4]'
          }`}
        >
          {/* Compact Editing Toolbar (available to Creator & Editors in both Follow Mode and Free View!) */}
          {canEdit && (
            <div
              className={`no-scrollbar mb-2 flex shrink-0 max-w-full items-center gap-1 overflow-x-auto rounded-lg border p-1 shadow-xs sm:inline-flex ${
                store.boardTheme === 'dark'
                  ? 'border-zinc-800 bg-[#1B1B20] text-zinc-100'
                  : 'border-[#E2DFD7] bg-white text-[#18181B]'
              }`}
            >
              {[
                { id: 'select', icon: MousePointer2, label: 'Select, Move & Edit Text' },
                { id: 'pen', icon: PenTool, label: 'Pen' },
                { id: 'highlighter', icon: Highlighter, label: 'Highlighter' },
                { id: 'arrow', icon: ArrowUpRight, label: 'Arrow' },
                { id: 'rect', icon: Square, label: 'Rectangle' },
                { id: 'text', icon: Type, label: 'Text label (click existing label to edit)' },
                { id: 'eraser', icon: Eraser, label: 'Eraser' },
                { id: 'laser', icon: Sparkles, label: 'Laser' },
              ].map((t) => (
                <button
                  key={t.id}
                  onClick={() => store.setTool(t.id as any)}
                  title={t.label}
                  className={`cursor-pointer rounded-md p-2 text-xs ${
                    store.tool === t.id
                      ? store.boardTheme === 'dark'
                        ? 'bg-blue-500/20 text-blue-400'
                        : 'bg-[#EFF6FF] text-[#2563EB]'
                      : store.boardTheme === 'dark'
                      ? 'text-zinc-300 hover:bg-zinc-800'
                      : 'text-[#52525B] hover:bg-[#F1EFEA]'
                  }`}
                >
                  <t.icon className="h-4 w-4" />
                </button>
              ))}
              <div className={`mx-1 h-4 w-px ${store.boardTheme === 'dark' ? 'bg-zinc-700' : 'bg-[#E2DFD7]'}`} />
              {['#18181B', '#2563EB', '#DC2626', '#16A34A'].map((c) => {
                const displayColor =
                  store.boardTheme === 'dark' && c === '#18181B' ? '#F4F4F5' : c;
                return (
                  <button
                    key={c}
                    onClick={() => store.setColor(c)}
                    className={`h-5 w-5 shrink-0 cursor-pointer rounded-full border ${
                      store.color === c
                        ? 'ring-2 ring-[#2563EB] ring-offset-1'
                        : store.boardTheme === 'dark'
                        ? 'border-zinc-600'
                        : 'border-[#E2DFD7]'
                    }`}
                    style={{ backgroundColor: displayColor }}
                  />
                );
              })}
              <div className={`mx-1 h-4 w-px shrink-0 ${store.boardTheme === 'dark' ? 'bg-zinc-700' : 'bg-[#E2DFD7]'}`} />
              {store.tool === 'text' ? (
                <div
                  title="Text label font size"
                  className="inline-flex shrink-0 items-center gap-1.5 px-1 text-[11px]"
                >
                  <span className="text-[10px] font-semibold opacity-75">Text</span>
                  <input
                    type="range"
                    min={10}
                    max={56}
                    step={2}
                    value={store.fontSize}
                    onChange={(e) => store.setFontSize(Number(e.target.value))}
                    className="h-1.5 w-20 cursor-pointer accent-[#2563EB]"
                  />
                  <span className="w-8 font-mono text-[10px] font-semibold">
                    {store.fontSize}px
                  </span>
                </div>
              ) : (
                <div
                  title="Pen, highlighter, arrow & rectangle thickness"
                  className="inline-flex shrink-0 items-center gap-1.5 px-1 text-[11px]"
                >
                  <span className="text-[10px] font-semibold opacity-75">Size</span>
                  {[2, 4, 8, 14].map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => store.setStrokeSize(sz)}
                      title={`${sz}px thickness`}
                      className={`flex h-6 w-6 cursor-pointer items-center justify-center rounded ${
                        store.strokeSize === sz
                          ? store.boardTheme === 'dark'
                            ? 'bg-blue-500/25 text-blue-300'
                            : 'bg-[#EFF6FF] text-[#2563EB]'
                          : store.boardTheme === 'dark'
                          ? 'hover:bg-zinc-800'
                          : 'hover:bg-[#F1EFEA]'
                      }`}
                    >
                      <span
                        className="rounded-full bg-current"
                        style={{
                          width: `${Math.min(14, Math.max(3, sz))}px`,
                          height: `${Math.min(14, Math.max(3, sz))}px`,
                        }}
                      />
                    </button>
                  ))}
                  <input
                    type="range"
                    min={1}
                    max={28}
                    step={1}
                    value={store.strokeSize}
                    onChange={(e) => store.setStrokeSize(Number(e.target.value))}
                    className="h-1.5 w-16 cursor-pointer accent-[#2563EB]"
                  />
                  <span className="w-7 font-mono text-[10px] font-semibold">
                    {store.strokeSize}px
                  </span>
                </div>
              )}
              <button
                onClick={() => {
                  if (!useRoomStore.getState().undoStagedOperation()) {
                    sendWs({ type: 'OP_UNDO' });
                  }
                }}
                title="Undo my last action (Ctrl+Z)"
                className={`ml-1 cursor-pointer rounded-md p-2 ${
                  store.boardTheme === 'dark'
                    ? 'text-zinc-300 hover:bg-zinc-800'
                    : 'text-[#52525B] hover:bg-[#F1EFEA]'
                }`}
              >
                <Undo2 className="h-4 w-4" />
              </button>
              <button
                onClick={() => {
                  if (!useRoomStore.getState().redoStagedOperation()) {
                    sendWs({ type: 'OP_REDO' });
                  }
                }}
                title="Redo my last undone action (Ctrl+Y / Ctrl+Shift+Z)"
                className={`cursor-pointer rounded-md p-2 ${
                  store.boardTheme === 'dark'
                    ? 'text-zinc-300 hover:bg-zinc-800'
                    : 'text-[#52525B] hover:bg-[#F1EFEA]'
                }`}
              >
                <Redo2 className="h-4 w-4" />
              </button>
              <div className={`mx-1 h-4 w-px shrink-0 ${store.boardTheme === 'dark' ? 'bg-zinc-700' : 'bg-[#E2DFD7]'}`} />
              <button
                type="button"
                onClick={() => store.setDraftMode(!store.draftMode)}
                title={
                  store.draftMode
                    ? 'Private Draft Mode ON — Your edits stay hidden from Creator & Students while you see live collaborative updates. Click to switch to Live Direct.'
                    : 'Live Direct Mode ON — Your edits reflect live to everyone immediately. Click to switch to Private Draft Mode.'
                }
                className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
                  store.draftMode
                    ? store.boardTheme === 'dark'
                      ? 'border-violet-500/50 bg-violet-950/50 text-violet-200 hover:bg-violet-900/60'
                      : 'border-violet-300 bg-violet-50 text-violet-800 hover:bg-violet-100'
                    : store.boardTheme === 'dark'
                    ? 'border-emerald-500/50 bg-emerald-950/50 text-emerald-200 hover:bg-emerald-900/60'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                }`}
              >
                {store.draftMode ? (
                  <>
                    <EyeOff className="h-3.5 w-3.5" />
                    Private Draft
                  </>
                ) : (
                  <>
                    <Radio className="h-3.5 w-3.5" />
                    Live Direct
                  </>
                )}
              </button>
              <div className={`mx-1 h-4 w-px ${store.boardTheme === 'dark' ? 'bg-zinc-700' : 'bg-[#E2DFD7]'}`} />
              <select
                value={store.boardTemplate}
                onChange={(e) => {
                  const nextTemplate = e.target.value as 'blank' | 'dot' | 'grid' | 'ruled' | 'cornell';
                  if (isCreator) {
                    store.setBoardTemplate(nextTemplate);
                  }
                  sendWs({ type: 'BOARD_TEMPLATE_SET', template: nextTemplate });
                }}
                title={
                  isCreator
                    ? 'Shared whiteboard paper template'
                    : 'Request shared whiteboard paper template (requires creator approval)'
                }
                className={`rounded border px-2 py-1 text-[11px] font-medium ${
                  store.boardTheme === 'dark'
                    ? 'border-zinc-700 bg-zinc-900 text-zinc-100 [color-scheme:dark]'
                    : 'border-[#E2DFD7] bg-[#F8F7F4] text-[#18181B] [color-scheme:light]'
                }`}
              >
                <option value="blank" className={store.boardTheme === 'dark' ? 'bg-zinc-900 text-zinc-100' : 'bg-white text-[#18181B]'}>Blank</option>
                <option value="dot" className={store.boardTheme === 'dark' ? 'bg-zinc-900 text-zinc-100' : 'bg-white text-[#18181B]'}>Dot grid</option>
                <option value="grid" className={store.boardTheme === 'dark' ? 'bg-zinc-900 text-zinc-100' : 'bg-white text-[#18181B]'}>Square grid</option>
                <option value="ruled" className={store.boardTheme === 'dark' ? 'bg-zinc-900 text-zinc-100' : 'bg-white text-[#18181B]'}>Ruled</option>
                <option value="cornell" className={store.boardTheme === 'dark' ? 'bg-zinc-900 text-zinc-100' : 'bg-white text-[#18181B]'}>Cornell notes</option>
              </select>
              <button
                onClick={() => store.setBoardTheme(store.boardTheme === 'dark' ? 'paper' : 'dark')}
                title={store.boardTheme === 'dark' ? 'Switch whiteboard to Day Paper' : 'Switch whiteboard to 2AM Dark Mode'}
                className={`cursor-pointer rounded-md p-2 text-xs ${
                  store.boardTheme === 'dark'
                    ? 'bg-zinc-800 text-amber-300 hover:bg-zinc-700'
                    : 'text-[#52525B] hover:bg-[#F1EFEA]'
                }`}
              >
                {store.boardTheme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
            </div>
          )}

          {/* Private Draft Decision Bar: Show to Others vs Don't Show */}
          {canEdit &&
            !openPrivateFile &&
            (store.stagedOps.length > 0 || Object.keys(store.stagedDocEdits).length > 0) &&
            (() => {
              const stagedCount =
                store.stagedOps.length + Object.keys(store.stagedDocEdits).length;
              const stagedDocIds = Array.from(
                new Set([
                  ...store.stagedOps.map((o) => o.docId),
                  ...Object.keys(store.stagedDocEdits),
                ])
              );
              const blockingCollab = stagedDocIds
                .map((id) => store.docCollab[id])
                .find(
                  (c) =>
                    c &&
                    c.mode !== 'concurrent' &&
                    c.holderId &&
                    c.holderId !== store.me?.id
                );

              return (
                <div
                  className={`mb-2 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-xs shadow-xs ${
                    store.boardTheme === 'dark'
                      ? 'border-violet-500/40 bg-violet-950/40 text-violet-100'
                      : 'border-violet-300 bg-violet-50 text-violet-950'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-violet-600 px-2 py-0.5 text-[10px] font-bold text-white">
                      <EyeOff className="h-2.5 w-2.5" />
                      Private Draft ({stagedCount})
                    </span>
                    <span>
                      Hidden from Creator &amp; Students while you still see live collaborative works.
                      {blockingCollab
                        ? ` (${blockingCollab.holderName || 'Member'} is currently holding the turn — wait for Stop Turn to show.)`
                        : ' Ready to share your work?'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={Boolean(blockingCollab)}
                      onClick={() => {
                        const { ops, docEdits } = store.consumeStagedDraftsForPublish();
                        for (const op of ops) {
                          sendWs({
                            type: 'OP_COMMIT',
                            opId: op.opId,
                            docId: op.docId,
                            docVersion: op.docVersion,
                            page: op.page,
                            kind: op.kind,
                            payload: op.payload,
                          });
                        }
                        for (const [docId, edit] of Object.entries(docEdits)) {
                          const { updatedAt: _u, ...syncPayload } = edit;
                          sendWs({
                            type: 'DOC_CONTENT_SYNC',
                            docId,
                            ...syncPayload,
                            isTable: Boolean(syncPayload.isTable),
                          });
                        }
                      }}
                      title={
                        blockingCollab
                          ? `Wait for ${blockingCollab.holderName || 'active member'} to Stop Turn before publishing`
                          : 'Publish your work so Creator, Editors, and Students see it live'
                      }
                      className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Eye className="h-3 w-3" />
                      Show to Others
                    </button>
                    <button
                      type="button"
                      onClick={() => store.discardStagedDrafts()}
                      title="Discard your private draft and keep seeing collaborative works from others"
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold ${
                        store.boardTheme === 'dark'
                          ? 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800'
                          : 'border-[#E2DFD7] bg-white text-[#52525B] hover:bg-[#F1EFEA]'
                      }`}
                    >
                      <X className="h-3 w-3" />
                      Don&apos;t Show
                    </button>
                  </div>
                </div>
              );
            })()}

          {/* 1-4 Panel Collaborative Grid (scales from 320px phone -> 4K/TV, independent scrollbars per panel) */}
          <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col gap-3 3xl:max-w-[1520px] 4xl:max-w-[1840px] 5xl:max-w-[2300px]">
            {isScreenShareActive && (
              lowDataMode && !isCreator ? (
                <div className="rounded-xl border border-[#15803D]/30 bg-[#F0FDF4] p-4 text-xs text-[#15803D]">
                  <strong>Low-Data Mode Active:</strong> Live screen video is paused to save ~87%
                  cellular data. Screen audio, whiteboard ink, PDFs, and Q&amp;A stay live.{' '}
                  <button
                    onClick={() => setLowDataMode(false)}
                    className="ml-1 underline font-semibold"
                  >
                    Resume video
                  </button>
                </div>
              ) : (
                <ScreenShareSurface
                  stream={screenStream}
                  isCreator={isCreator}
                  onStopShare={isCreator ? stopScreenShare : undefined}
                />
              )
            )}
            {openPrivateFile ? (
              <div
                className={`flex h-full min-h-0 flex-1 flex-col overflow-hidden rounded-xl border shadow-sm ${
                  store.boardTheme === 'dark'
                    ? 'border-emerald-800 bg-[#141417]'
                    : 'border-emerald-200 bg-white'
                }`}
              >
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-emerald-900/15 bg-emerald-950 px-3.5 py-2 text-xs text-white">
                  <div className="flex items-center gap-2 min-w-0">
                    <Lock className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span className="font-semibold">Private Files View</span>
                    <span className="text-emerald-200/80">·</span>
                    <span className="truncate text-emerald-100">{openPrivateFile.file.name}</span>
                    <span className="hidden sm:inline rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-medium text-emerald-200">
                      Only visible to you
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-white/20">
                      <Plus className="h-3 w-3" /> Add private
                      <input type="file" className="hidden" onChange={handleAddPrivateFile} />
                    </label>
                    <button
                      onClick={handleClosePrivateFile}
                      className="cursor-pointer rounded-md bg-white px-2.5 py-1 text-[11px] font-semibold text-[#18181B] hover:bg-emerald-50"
                    >
                      Back to Class View
                    </button>
                  </div>
                </div>
                <div className="min-h-0 flex-1 overflow-auto">
                  <UniversalFileSurface
                    url={openPrivateFile.objectUrl}
                    filename={openPrivateFile.file.name}
                    darkMode={store.boardTheme === 'dark'}
                  />
                </div>
              </div>
            ) : (
              <PanelGrid
                roomId={roomId}
                panelCount={store.panelCount}
                panels={store.panels}
                documents={store.documents}
                docEdits={store.docEdits}
                stagedDocEdits={store.stagedDocEdits}
                docCollab={store.docCollab}
                draftMode={store.draftMode}
                myParticipantId={store.me?.id}
                presenterScrolls={store.presenterScrolls}
                followPresenter={store.followPresenter}
                remoteCursors={Object.values(remoteCursors)}
                isCreator={isCreator}
                canEdit={canEdit}
                focusedPanelId={focusedPanelId}
                onToggleFocus={setFocusedPanelId}
                onChangePanelDoc={handleChangePanelDoc}
                onCommitOp={(op) => sendWs({ type: 'OP_COMMIT', ...op })}
                onMoveOp={(opId, dx, dy) => sendWs({ type: 'OP_MOVE', opId, dx, dy })}
                onLiveDraw={(docId, docVersion, page, kind, payload) =>
                  sendWs({ type: 'LIVE_DRAW', docId, docVersion, page, kind, payload })
                }
                onCursorMove={(docId, page, x, y, isLaser) =>
                  sendWs({ type: 'CURSOR_MOVE', docId, page, x, y, isLaser })
                }
                onAskPin={(docId, _docVersion, page, x, y) => {
                  store.setActiveView(docId, page);
                  setPendingPin({ x, y });
                  setDrawerTab('qa');
                }}
                onRequestFollow={() => store.setFollowPresenter(true)}
                onSetDocCollabMode={(docId, mode) =>
                  sendWs({ type: 'DOC_COLLAB_MODE_SET', docId, mode })
                }
                onDocTurnAction={(docId, action) =>
                  sendWs({ type: 'DOC_TURN_ACTION', docId, action })
                }
                onSyncDocEdit={(docId, edit) => {
                  const liveState = useRoomStore.getState();
                  if (liveState.draftMode) {
                    const base = liveState.stagedDocEdits[docId] ?? liveState.docEdits[docId];
                    store.setStagedDocEdit(docId, {
                      ...base,
                      ...edit,
                      isTable: Boolean(edit.isTable ?? base?.isTable),
                      updatedAt: Date.now(),
                    });
                    return;
                  }
                  store.setDocEdit(docId, { ...edit, updatedAt: Date.now() });
                  sendWs({ type: 'DOC_CONTENT_SYNC', docId, ...edit });
                }}
                onPresenterScroll={(panelId, docId, scrollRatioY, scrollRatioX, zoom) => {
                  // Only 1st Grid (p1 / p1:inner) is the Shared Live Board broadcast to followers
                  if (!panelId.startsWith('p1')) return;
                  store.setPresenterScroll(panelId, {
                    docId,
                    scrollRatioY,
                    scrollRatioX,
                    zoom:
                      typeof zoom === 'number'
                        ? zoom
                        : store.presenterScrolls[panelId]?.docId === docId
                        ? store.presenterScrolls[panelId]?.zoom
                        : undefined,
                    updatedAt: Date.now(),
                  });
                  sendWs({
                    type: 'PRESENTER_SCROLL',
                    panelId,
                    docId,
                    scrollRatioY,
                    scrollRatioX,
                    ...(typeof zoom === 'number'
                      ? { zoom }
                      : typeof store.presenterScrolls[panelId]?.zoom === 'number'
                      ? { zoom: store.presenterScrolls[panelId]?.zoom }
                      : {}),
                  });
                }}
                renderMediaPanel={(_panel, doc) =>
                  doc.kind === 'video' && doc.r2_key ? (
                    <VideoSurface
                      url={`/api/rooms/${roomId}/media?key=${encodeURIComponent(doc.r2_key)}`}
                      isCreator={isCreator}
                      syncState={videoSyncMap[doc.id]}
                      onSyncChange={(isPlaying, currentTime) =>
                        sendWs({ type: 'VIDEO_SYNC', docId: doc.id, isPlaying, currentTime })
                      }
                      onAskAtTimestamp={(seconds) => {
                        store.setActiveView(doc.id, 1);
                        setPendingVideoTs(seconds);
                        setDrawerTab('qa');
                      }}
                    />
                  ) : null
                }
              />
            )}
          </div>

          {liveCaption && showCaptions && (
            <div className="fixed bottom-16 left-1/2 z-20 flex max-w-xl -translate-x-1/2 items-center gap-3 rounded-lg bg-[#18181B]/90 px-4 py-2 text-xs text-white shadow-lg">
              <span>{liveCaption}</span>
              <button
                onClick={() => setShowCaptions(false)}
                className="text-[10px] text-zinc-400 hover:text-white"
              >
                Hide
              </button>
            </div>
          )}

          {/* Responsive Student Freedom Bar: Edge-to-edge Thumb Dock on Mobile, Floating Pill on Tablet/Desktop/4K */}
          <div className="fixed inset-x-0 bottom-0 z-20 flex items-center justify-around gap-1 border-t border-[#E2DFD7] bg-white/95 px-2 py-2 backdrop-blur-sm lg:inset-x-auto lg:bottom-4 lg:left-1/2 lg:-translate-x-1/2 lg:justify-center lg:gap-1.5 lg:rounded-full lg:border lg:px-3 lg:py-1.5 lg:shadow-md">
            <button
              onClick={() => {
                store.setTool('ask_pin');
                setDrawerTab('qa');
                setUnreadQaCount(0);
              }}
              className="relative inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white sm:px-3.5"
            >
              <HelpCircle className="h-3.5 w-3.5" /> Ask
              {unreadQaCount > 0 && (
                <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
                  {unreadQaCount > 9 ? '9+' : unreadQaCount}
                </span>
              )}
            </button>
            <button
              onClick={() => setDrawerTab('notes')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-medium hover:bg-[#F1EFEA] sm:px-3"
            >
              <StickyNote className="h-3.5 w-3.5" /> <span className="hidden xs:inline">Notes</span><span className="hidden md:inline"> (Private)</span>
            </button>
            {!isCreator && (
              <button
                onClick={() => {
                  const next = !store.followPresenter;
                  if (next) handleClosePrivateFile();
                  store.setFollowPresenter(next);
                }}
                title={
                  store.followPresenter
                    ? 'Following presenter live — click to explore in Free View'
                    : 'Free View — click to snap smoothly back to presenter live flow'
                }
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                  store.followPresenter
                    ? 'bg-[#F0FDF4] text-[#15803D] border border-[#15803D]/25 hover:bg-emerald-100'
                    : 'bg-[#EFF6FF] text-[#2563EB] border border-[#2563EB]/30 hover:bg-blue-100'
                }`}
              >
                <Radio className="h-3.5 w-3.5" />
                {store.followPresenter ? 'Following' : 'Follow Live'}
              </button>
            )}
            {!canEdit && !isCreator && (
              <button
                onClick={() => {
                  sendWs({ type: 'REQUEST_EDIT' });
                  store.setBannerNotice('Editing request sent to the creator.');
                }}
                className="hidden sm:inline-flex min-h-[38px] items-center gap-1 rounded-full border border-[#2563EB]/30 bg-[#EFF6FF] px-3 py-1.5 text-xs font-medium text-[#2563EB]"
              >
                Request edit
              </button>
            )}
            <button
              onClick={() => sendWs({ type: 'SLOW_DOWN' })}
              title="Anonymously signal the host that you need more time"
              className="inline-flex min-h-[38px] items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-medium text-[#B45309] hover:bg-[#FFFBEB] sm:px-3"
            >
              <span className="sm:hidden">Slow</span>
              <span className="hidden sm:inline">Need more time</span>
            </button>
            <button
              onClick={() => navigate(`/export/${roomId}`)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-medium hover:bg-[#F1EFEA] sm:px-3"
            >
              <Download className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Download</span>
            </button>
          </div>
        </main>

        {/* Responsive Drawer: Slide-Up Bottom Sheet on Mobile (<768px), Right Dock on Tablet/Desktop/4K (>=768px) */}
        {drawerTab && (
          <>
            <div
              onClick={() => setDrawerTab(null)}
              className="fixed inset-0 z-30 bg-black/30 lg:hidden"
            />
            <aside className="fixed inset-x-0 bottom-0 z-40 flex h-[74dvh] flex-col rounded-t-2xl border-t border-[#E2DFD7] bg-white shadow-2xl lg:static lg:z-auto lg:h-auto lg:w-80 lg:shrink-0 lg:rounded-none lg:border-l lg:border-t-0 lg:shadow-none xl:w-96 4xl:w-[420px]">
              <div className="flex items-center justify-between border-b border-[#E2DFD7] pr-2 text-xs font-medium">
                <div className="flex flex-1">
                  <button
                    onClick={() => setDrawerTab('qa')}
                    className={`flex-1 py-2.5 ${drawerTab === 'qa' ? 'border-b-2 border-[#2563EB] text-[#2563EB]' : 'text-[#52525B]'}`}
                  >
                    <MessageSquare className="mr-1 inline h-3.5 w-3.5" /> Q&amp;A ({store.questions.length})
                  </button>
                  <button
                    onClick={() => setDrawerTab('notes')}
                    className={`flex-1 py-2.5 ${drawerTab === 'notes' ? 'border-b-2 border-[#2563EB] text-[#2563EB]' : 'text-[#52525B]'}`}
                  >
                    <FileText className="mr-1 inline h-3.5 w-3.5" /> Notes
                  </button>
                  <button
                    onClick={() => setDrawerTab('participants')}
                    className={`flex-1 py-2.5 ${drawerTab === 'participants' ? 'border-b-2 border-[#2563EB] text-[#2563EB]' : 'text-[#52525B]'}`}
                  >
                    <Users className="mr-1 inline h-3.5 w-3.5" /> People
                  </button>
                </div>
                <button
                  onClick={() => setDrawerTab(null)}
                  title="Close panel"
                  className="rounded-md p-1.5 text-[#52525B] hover:bg-[#F1EFEA]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

            {drawerTab === 'qa' && (
              <div className="flex flex-1 flex-col overflow-hidden p-3">
                <ConceptPollPanel
                  polls={polls}
                  canManage={isCreator || canEdit}
                  onCreatePoll={(question, options) =>
                    sendWs({ type: 'POLL_CREATE', question, options })
                  }
                  onVote={(pollId, optionIndex) =>
                    sendWs({ type: 'POLL_VOTE', pollId, optionIndex })
                  }
                  onReveal={(pollId, correctIndex) =>
                    sendWs({ type: 'POLL_REVEAL', pollId, correctIndex })
                  }
                  onClosePoll={(pollId) => sendWs({ type: 'POLL_CLOSE', pollId })}
                />
                <div className="mb-2 flex gap-1 text-[11px] font-medium">
                  {(['unanswered', 'supported', 'mine'] as const).map((f) => (
                    <button
                      key={f}
                      onClick={() => setQaFilter(f)}
                      className={`rounded px-2 py-1 ${qaFilter === f ? 'bg-[#18181B] text-white' : 'bg-[#F1EFEA] text-[#52525B]'}`}
                    >
                      {f === 'unanswered' ? 'Needs help' : f === 'supported' ? 'All' : 'My questions'}
                    </button>
                  ))}
                </div>

                <div className="flex-1 space-y-2.5 overflow-y-auto pr-1">
                  {filteredQuestions.map((q) => {
                    const qReplies = store.replies.filter((r) => r.question_id === q.id);
                    const flags = flagCounts[q.id] ?? 0;
                    if (flags >= 3) {
                      return (
                        <div key={q.id} className="rounded-lg border border-[#E2DFD7] bg-[#F1EFEA] p-2.5 text-xs text-[#52525B]">
                          Post collapsed by peer flags ({flags}).{' '}
                          <button
                            onClick={() => setFlagCounts((p) => ({ ...p, [q.id]: 0 }))}
                            className="underline text-[#18181B]"
                          >
                            Reveal
                          </button>
                        </div>
                      );
                    }
                    return (
                      <div key={q.id} className="rounded-lg border border-[#E2DFD7] bg-[#F8F7F4] p-3 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold">
                            {q.is_anonymous ? 'Anonymous' : q.author_display}
                          </span>
                          <div className="flex items-center gap-2 text-[#52525B]">
                            <span>Page {q.page}</span>
                            <button
                              onClick={() => sendWs({ type: 'FLAG_QUESTION', questionId: q.id })}
                              title="Flag spam"
                              className="text-[10px] hover:text-[#B91C1C]"
                            >
                              Flag
                            </button>
                            {isCreator && (
                              <button
                                onClick={() =>
                                  sendWs({ type: 'MUTE_QUESTION_AUTHOR', questionId: q.id })
                                }
                                title="Mute this author without unmasking identity"
                                className="text-[10px] text-[#B91C1C] hover:underline"
                              >
                                Mute
                              </button>
                            )}
                          </div>
                        </div>
                        <p className="mt-1.5 text-sm text-[#18181B]">
                          <RichMathText text={q.body} />
                        </p>
                        {q.attachment_r2_key && (
                          <AttachmentPreview roomId={roomId} r2Key={q.attachment_r2_key} />
                        )}

                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <button
                            onClick={() => sendWs({ type: 'QUESTION_SUPPORT', questionId: q.id })}
                            className="inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 border border-[#E2DFD7]"
                          >
                            <ThumbsUp className="h-3 w-3" /> {q.supporter_count}
                          </button>
                          <button
                            onClick={() => setReplyTarget(replyTarget === q.id ? null : q.id)}
                            className="text-[#2563EB] font-medium"
                          >
                            Reply
                          </button>
                          <button
                            onClick={() =>
                              void handleSaveAsFlashcard(
                                `qa:${q.id}`,
                                q.body,
                                qReplies.map((r) => `${r.author_display}: ${r.body}`).join('\n') ||
                                  'Pending answer — review notes'
                              )
                            }
                            title="Turn this Q&A into an offline FSRS flashcard"
                            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium ${
                              savedCardIds.has(`qa:${q.id}`)
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'text-[#52525B] hover:bg-white hover:text-[#18181B]'
                            }`}
                          >
                            <BrainCircuit className="h-3 w-3" />
                            {savedCardIds.has(`qa:${q.id}`) ? 'Card saved' : '+ Card'}
                          </button>
                          {q.isMine && q.resolution_status !== 'understood' && (
                            <button
                              onClick={() =>
                                sendWs({
                                  type: 'QUESTION_RESOLVE',
                                  questionId: q.id,
                                  status: 'understood',
                                })
                              }
                              className="ml-auto inline-flex items-center gap-1 rounded bg-[#F0FDF4] px-2 py-0.5 font-medium text-[#15803D]"
                            >
                              <CheckCircle2 className="h-3 w-3" /> I understand now
                            </button>
                          )}
                        </div>

                        {qReplies.length > 0 && (
                          <div className="mt-2 space-y-1.5 border-t border-[#E2DFD7] pt-2">
                            {qReplies.map((r) => (
                              <div key={r.id} className="text-[#52525B]">
                                <p>
                                  <strong className="text-[#18181B]">{r.author_display}:</strong>{' '}
                                  <RichMathText text={r.body} />
                                </p>
                                {r.attachment_r2_key && (
                                  <AttachmentPreview roomId={roomId} r2Key={r.attachment_r2_key} />
                                )}
                              </div>
                            ))}
                          </div>
                        )}

                        {replyTarget === q.id && (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              if (!replyBody.trim() && !replyAttachmentKey) return;
                              sendWs({
                                type: 'QUESTION_REPLY',
                                questionId: q.id,
                                body: replyBody.trim() || 'Attached file',
                                isAnonymous: false,
                                attachmentR2Key: replyAttachmentKey,
                              });
                              setReplyBody('');
                              setReplyAttachmentKey(null);
                              setReplyTarget(null);
                            }}
                            className="mt-2 space-y-1.5"
                          >
                            {replyAttachmentKey && (
                              <p className="text-[11px] text-[#15803D]">File attached to reply</p>
                            )}
                            <div className="flex gap-1">
                              <input
                                value={replyBody}
                                onChange={(e) => setReplyBody(e.target.value)}
                                placeholder="Write a reply..."
                                className="flex-1 rounded border border-[#E2DFD7] bg-white px-2 py-1 text-xs"
                              />
                              <label className="cursor-pointer rounded border border-[#E2DFD7] bg-white px-2 py-1 text-[11px] font-medium hover:bg-[#F1EFEA]">
                                + File
                                <input
                                  type="file"
                                  className="hidden"
                                  onChange={(e) => handleUploadAttachment(e, 'reply')}
                                />
                              </label>
                              <button className="rounded bg-[#2563EB] px-2.5 py-1 text-white">Send</button>
                            </div>
                          </form>
                        )}
                      </div>
                    );
                  })}
                </div>

                <form onSubmit={handleAskQuestion} className="mt-3 border-t border-[#E2DFD7] pt-3 space-y-2">
                  {pendingPin && (
                    <p className="text-[11px] text-[#2563EB]">
                      Pinned to diagram location ({Math.round(pendingPin.x * 100)}%, {Math.round(pendingPin.y * 100)}%)
                    </p>
                  )}
                  {pendingVideoTs !== null && (
                    <p className="text-[11px] text-[#2563EB]">
                      Pinned to video timestamp ({Math.floor(pendingVideoTs / 60)}:{String(pendingVideoTs % 60).padStart(2, '0')})
                    </p>
                  )}
                  {pendingAttachmentKey && (
                    <p className="text-[11px] text-[#15803D]">File attachment ready</p>
                  )}
                  <textarea
                    rows={2}
                    value={questionBody}
                    onChange={(e) => setQuestionBody(e.target.value)}
                    placeholder="Ask anything immediately..."
                    className="w-full rounded-md border border-[#E2DFD7] p-2 text-xs"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <label className="flex items-center gap-1 text-xs text-[#52525B]">
                        <input
                          type="checkbox"
                          checked={isAnonymous}
                          onChange={(e) => setIsAnonymous(e.target.checked)}
                        />
                        Anonymous
                      </label>
                      <label className="cursor-pointer rounded border border-[#E2DFD7] px-2 py-0.5 text-[11px] font-medium hover:bg-[#F1EFEA]">
                        + Any file
                        <input
                          type="file"
                          className="hidden"
                          onChange={(e) => handleUploadAttachment(e, 'question')}
                        />
                      </label>
                      {myNoteText.trim() && (
                        <button
                          type="button"
                          onClick={() =>
                            setQuestionBody((b) =>
                              b ? `${b}\n\n[From My Notes]: ${myNoteText}` : myNoteText
                            )
                          }
                          className="rounded border border-[#E2DFD7] px-2 py-0.5 text-[11px] font-medium hover:bg-[#F1EFEA]"
                        >
                          + My Notes
                        </button>
                      )}
                    </div>
                    <button
                      type="submit"
                      className="rounded-md bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Post question
                    </button>
                  </div>
                </form>
              </div>
            )}

            {drawerTab === 'notes' && (
              <div className="flex flex-1 flex-col p-3">
                <div className="flex items-center justify-between text-xs text-[#52525B] mb-2">
                  <span>Private to you ({activeDoc.title})</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => {
                        const blob = new Blob([myNoteText], { type: 'text/markdown' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `my-notes-${activeDoc.title}.md`;
                        a.click();
                        URL.revokeObjectURL(url);
                      }}
                      className="rounded border border-[#E2DFD7] px-2 py-0.5 font-medium text-[#18181B] hover:bg-[#F1EFEA]"
                    >
                      Export .md
                    </button>
                    <button
                      onClick={handleSaveBookmark}
                      className="inline-flex items-center gap-1 rounded border border-[#E2DFD7] px-2 py-0.5 font-medium text-[#18181B] hover:bg-[#F1EFEA]"
                    >
                      <Bookmark className="h-3 w-3" /> Bookmark
                    </button>
                    {myNoteText.trim() && (
                      <button
                        onClick={() =>
                          void handleSaveAsFlashcard(
                            `note:${noteKey}`,
                            `${activeDoc.title} (Page ${store.activePage})`,
                            myNoteText
                          )
                        }
                        title="Turn this note into an FSRS flashcard"
                        className="inline-flex items-center gap-1 rounded border border-[#E2DFD7] px-2 py-0.5 font-medium text-[#2563EB] hover:bg-[#EFF6FF]"
                      >
                        <BrainCircuit className="h-3 w-3" /> + Card
                      </button>
                    )}
                  </div>
                </div>
                {isIosNonStandalone && (
                  <p className="mb-2 rounded bg-[#FFFBEB] px-2 py-1 text-[11px] text-[#B45309]">
                    iOS Safari clears web notes after 7 inactive days—tap Export .md or install the app to keep forever.
                  </p>
                )}
                <p className="mb-2 text-[11px] text-[#52525B]">{noteStatus}</p>
                <textarea
                  value={myNoteText}
                  onChange={(e) => handleSaveNote(e.target.value)}
                  placeholder="Write your own private notes for this page. Never shared unless you attach them to a question."
                  className="min-h-[140px] flex-1 rounded-md border border-[#E2DFD7] bg-[#F8F7F4] p-3 text-sm"
                />

                {/* Private Personal Files (100% local IndexedDB — never uploaded or visible to anyone else) */}
                <div className="mt-3 border-t border-[#E2DFD7] pt-2.5">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#18181B]">
                      <Lock className="h-3 w-3 text-[#2563EB]" /> Private Files ({privateFiles.length})
                    </span>
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-[#E2DFD7] bg-white px-2 py-0.5 text-[11px] font-medium text-[#18181B] hover:bg-[#F1EFEA]">
                      <Plus className="h-3 w-3" /> Add private file
                      <input type="file" className="hidden" onChange={handleAddPrivateFile} />
                    </label>
                  </div>
                  <p className="mb-2 text-[10px] text-[#71717A]">
                    Stored only on your device. Never visible to the host, editors, or other students.
                  </p>
                  {privateFiles.length === 0 ? (
                    <p className="rounded border border-dashed border-[#E2DFD7] bg-[#F8F7F4] px-2.5 py-2 text-center text-[11px] text-[#71717A]">
                      Keep personal PDFs, code, JSON, CSV, DOCX, images, or audio here.
                    </p>
                  ) : (
                    <div className="max-h-36 space-y-1 overflow-y-auto">
                      {privateFiles.map((pf) => (
                        <div
                          key={pf.id}
                          className="flex items-center justify-between gap-1.5 rounded border border-[#E2DFD7] bg-[#F8F7F4] px-2 py-1 text-xs"
                        >
                          <button
                            onClick={() => handleOpenPrivateFile(pf)}
                            title={`Open ${pf.name}`}
                            className="flex min-w-0 flex-1 items-center gap-1.5 text-left hover:text-[#2563EB]"
                          >
                            <FileText className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" />
                            <span className="truncate font-medium">{pf.name}</span>
                            <span className="shrink-0 text-[10px] text-[#71717A]">
                              {pf.size >= 1024 * 1024
                                ? `${(pf.size / (1024 * 1024)).toFixed(1)} MB`
                                : `${Math.max(1, Math.round(pf.size / 1024))} KB`}
                            </span>
                          </button>
                          <button
                            onClick={() => {
                              if (window.confirm(`Delete private file "${pf.name}" from this device?`)) {
                                void handleDeletePrivateFile(pf.id);
                              }
                            }}
                            title={`Delete ${pf.name}`}
                            className="rounded p-0.5 text-[#71717A] hover:bg-red-50 hover:text-red-600"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {bookmarks.length > 0 && (
                  <div className="mt-3 border-t border-[#E2DFD7] pt-2.5">
                    <p className="mb-1.5 text-xs font-semibold text-[#52525B]">
                      Saved Moments ({bookmarks.length})
                    </p>
                    <div className="max-h-32 space-y-1 overflow-y-auto">
                      {bookmarks.map((b) => (
                        <button
                          key={b.id}
                          onClick={() => {
                            store.setFollowPresenter(false);
                            store.setActiveView(b.docId, b.page);
                          }}
                          className="block w-full truncate rounded border border-[#E2DFD7] bg-[#F8F7F4] px-2.5 py-1 text-left text-xs hover:bg-[#EFF6FF]"
                        >
                          {b.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {drawerTab === 'participants' && (
              <div className="flex-1 space-y-3 overflow-y-auto p-3 text-xs">
                {isCreator && (
                  <CreatorInviteCard
                    roomId={roomId}
                    roomTitle={roomTitle || undefined}
                    passcode={roomPasscode}
                    onPasscodeGenerated={setRoomPasscode}
                    variant="panel"
                  />
                )}
                {isCreator && (
                  <label className="flex items-center justify-between rounded-md border border-[#E2DFD7] bg-[#F8F7F4] px-2.5 py-2 font-medium">
                    <span>Auto-admit anyone with password</span>
                    <input
                      type="checkbox"
                      checked={autoAdmit}
                      onChange={(e) =>
                        sendWs({ type: 'TOGGLE_AUTO_ADMIT', enabled: e.target.checked })
                      }
                    />
                  </label>
                )}
                <button
                  onClick={() => {
                    const inQueue = speakingQueue.some(
                      (q) => q.participantId === store.me?.id && !q.skipped
                    );
                    sendWs({ type: inQueue ? 'VOICE_QUEUE_LEAVE' : 'VOICE_QUEUE_JOIN' });
                  }}
                  className={`flex w-full items-center justify-center gap-1.5 rounded-md border py-2 font-medium ${
                    speakingQueue.some((q) => q.participantId === store.me?.id && !q.skipped)
                      ? 'border-[#2563EB] bg-[#EFF6FF] text-[#2563EB]'
                      : 'border-[#E2DFD7] bg-[#F8F7F4] text-[#18181B] hover:bg-[#F1EFEA]'
                  }`}
                >
                  <Hand className="h-3.5 w-3.5" />
                  {speakingQueue.some((q) => q.participantId === store.me?.id && !q.skipped)
                    ? 'Lower Hand'
                    : 'Raise Hand (Join Speaking Queue)'}
                </button>
                {isCreator && waitingParticipants.length > 0 && (
                  <div className="space-y-2 rounded-lg border border-[#2563EB]/30 bg-[#EFF6FF] p-2.5">
                    <p className="font-semibold text-[#2563EB]">Waiting Room</p>
                    {waitingParticipants.map((p) => (
                      <div key={p.id} className="flex items-center justify-between">
                        <span className="font-medium">{p.display_name}</span>
                        <div className="flex gap-1">
                          <button
                            onClick={() => sendWs({ type: 'ADMIT_PARTICIPANT', participantId: p.id })}
                            className="rounded bg-[#15803D] px-2 py-0.5 text-white"
                          >
                            Admit
                          </button>
                          <button
                            onClick={() => sendWs({ type: 'DECLINE_PARTICIPANT', participantId: p.id })}
                            className="rounded bg-white px-2 py-0.5 border border-[#E2DFD7]"
                          >
                            Decline
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {speakingQueue.length > 0 && (
                  <div className="space-y-1.5 rounded-lg border border-[#E2DFD7] bg-[#F8F7F4] p-2.5">
                    <p className="font-semibold text-[#18181B]">Speaking Queue</p>
                    {speakingQueue.map((q, idx) => (
                      <div key={q.participantId} className="flex items-center justify-between">
                        <span className={q.skipped ? 'line-through text-[#52525B]' : 'font-medium'}>
                          {idx + 1}. {q.displayName} {q.skipped ? '(skipped)' : ''}
                        </span>
                        {isCreator && !q.skipped && (
                          <button
                            onClick={() =>
                              sendWs({ type: 'VOICE_QUEUE_SKIP', participantId: q.participantId })
                            }
                            className="text-[11px] text-[#B45309] hover:underline"
                          >
                            Skip
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-2">
                  <p className="font-semibold text-[#52525B]">In Classroom</p>
                  {admittedParticipants.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between rounded-md border border-[#E2DFD7] p-2.5"
                    >
                      <div>
                        <span className="font-medium">{p.display_name}</span>
                        <span className="ml-1.5 text-[10px] uppercase text-[#52525B]">{p.role}</span>
                      </div>
                      {isCreator && p.role !== 'creator' && (
                        <div className="flex items-center gap-2">
                          <label className="flex items-center gap-1.5">
                            <input
                              type="checkbox"
                              checked={Boolean(p.can_edit)}
                              onChange={(e) =>
                                sendWs({
                                  type: 'TOGGLE_EDIT',
                                  participantId: p.id,
                                  canEdit: e.target.checked,
                                })
                              }
                            />
                            Can edit
                          </label>
                          <button
                            onClick={() => {
                              const reason = window.prompt(
                                `Reason for removing ${p.display_name} (recorded for accountability):`
                              );
                              if (reason && reason.trim().length >= 2) {
                                sendWs({
                                  type: 'REMOVE_PARTICIPANT',
                                  participantId: p.id,
                                  reason: reason.trim(),
                                });
                              }
                            }}
                            className="text-[11px] font-medium text-[#B91C1C] hover:underline"
                          >
                            Remove
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </aside>
          </>
        )}
      </div>

      {/* Live Q&A / Reply / Lobby Toast Notifications */}
      <NotificationToasts
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
        onSelect={(toast) => {
          setToasts((prev) => prev.filter((t) => t.id !== toast.id));
          if (toast.actionTab) {
            setDrawerTab(toast.actionTab);
            if (toast.actionTab === 'qa') {
              setUnreadQaCount(0);
              if (toast.kind === 'reply_mine') setQaFilter('mine');
            }
          }
        }}
      />

      {/* Hidden WebRTC Audio Receivers for Quiet Library Voice Mode */}
      {Object.entries(remoteAudioStreams).map(([peerId, stream]) => (
        <audio
          key={peerId}
          autoPlay
          playsInline
          ref={(el) => {
            if (el && el.srcObject !== stream) {
              el.srcObject = stream;
            }
          }}
        />
      ))}
    </div>
  );
}
