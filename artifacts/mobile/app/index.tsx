import { useQueryClient } from '@tanstack/react-query';
import {
  getGetConversationQueryKey,
  getListConversationsQueryKey,
  useAddMessage,
  useCreateConversation,
  useGetConversation,
  useListLanguages,
  useUpdateConversation,
} from '@workspace/api-client-react';
import {
  DEFAULT_LANGUAGE_PAIR,
  FALLBACK_LANGUAGES,
  resolveLanguagePair,
  type ConversationMode,
} from '@workspace/shared';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  HalfPanel,
  type ApprovedMessage,
  type ApproveTurnOutcome,
} from '../src/components/half-panel';
import { OnePersonThread } from '../src/components/one-person-thread';
import { OrientedModal } from '../src/components/oriented-modal';
import { audioSession, stopAllAudio } from '../src/lib/audio-runtime';
import { useAuth } from '../src/lib/auth';
import type { CheckedTurn, LangCode } from '../src/lib/checked-turn';
import {
  isConversationFullError,
  isInvalidCheckTokenError,
  isSessionExpiredError,
  resolveConversationLoadAction,
} from '../src/lib/conversation-loader';
import { mobileLabelsFor } from '../src/lib/mobile-labels';
import { overlayRotationDeg, type Side } from '../src/lib/orientation-policy';
import {
  resolveSoloUiLabels,
  shouldAutoPlayAfterSave,
  toggleConversationMode,
} from '../src/lib/solo-mode';
import {
  markOnboardingSeen,
  readConversationMode,
  readOnboardingSeen,
  readRememberedConversationId,
  readStoredLanguagePair,
  storeConversationMode,
  storeLanguagePair,
  storeRememberedConversationId,
} from '../src/lib/storage';
import {
  getSpeechPermissionStatus,
  requestSpeechPermission,
} from '../src/lib/stt';
import { cjkTextProps } from '../src/lib/text-wrap';
import { speakTranslation } from '../src/lib/tts';
import { useScreenOrientationControl } from '../src/lib/use-screen-orientation';

type PendingPermissionCallbacks = {
  onGranted: () => void;
  onDenied: () => void;
};

