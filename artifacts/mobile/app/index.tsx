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
} from '@workspace/shared';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  HalfPanel,
  type ApprovedMessage,
  type ApproveTurnOutcome,
} from '../src/components/half-panel';
import { OrientedModal } from '../src/components/oriented-modal';
import { stopAllAudio } from '../src/lib/audio-runtime';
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
  readRememberedConversationId,
  readStoredLanguagePair,
  storeLanguagePair,
  storeRememberedConversationId,
} from '../src/lib/storage';
import {
  getSpeechPermissionStatus,
  requestSpeechPermission,
} from '../src/lib/stt';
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
  const [createFailed, setCreateFailed] = useState(false);
  const [clearConfirmSide, setClearConfirmSide] = useState<Side | null>(null);
  const [permissionPromptOpen, setPermissionPromptOpen] = useState(false);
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
      return () => {
        stopAllAudio();
      };
    }, []),
  );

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

  const saveTurnToConversation = useCallback(
    async (
      convId: number,
      senderSide: Side,
      turn: CheckedTurn,
    ): Promise<ApproveTurnOutcome> => {
      try {
        await addMessageMutation.mutateAsync({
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
    [addMessageMutation, auth, queryClient],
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

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        {auth.sessionExpiredNotice && (
          <View style={styles.bannerWarn}>
            <Text style={styles.bannerText}>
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
              <Text style={styles.bannerText}>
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

        <HalfPanel
          side="top"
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

        <View style={styles.divider}>
          <Pressable
            onPress={() => {
              stopAllAudio();
              router.push('/history');
            }}
            style={styles.dividerBtn}
            accessibilityRole="button"
          >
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
              <Text style={styles.dividerBtnText}>
                {ownerLabels.newConversation}
              </Text>
            </Pressable>
          </View>

          <Pressable
            onPress={() => {
              stopAllAudio();
              router.push('/account');
            }}
            style={[styles.dividerBtn, auth.user && styles.dividerBtnSignedIn]}
            accessibilityRole="button"
          >
            <Text style={styles.dividerBtnText}>
              {auth.user ? (auth.user.name ?? '계정') : '계정'}
            </Text>
          </Pressable>
        </View>

        <HalfPanel
          side="bottom"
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
      </KeyboardAvoidingView>

      <OrientedModal
        visible={clearConfirmSide !== null}
        rotationDeg={
          clearConfirmSide
            ? overlayRotationDeg(clearConfirmSide, orientation.screenMode)
            : 0
        }
        onRequestClose={() => setClearConfirmSide(null)}
      >
        <Text style={styles.modalTitle}>{confirmLabels.clearConfirmTitle}</Text>
        <Text style={styles.modalBody}>{confirmLabels.clearConfirmBody}</Text>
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
        <Text style={styles.modalBody}>{ownerLabels.voicePermissionBody}</Text>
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
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#0f172a',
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
    height: 44,
    backgroundColor: '#0f172a',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
  },
  dividerCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dividerBtn: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: '#1e293b',
  },
  dividerBtnSignedIn: {
    backgroundColor: '#1d4ed8',
  },
  dividerBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#e2e8f0',
    maxWidth: 110,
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