export default function ConversationScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ conversationId?: string }>();
  const queryClient = useQueryClient();
  const auth = useAuth();

  const [topLang, setTopLang] = useState<LangCode>(
    DEFAULT_LANGUAGE_PAIR.topLang,
  );
  const [bottomLang, setBottomLang] = useState<LangCode>(
    DEFAULT_LANGUAGE_PAIR.bottomLang,
  );
  const [storageReady, setStorageReady] = useState(false);
  const [activeConvId, setActiveConvId] = useState<number | null>(null);
  const activeConvIdRef = useRef<number | null>(null);
  activeConvIdRef.current = activeConvId;
  const [createFailed, setCreateFailed] = useState(false);
  const [clearConfirmSide, setClearConfirmSide] = useState<Side | null>(null);
  const [permissionPromptOpen, setPermissionPromptOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [mode, setMode] = useState<ConversationMode>('split');
  const modeRef = useRef<ConversationMode>('split');
  modeRef.current = mode;
  const [playingSoloMessageId, setPlayingSoloMessageId] = useState<
    number | null
  >(null);
  const [soloSpeechNotice, setSoloSpeechNotice] = useState<string | null>(null);
  const soloPlayReqRef = useRef(0);
  const autoPlayEpochRef = useRef(0);
  const focusedRef = useRef(true);
  const insets = useSafeAreaInsets();
  const keyboardOffset = useRef(new Animated.Value(insets.bottom)).current;
  const keyboardVisibleRef = useRef(false);
  const pendingPermissionRef = useRef<PendingPermissionCallbacks | null>(null);
  const creatingRef = useRef(false);
  const languagesRef = useRef(FALLBACK_LANGUAGES);
  const fullRolloverRef = useRef<Map<number, Promise<number | null>>>(
    new Map(),
  );
  const fullConvIdBySideRef = useRef<Partial<Record<Side, number>>>({});
  const pendingLangPatchRef = useRef<{
    convId: number;
    topLang: LangCode;
    bottomLang: LangCode;
  } | null>(null);
  const langPatchRunningRef = useRef(false);

  const orientation = useScreenOrientationControl();

  const languagesQuery = useListLanguages({
    query: { staleTime: 60 * 60 * 1000 },
  });
  const languages = useMemo(
    () =>
      languagesQuery.data && languagesQuery.data.length > 0
        ? languagesQuery.data
        : FALLBACK_LANGUAGES,
    [languagesQuery.data],
  );
  languagesRef.current = languages;

  const createMutation = useCreateConversation();
  const updateMutation = useUpdateConversation();
  const addMessageMutation = useAddMessage();

  useFocusEffect(
    useCallback(() => {
      focusedRef.current = true;
      return () => {
        focusedRef.current = false;
        autoPlayEpochRef.current += 1;
        soloPlayReqRef.current += 1;
        stopAllAudio();
        setPlayingSoloMessageId(null);
      };
    }, []),
  );

  // Sync bottom padding smoothly with the native keyboard curve and keep
  // the bottom inset filled with the bottom panel's white surface.
  useEffect(() => {
    if (!keyboardVisibleRef.current) {
      keyboardOffset.setValue(insets.bottom);
    }
  }, [insets.bottom, keyboardOffset]);

  useEffect(() => {
    const showEvent =
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent =
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (e) => {
      keyboardVisibleRef.current = true;
      // Android defaults to `softwareKeyboardLayoutMode: "resize"`, so the OS
      // already shrinks the window; only iOS needs explicit keyboard height padding.
      const nextPadding = Platform.OS === 'ios' ? e.endCoordinates.height : 0;
      Animated.timing(keyboardOffset, {
        toValue: nextPadding,
        duration: e.duration && e.duration > 0 ? e.duration : 250,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }).start();
    });

    const hideSub = Keyboard.addListener(hideEvent, (e) => {
      keyboardVisibleRef.current = false;
      Animated.timing(keyboardOffset, {
        toValue: insets.bottom,
        duration: e.duration && e.duration > 0 ? e.duration : 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }).start();
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [insets.bottom, keyboardOffset]);

  // Show a concise first-launch guide once per installation and load device-local mode.
  useEffect(() => {
    let active = true;
    void Promise.all([readOnboardingSeen(), readConversationMode()]).then(
      ([seen, savedMode]) => {
        if (!active) return;
        if (!seen) setOnboardingOpen(true);
        setMode(savedMode);
      },
    );
    return () => {
      active = false;
    };
  }, []);

  // Load remembered conversation ID and language pair once session identity is verified.
  useEffect(() => {
    if (!auth.sessionReady) return;
    let active = true;
    setStorageReady(false);
    setCreateFailed(false);
    fullRolloverRef.current.clear();
    fullConvIdBySideRef.current = {};
    pendingLangPatchRef.current = null;

    const paramId = params.conversationId
      ? Number.parseInt(params.conversationId, 10)
      : NaN;

    void Promise.all([
      Number.isInteger(paramId) && paramId > 0
        ? Promise.resolve(paramId)
        : readRememberedConversationId(),
      readStoredLanguagePair(),
    ]).then(([convId, storedPair]) => {
      if (!active) return;
      const resolved = resolveLanguagePair(storedPair, languagesRef.current);
      setTopLang(resolved.topLang);
      setBottomLang(resolved.bottomLang);
      setActiveConvId(convId);
      if (Number.isInteger(paramId) && paramId > 0) {
        void storeRememberedConversationId(paramId);
      }
      setStorageReady(true);
    });

    return () => {
      active = false;
    };
  }, [auth.sessionReady, auth.identityVersion, params.conversationId]);

  const convQuery = useGetConversation(activeConvId ?? 0, {
    query: {
      enabled: auth.sessionReady && storageReady && activeConvId !== null,
      retry: false,
    },
  });

  const loadAction = useMemo(
    () =>
      resolveConversationLoadAction({
        rememberedId: activeConvId,
        queryStatus: convQuery.status,
        error: convQuery.error,
      }),
    [activeConvId, convQuery.status, convQuery.error],
  );

  // Sync language pair when a server conversation finishes loading.
  useEffect(() => {
    if (!convQuery.data) return;
    setTopLang(convQuery.data.topLang);
    setBottomLang(convQuery.data.bottomLang);
  }, [convQuery.data]);

  const startFreshConversation = useCallback(
    async (pair?: { topLang: LangCode; bottomLang: LangCode }) => {
      if (creatingRef.current) return null;
      creatingRef.current = true;
      autoPlayEpochRef.current += 1;
      soloPlayReqRef.current += 1;
      setPlayingSoloMessageId(null);
      setSoloSpeechNotice(null);
      setCreateFailed(false);
      const nextTop = pair?.topLang ?? topLang;
      const nextBottom = pair?.bottomLang ?? bottomLang;
      try {
        const created = await createMutation.mutateAsync({
          data: { topLang: nextTop, bottomLang: nextBottom },
        });
        setActiveConvId(created.id);
        await storeRememberedConversationId(created.id);
        queryClient.setQueryData(getGetConversationQueryKey(created.id), {
          ...created,
          messages: [],
        });
        return created.id;
      } catch (err) {
        if (isSessionExpiredError(err)) {
          await auth.handleSessionExpired();
        } else {
          setCreateFailed(true);
        }
        return null;
      } finally {
        creatingRef.current = false;
      }
    },
    [auth, bottomLang, createMutation, queryClient, topLang],
  );

  // Error-aware bootstrap: ONLY auto-create when there is no remembered ID or 404.
  useEffect(() => {
    if (!auth.sessionReady || !storageReady || auth.sessionExpiredNotice)
      return;
    if (loadAction === 'session_expired') {
      void auth.handleSessionExpired();
      return;
    }
    if (loadAction === 'create_new' && !createFailed && !creatingRef.current) {
      void startFreshConversation();
    }
  }, [auth, createFailed, loadAction, startFreshConversation, storageReady]);

  const handleRequestVoicePermission = useCallback(
    async (onGranted: () => void, onDenied: () => void) => {
      const status = await getSpeechPermissionStatus();
      if (status.granted) {
        onGranted();
        return;
      }
      if (!status.canAskAgain) {
        onDenied();
        return;
      }
      pendingPermissionRef.current = { onGranted, onDenied };
      setPermissionPromptOpen(true);
    },
    [],
  );

  const handleConfirmPermission = async () => {
    setPermissionPromptOpen(false);
    const pending = pendingPermissionRef.current;
    pendingPermissionRef.current = null;
    const res = await requestSpeechPermission();
    if (res.granted) pending?.onGranted();
    else pending?.onDenied();
  };

  const handleCancelPermission = () => {
    setPermissionPromptOpen(false);
    pendingPermissionRef.current = null;
  };

  const flushLangPatches = useCallback(async () => {
    if (langPatchRunningRef.current) return;
    langPatchRunningRef.current = true;
    try {
      while (pendingLangPatchRef.current !== null) {
        const next = pendingLangPatchRef.current;
        pendingLangPatchRef.current = null;
        try {
          await updateMutation.mutateAsync({
            id: next.convId,
            data: { topLang: next.topLang, bottomLang: next.bottomLang },
          });
          // Only invalidate after the latest queued selection has landed.
          if (pendingLangPatchRef.current === null) {
            await queryClient.invalidateQueries({
              queryKey: getGetConversationQueryKey(next.convId),
            });
          }
        } catch {
          // Local selection remains active even if patch fails transiently.
        }
      }
    } finally {
      langPatchRunningRef.current = false;
    }
  }, [queryClient, updateMutation]);

  const handleSelectLang = (side: Side, nextCode: LangCode) => {
    let nextTop = topLang;
    let nextBottom = bottomLang;
    if (side === 'top') {
      if (nextCode === topLang) return;
      if (nextCode === bottomLang) nextBottom = topLang;
      nextTop = nextCode;
    } else {
      if (nextCode === bottomLang) return;
      if (nextCode === topLang) nextTop = bottomLang;
      nextBottom = nextCode;
    }
    setTopLang(nextTop);
    setBottomLang(nextBottom);
    void storeLanguagePair({ topLang: nextTop, bottomLang: nextBottom });
    if (activeConvId !== null) {
      pendingLangPatchRef.current = {
        convId: activeConvId,
        topLang: nextTop,
        bottomLang: nextBottom,
      };
      void flushLangPatches();
    }
  };

  const soloLabels = resolveSoloUiLabels(bottomLang);
  const soloSpeechUnavailableRef = useRef(soloLabels.speechUnavailable);
  soloSpeechUnavailableRef.current = soloLabels.speechUnavailable;

  const stopSoloPlayback = useCallback(() => {
    autoPlayEpochRef.current += 1;
    soloPlayReqRef.current += 1;
    audioSession.stopTts();
    setPlayingSoloMessageId(null);
  }, []);

  const playSoloMessage = useCallback(
    (msg: { id: number; text: string; lang: LangCode }) => {
      autoPlayEpochRef.current += 1;
      setSoloSpeechNotice(null);
      const reqId = ++soloPlayReqRef.current;
      setPlayingSoloMessageId(msg.id);
      void speakTranslation({
        text: msg.text,
        lang: msg.lang,
        onDone: () => {
          if (soloPlayReqRef.current === reqId) {
            setPlayingSoloMessageId(null);
          }
        },
        onError: () => {
          if (soloPlayReqRef.current === reqId) {
            setPlayingSoloMessageId(null);
            setSoloSpeechNotice(soloSpeechUnavailableRef.current);
          }
        },
      });
    },
    [],
  );

  const handleToggleMode = useCallback(() => {
    autoPlayEpochRef.current += 1;
    stopAllAudio();
    void orientation.restorePortraitUp();
    soloPlayReqRef.current += 1;
    setPlayingSoloMessageId(null);
    setSoloSpeechNotice(null);
    const next = toggleConversationMode(modeRef.current);
    setMode(next);
    void storeConversationMode(next);
  }, [orientation]);

  const handleBeforeVoiceStart = useCallback(() => {
    autoPlayEpochRef.current += 1;
    soloPlayReqRef.current += 1;
    setPlayingSoloMessageId(null);
    setSoloSpeechNotice(null);
  }, []);

  const saveTurnToConversation = useCallback(
    async (
      convId: number,
      senderSide: Side,
      turn: CheckedTurn,
    ): Promise<ApproveTurnOutcome> => {
      const autoPlayEpoch = autoPlayEpochRef.current;
      try {
        const saved = await addMessageMutation.mutateAsync({
          id: convId,
          data: {
            speaker: senderSide,
            originalText: turn.originalText,
            translatedText: turn.translatedText,
            sourceLang: turn.sourceLang,
            targetLang: turn.targetLang,
            ...(turn.checkToken ? { checkToken: turn.checkToken } : {}),
            idempotencyKey: turn.idempotencyKey,
          },
        });
        await Promise.all([
          queryClient.invalidateQueries({
            queryKey: getGetConversationQueryKey(convId),
          }),
          queryClient.invalidateQueries({
            queryKey: getListConversationsQueryKey(),
          }),
        ]);
        if (
          focusedRef.current &&
          autoPlayEpochRef.current === autoPlayEpoch &&
          activeConvIdRef.current === convId &&
          audioSession.getActiveSttSide() === null &&
          shouldAutoPlayAfterSave(modeRef.current, senderSide)
        ) {
          playSoloMessage({
            id: saved.id,
            text: turn.translatedText,
            lang: turn.targetLang,
          });
        }
        return 'ok';
      } catch (err) {
        if (isSessionExpiredError(err)) {
          await auth.handleSessionExpired();
          return 'error';
        }
        if (isConversationFullError(err)) {
          fullConvIdBySideRef.current[senderSide] = convId;
          return 'full';
        }
        if (isInvalidCheckTokenError(err)) {
          return 'expired_check';
        }
        return 'error';
      }
    },
    [addMessageMutation, auth, playSoloMessage, queryClient],
  );

  const handleApproveTurn = useCallback(
    async (
      senderSide: Side,
      turn: CheckedTurn,
    ): Promise<ApproveTurnOutcome> => {
      if (creatingRef.current) return 'error';
      const targetId = activeConvId ?? (await startFreshConversation());
      if (targetId === null) return 'error';
      return saveTurnToConversation(targetId, senderSide, turn);
    },
    [activeConvId, saveTurnToConversation, startFreshConversation],
  );

  const handleRolloverAndSend = useCallback(
    async (
      senderSide: Side,
      turn: CheckedTurn,
    ): Promise<ApproveTurnOutcome> => {
      const sourceFullId =
        fullConvIdBySideRef.current[senderSide] ?? activeConvId;
      let nextId: number | null;
      if (sourceFullId !== null) {
        let pending = fullRolloverRef.current.get(sourceFullId);
        if (!pending) {
          pending = startFreshConversation({ topLang, bottomLang }).then(
            (id) => {
              if (id === null) fullRolloverRef.current.delete(sourceFullId);
              return id;
            },
          );
          fullRolloverRef.current.set(sourceFullId, pending);
        }
        nextId = await pending;
      } else {
        nextId = await startFreshConversation({ topLang, bottomLang });
      }
      if (nextId === null) return 'error';
      const outcome = await saveTurnToConversation(nextId, senderSide, turn);
      if (outcome === 'ok') {
        delete fullConvIdBySideRef.current[senderSide];
      }
      return outcome;
    },
    [
      activeConvId,
      bottomLang,
      saveTurnToConversation,
      startFreshConversation,
      topLang,
    ],
  );

  const messages: ApprovedMessage[] = useMemo(
    () =>
      (convQuery.data?.messages ?? []).map((m) => ({
        id: m.id,
        senderSide: m.speaker === 'top' ? 'top' : 'bottom',
        turn: {
          originalText: m.originalText,
          sourceLang: m.sourceLang,
          targetLang: m.targetLang,
          translatedText: m.translatedText,
          backTranslatedText: m.originalText,
          idempotencyKey: `saved-${m.id}`,
        },
      })),
    [convQuery.data?.messages],
  );

  const topIncoming = useMemo(
    () => messages.filter((m) => m.senderSide === 'bottom'),
    [messages],
  );
  const bottomIncoming = useMemo(
    () => messages.filter((m) => m.senderSide === 'top'),
    [messages],
  );

  const confirmLang = clearConfirmSide === 'top' ? topLang : bottomLang;
  const confirmLabels = mobileLabelsFor(confirmLang);
  const ownerLabels = mobileLabelsFor(bottomLang);
  const controlsDisabled =
    !auth.sessionReady ||
    auth.sessionExpiredNotice ||
    loadAction === 'retryable_error' ||
    createFailed ||
    createMutation.isPending;

  const toolbar = (
    <View style={[styles.divider, mode === 'solo' && styles.soloTopBar]}>
      <Pressable
        onPress={() => {
          stopAllAudio();
          router.push('/history');
        }}
        style={styles.dividerBtn}
        accessibilityRole="button"
      >
        <View style={styles.historyIcon}>
          <View style={styles.historyLine} />
          <View style={styles.historyLine} />
          <View style={[styles.historyLine, styles.historyLineShort]} />
        </View>
        <Text style={styles.dividerBtnText}>기록</Text>
      </Pressable>

      <View style={styles.dividerCenter}>
        {(!storageReady ||
          loadAction === 'loading' ||
          createMutation.isPending) && (
          <ActivityIndicator size="small" color="#94a3b8" />
        )}
        <Pressable
          onPress={() => setClearConfirmSide('bottom')}
          style={styles.dividerBtn}
          accessibilityRole="button"
        >
          <Text style={styles.plusIcon}>+</Text>
          <Text style={styles.dividerBtnText} numberOfLines={1}>
            {ownerLabels.newConversation}
          </Text>
        </Pressable>
        <Pressable
          onPress={handleToggleMode}
          style={[
            styles.dividerBtn,
            styles.modeToggleBtn,
            mode === 'solo' && styles.modeToggleBtnActive,
          ]}
          accessibilityRole="button"
          accessibilityLabel={
            mode === 'split' ? soloLabels.soloMode : soloLabels.splitMode
          }
        >
          <Text
            style={[
              styles.dividerBtnText,
              mode === 'solo' && styles.modeToggleBtnTextActive,
            ]}
            numberOfLines={1}
          >
            {mode === 'split' ? soloLabels.soloMode : soloLabels.splitMode}
          </Text>
        </Pressable>
      </View>

      <Pressable
        onPress={() => {
          stopAllAudio();
          router.push('/account');
        }}
        style={[
          styles.dividerBtn,
          styles.dividerAccountBtn,
          auth.user && styles.dividerBtnSignedIn,
        ]}
        accessibilityRole="button"
      >
        {auth.user?.picture ? (
          <Image
            source={{ uri: auth.user.picture }}
            style={styles.dividerAvatar}
          />
        ) : (
          <View style={styles.personIcon} accessible={false}>
            <View style={styles.personHead} />
            <View style={styles.personBody} />
          </View>
        )}
        <Text style={styles.dividerBtnText} numberOfLines={1}>
          {auth.user ? (auth.user.name ?? '계정') : '계정'}
        </Text>
      </Pressable>
    </View>
  );

  return (
    <View style={styles.root}>
      <View
        style={[
          styles.topSafeArea,
          mode === 'solo' && styles.topSafeAreaSolo,
          { height: insets.top },
        ]}
      />
      <Animated.View
        style={[
          styles.flex,
          {
            paddingLeft: insets.left,
            paddingRight: insets.right,
            paddingBottom: keyboardOffset,
          },
        ]}
      >
        {auth.sessionExpiredNotice && (
          <View style={styles.bannerWarn}>
            <Text {...cjkTextProps('KO')} style={styles.bannerText}>
              로그인 세션이 만료되었어요. 다시 로그인하거나 게스트로 계속할 수
              있어요.
            </Text>
            <View style={styles.bannerActions}>
              <Pressable
                onPress={() => {
                  stopAllAudio();
                  router.push('/account');
                }}
                style={styles.bannerBtnPrimary}
                accessibilityRole="button"
              >
                <Text style={styles.bannerBtnPrimaryText}>다시 로그인</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  auth.dismissSessionExpired();
                  void startFreshConversation();
                }}
                style={styles.bannerBtnSecondary}
                accessibilityRole="button"
              >
                <Text style={styles.bannerBtnSecondaryText}>게스트로 계속</Text>
              </Pressable>
            </View>
          </View>
        )}

        {(auth.sessionFailed ||
          loadAction === 'retryable_error' ||
          createFailed) &&
          !auth.sessionExpiredNotice && (
            <View style={styles.bannerError}>
              <Text {...cjkTextProps('KO')} style={styles.bannerText}>
                {auth.sessionFailed
                  ? '계정 세션을 확인하지 못했어요. 연결 상태를 확인한 뒤 다시 시도해 주세요.'
                  : '대화를 불러오지 못했어요. 연결 상태를 확인한 뒤 다시 시도해 주세요.'}
              </Text>
              <Pressable
                onPress={() => {
                  if (auth.sessionFailed) {
                    void auth.refreshSession();
                  } else if (createFailed) {
                    void startFreshConversation();
                  } else {
                    void convQuery.refetch();
                  }
                }}
                style={styles.bannerBtnPrimary}
                accessibilityRole="button"
              >
                <Text style={styles.bannerBtnPrimaryText}>다시 시도</Text>
              </Pressable>
            </View>
          )}

        {mode === 'solo' ? (
          <>
            {toolbar}
            <OnePersonThread
              messages={messages}
              ownerLang={bottomLang}
              languages={languages}
              playingMessageId={playingSoloMessageId}
              speechNotice={soloSpeechNotice}
              onPlayMessage={(msg) =>
                playSoloMessage({
                  id: msg.id,
                  text: msg.turn.translatedText,
                  lang: msg.turn.targetLang,
                })
              }
              onStopPlayback={stopSoloPlayback}
            />
            <HalfPanel
              key="panel-top"
              side="top"
              conversationId={activeConvId}
              lang={topLang}
              otherLang={bottomLang}
              languages={languages}
              incoming={topIncoming}
              screenMode={orientation.screenMode}
              supportsPortraitDown={orientation.supportsPortraitDown}
              solo
              ownerLang={bottomLang}
              disabled={controlsDisabled}
              onBeforeVoiceStart={handleBeforeVoiceStart}
              onSelectLang={(code) => handleSelectLang('top', code)}
              onApproveTurn={handleApproveTurn}
              onRolloverAndSend={handleRolloverAndSend}
              onEnterPortraitDown={orientation.enterPortraitDown}
              onRestorePortraitUp={orientation.restorePortraitUp}
              onRequestVoicePermission={handleRequestVoicePermission}
            />
            <HalfPanel
              key="panel-bottom"
              side="bottom"
              conversationId={activeConvId}
              lang={bottomLang}
              otherLang={topLang}
              languages={languages}
              incoming={bottomIncoming}
              screenMode={orientation.screenMode}
              supportsPortraitDown={orientation.supportsPortraitDown}
              solo
              ownerLang={bottomLang}
              disabled={controlsDisabled}
              onBeforeVoiceStart={handleBeforeVoiceStart}
              onSelectLang={(code) => handleSelectLang('bottom', code)}
              onApproveTurn={handleApproveTurn}
              onRolloverAndSend={handleRolloverAndSend}
              onEnterPortraitDown={orientation.enterPortraitDown}
              onRestorePortraitUp={orientation.restorePortraitUp}
              onRequestVoicePermission={handleRequestVoicePermission}
            />
          </>
        ) : (
          <>
            <HalfPanel
              key="panel-top"
              side="top"
              conversationId={activeConvId}
              lang={topLang}
              otherLang={bottomLang}
              languages={languages}
              incoming={topIncoming}
              screenMode={orientation.screenMode}
              supportsPortraitDown={orientation.supportsPortraitDown}
              disabled={controlsDisabled}
              onSelectLang={(code) => handleSelectLang('top', code)}
              onApproveTurn={handleApproveTurn}
              onRolloverAndSend={handleRolloverAndSend}
              onEnterPortraitDown={orientation.enterPortraitDown}
              onRestorePortraitUp={orientation.restorePortraitUp}
              onRequestVoicePermission={handleRequestVoicePermission}
            />

            {toolbar}

            <HalfPanel
              key="panel-bottom"
              side="bottom"
              conversationId={activeConvId}
              lang={bottomLang}
              otherLang={topLang}
              languages={languages}
              incoming={bottomIncoming}
              screenMode={orientation.screenMode}
              supportsPortraitDown={orientation.supportsPortraitDown}
              disabled={controlsDisabled}
              onSelectLang={(code) => handleSelectLang('bottom', code)}
              onApproveTurn={handleApproveTurn}
              onRolloverAndSend={handleRolloverAndSend}
              onEnterPortraitDown={orientation.enterPortraitDown}
              onRestorePortraitUp={orientation.restorePortraitUp}
              onRequestVoicePermission={handleRequestVoicePermission}
            />
          </>
        )}
      </Animated.View>

      <OrientedModal
        visible={onboardingOpen}
        rotationDeg={0}
        onRequestClose={() => {
          setOnboardingOpen(false);
          void markOnboardingSeen();
        }}
      >
        <View style={styles.onboardingHeader}>
          <View style={styles.onboardingDots}>
            <View style={[styles.onboardingDot, styles.onboardingDotBlue]} />
            <View style={[styles.onboardingDot, styles.onboardingDotCoral]} />
          </View>
          <Text style={styles.modalTitle}>마주보기 번역 사용법</Text>
        </View>
        <View style={styles.onboardingList}>
          <View style={styles.onboardingStep}>
            <Text style={styles.onboardingNum}>1</Text>
            <Text {...cjkTextProps('KO')} style={styles.onboardingStepText}>
              스마트폰 한 대를 사이에 두고 마주 앉아 대화하세요. 위 화면은
              상대방 방향으로 180° 돌아가 있어요.
            </Text>
          </View>
          <View style={styles.onboardingStep}>
            <Text style={styles.onboardingNum}>2</Text>
            <Text {...cjkTextProps('KO')} style={styles.onboardingStepText}>
              <Text style={styles.onboardingStrong}>말하기</Text>로 바로 말하고,
              조용한 곳에서는{' '}
              <Text style={styles.onboardingStrong}>직접 입력</Text>을 쓰세요.
            </Text>
          </View>
          <View style={styles.onboardingStep}>
            <Text style={styles.onboardingNum}>3</Text>
            <Text {...cjkTextProps('KO')} style={styles.onboardingStepText}>
              내 언어로 다시 번역된 뜻을 확인하고{' '}
              <Text style={styles.onboardingStrong}>보내기</Text>를 눌러야
              상대방 화면에 전달됩니다.
            </Text>
          </View>
        </View>
        <Pressable
          onPress={() => {
            setOnboardingOpen(false);
            void markOnboardingSeen();
          }}
          style={styles.onboardingStartBtn}
          accessibilityRole="button"
        >
          <Text style={styles.modalConfirmText}>시작하기</Text>
        </Pressable>
      </OrientedModal>

      <OrientedModal
        visible={clearConfirmSide !== null}
        rotationDeg={
          mode === 'solo'
            ? 0
            : clearConfirmSide
              ? overlayRotationDeg(clearConfirmSide, orientation.screenMode)
              : 0
        }
        onRequestClose={() => setClearConfirmSide(null)}
      >
        <Text style={styles.modalTitle}>{confirmLabels.clearConfirmTitle}</Text>
        <Text {...cjkTextProps(confirmLang)} style={styles.modalBody}>
          {confirmLabels.clearConfirmBody}
        </Text>
        <View style={styles.modalActions}>
          <Pressable
            onPress={() => setClearConfirmSide(null)}
            style={styles.modalCancel}
            accessibilityRole="button"
          >
            <Text style={styles.modalCancelText}>{confirmLabels.cancel}</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              stopAllAudio();
              setClearConfirmSide(null);
              void startFreshConversation();
            }}
            style={styles.modalConfirm}
            accessibilityRole="button"
          >
            <Text style={styles.modalConfirmText}>
              {confirmLabels.clearConfirmAction}
            </Text>
          </Pressable>
        </View>
      </OrientedModal>

      <OrientedModal
        visible={permissionPromptOpen}
        rotationDeg={overlayRotationDeg('bottom', orientation.screenMode)}
        onRequestClose={handleCancelPermission}
      >
        <Text style={styles.modalTitle}>
          {ownerLabels.voicePermissionTitle}
        </Text>
        <Text {...cjkTextProps(bottomLang)} style={styles.modalBody}>
          {ownerLabels.voicePermissionBody}
        </Text>
        <View style={styles.modalActions}>
          <Pressable
            onPress={handleCancelPermission}
            style={styles.modalCancel}
            accessibilityRole="button"
          >
            <Text style={styles.modalCancelText}>{ownerLabels.cancel}</Text>
          </Pressable>
          <Pressable
            onPress={() => void handleConfirmPermission()}
            style={styles.modalConfirmPrimary}
            accessibilityRole="button"
          >
            <Text style={styles.modalConfirmText}>
              {ownerLabels.continueLabel}
            </Text>
          </Pressable>
        </View>
      </OrientedModal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  topSafeArea: {
    backgroundColor: '#f4f7ff',
  },
  topSafeAreaSolo: {
    backgroundColor: '#ffffff',
  },
  soloTopBar: {
    backgroundColor: '#ffffff',
    borderTopWidth: 0,
  },
  modeToggleBtn: {
    flexShrink: 1,
    maxWidth: 132,
    backgroundColor: '#f1f5f9',
  },
  modeToggleBtnActive: {
    backgroundColor: '#0f172a',
  },
  modeToggleBtnTextActive: {
    color: '#ffffff',
  },
  flex: {
    flex: 1,
  },
  bannerWarn: {
    backgroundColor: '#fef3c7',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#fde68a',
  },
  bannerError: {
    backgroundColor: '#fee2e2',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#fecaca',
  },
  bannerText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1e293b',
    lineHeight: 18,
  },
  bannerActions: {
    flexDirection: 'row',
    gap: 8,
  },
  bannerBtnPrimary: {
    alignSelf: 'flex-start',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#0f172a',
  },
  bannerBtnPrimaryText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#ffffff',
  },
  bannerBtnSecondary: {
    alignSelf: 'flex-start',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  bannerBtnSecondaryText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  divider: {
    minHeight: 54,
    backgroundColor: '#0f172a',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  dividerCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
  dividerBtn: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: '#1e293b',
    flexShrink: 0,
  },
  dividerAccountBtn: {
    flexShrink: 1,
    minWidth: 0,
  },
  dividerBtnSignedIn: {
    backgroundColor: '#1d4ed8',
  },
  dividerBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#e2e8f0',
    flexShrink: 1,
  },
  historyIcon: {
    width: 12,
    height: 10,
    justifyContent: 'space-between',
  },
  historyLine: {
    height: 1.8,
    width: 12,
    borderRadius: 1,
    backgroundColor: '#cbd5e1',
  },
  historyLineShort: {
    width: 8,
  },
  plusIcon: {
    fontSize: 15,
    fontWeight: '700',
    color: '#cbd5e1',
    lineHeight: 16,
  },
  dividerAvatar: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#334155',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.3)',
  },
  personIcon: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#334155',
    alignItems: 'center',
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  personHead: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#cbd5e1',
    marginBottom: 1.5,
  },
  personBody: {
    width: 13,
    height: 6.5,
    borderTopLeftRadius: 7,
    borderTopRightRadius: 7,
    backgroundColor: '#cbd5e1',
  },
  onboardingHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  onboardingDots: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  onboardingDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
  },
  onboardingDotBlue: {
    backgroundColor: '#2b50c6',
  },
  onboardingDotCoral: {
    backgroundColor: '#d94e32',
    marginLeft: -5,
  },
  onboardingList: {
    gap: 12,
    marginBottom: 18,
  },
  onboardingStep: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  onboardingNum: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#e4ecff',
    color: '#1e3a8a',
    fontSize: 12,
    fontWeight: '800',
    textAlign: 'center',
    lineHeight: 22,
    overflow: 'hidden',
  },
  onboardingStepText: {
    flex: 1,
    fontSize: 14,
    color: '#334155',
    lineHeight: 20,
  },
  onboardingStrong: {
    fontWeight: '700',
    color: '#0f172a',
  },
  onboardingStartBtn: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: '#0f172a',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 8,
  },
  modalBody: {
    fontSize: 14,
    color: '#475569',
    lineHeight: 20,
    marginBottom: 16,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  modalCancel: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#e2e8f0',
  },
  modalCancelText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#334155',
  },
  modalConfirm: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#dc2626',
  },
  modalConfirmPrimary: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#0f172a',
  },
  modalConfirmText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#ffffff',
  },
});
