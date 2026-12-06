import { useCheckTranslation } from '@workspace/api-client-react';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  applyTranslationCheckError,
  applyTranslationCheckSuccess,
  approveCheckedTurn,
  beginTranslationCheck,
  canApproveTurn,
  classifyCheckError,
  clearDraft,
  createDraftState,
  isDraftTooLong,
  updateDraftLanguages,
  updateDraftText,
  type CheckedTurn,
  type DraftState,
  type Phase1LangCode,
} from '../lib/checked-turn';
import { labelsFor, languageInfo } from '../lib/labels';
import {
  overlayRotationDeg,
  panelRotationDeg,
  resolveTopEditStrategy,
  shouldCloseTopInlineEditor,
  type ScreenMode,
  type Side,
} from '../lib/orientation-policy';
import { cancelDictation, startDictation, stopDictation } from '../lib/stt';
import { speakTranslation } from '../lib/tts';
import { LanguagePickerModal } from './language-picker-modal';
import { UprightEditSheet } from './upright-edit-sheet';

export type ApprovedMessage = Readonly<{
  id: number;
  senderSide: Side;
  turn: CheckedTurn;
}>;

export function HalfPanel(props: {
  side: Side;
  lang: Phase1LangCode;
  otherLang: Phase1LangCode;
  incoming: readonly ApprovedMessage[];
  screenMode: ScreenMode;
  supportsPortraitDown: boolean;
  onSelectLang: (code: Phase1LangCode) => void;
  onApproveTurn: (side: Side, turn: CheckedTurn) => void;
  onEnterPortraitDown: () => Promise<boolean>;
  onRestorePortraitUp: () => Promise<void>;
  onRequestVoicePermission: (
    onGranted: () => void,
    onDenied: () => void,
  ) => Promise<void>;
}) {
  const { side, lang, otherLang, incoming, screenMode } = props;
  const L = labelsFor(lang);
  const langMeta = languageInfo(lang);
  const rotation = panelRotationDeg(side, screenMode);
  const modalRotation = overlayRotationDeg(side, screenMode);

  const [state, setState] = useState<DraftState>(() =>
    createDraftState(lang, otherLang),
  );
  const stateRef = useRef(state);
  stateRef.current = state;

  const [inlineEditing, setInlineEditing] = useState(false);
  const [uprightSheetOpen, setUprightSheetOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [sentNotice, setSentNotice] = useState(false);

  const [listening, setListening] = useState(false);
  const [micTakenOver, setMicTakenOver] = useState(false);
  const [micIssue, setMicIssue] = useState<'blocked' | 'failed' | null>(null);
  const [ttsFailed, setTtsFailed] = useState(false);
  const [playingTurn, setPlayingTurn] = useState<{
    messageId: number;
    reqId: number;
  } | null>(null);

  const sttSessionIdRef = useRef<number | null>(null);
  const voiceRequestIdRef = useRef(0);
  const playRequestIdRef = useRef(0);
  const pressingActionRef = useRef(false);
  const prevScreenModeRef = useRef<ScreenMode>(screenMode);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const checkMutation = useCheckTranslation();
  const mutateRef = useRef(checkMutation.mutateAsync);
  mutateRef.current = checkMutation.mutateAsync;

  const cancelOwnDictation = (
    reason: 'abort' | 'manual_edit' | 'send' | 'clear',
  ) => {
    // Invalidate any pending async permission callback for this panel as well.
    voiceRequestIdRef.current++;
    if (sttSessionIdRef.current !== null) {
      sttSessionIdRef.current = null;
      setListening(false);
      cancelDictation(reason);
    }
  };

  useEffect(() => {
    return () => {
      voiceRequestIdRef.current++;
    };
  }, []);

  useEffect(() => {
    const prevMode = prevScreenModeRef.current;
    prevScreenModeRef.current = screenMode;
    if (shouldCloseTopInlineEditor(side, prevMode, screenMode)) {
      setInlineEditing(false);
    }
  }, [screenMode, side]);

  useEffect(() => {
    cancelOwnDictation('abort');
    setMicTakenOver(false);
    setState((prev) => updateDraftLanguages(prev, lang, otherLang));
  }, [lang, otherLang]);

  useEffect(() => {
    if (!sentNotice) return;
    const timer = setTimeout(() => setSentNotice(false), 2500);
    return () => clearTimeout(timer);
  }, [sentNotice]);

  useEffect(() => {
    if (incoming.length > 0) {
      scrollRef.current?.scrollToEnd({ animated: true });
    }
  }, [incoming.length]);

  const runCheckOnState = (candidate: DraftState) => {
    const started = beginTranslationCheck(candidate);
    if (!started) {
      setState(candidate);
      return;
    }
    setState(started.nextState);
    void mutateRef
      .current({ data: started.input })
      .then((res) => {
        setState((prev) =>
          applyTranslationCheckSuccess(prev, started.requestVersion, {
            translatedText: res.translatedText,
            backTranslatedText: res.backTranslatedText,
          }),
        );
      })
      .catch((err) => {
        setState((prev) =>
          applyTranslationCheckError(
            prev,
            started.requestVersion,
            classifyCheckError(err),
          ),
        );
      });
  };

  const runCheck = () => {
    runCheckOnState(stateRef.current);
  };

  const finishEditing = () => {
    setInlineEditing(false);
    setUprightSheetOpen(false);
    if (side === 'top') {
      void props.onRestorePortraitUp();
    }
  };

  const handleApprove = () => {
    cancelOwnDictation('send');
    const approved = approveCheckedTurn(stateRef.current);
    if (!approved) return;
    setState(approved.nextState);
    props.onApproveTurn(side, approved.turn);
    setSentNotice(true);
    finishEditing();
  };

  const handleClear = () => {
    cancelOwnDictation('clear');
    setMicTakenOver(false);
    setMicIssue((prev) => (prev === 'blocked' ? prev : null));
    setState((prev) => clearDraft(prev));
    setSentNotice(false);
  };

  const handleManualDraftChange = (text: string) => {
    cancelOwnDictation('manual_edit');
    setMicTakenOver(false);
    setState((prev) => updateDraftText(prev, text));
  };

  const handleOpenEdit = async () => {
    cancelOwnDictation('manual_edit');
    setSentNotice(false);
    setMicTakenOver(false);
    if (side === 'top') {
      const strategy = resolveTopEditStrategy(props.supportsPortraitDown);
      if (strategy.kind === 'invert_screen') {
        const locked = await props.onEnterPortraitDown();
        if (locked) {
          setInlineEditing(true);
          return;
        }
      }
      setUprightSheetOpen(true);
      return;
    }
    setInlineEditing(true);
  };

  const beginVoiceNow = () => {
    setSentNotice(false);
    setMicTakenOver(false);
    setMicIssue(null);
    setTtsFailed(false);

    const sessionId = startDictation({
      side,
      lang,
      baseDraft: stateRef.current.draft,
      onDraft: (text) => {
        setState((prev) => updateDraftText(prev, text));
      },
      onFinalComplete: (finalText) => {
        const updated = updateDraftText(stateRef.current, finalText);
        // Automatically check back-translation, never auto-send.
        runCheckOnState(updated);
      },
      onTakenOver: () => {
        setMicTakenOver(true);
      },
      onError: (category) => {
        if (category === 'blocked') setMicIssue('blocked');
        else if (category === 'failed') setMicIssue('failed');
      },
      onEnded: () => {
        sttSessionIdRef.current = null;
        setListening(false);
      },
    });

    if (sessionId !== null) {
      sttSessionIdRef.current = sessionId;
      setListening(true);
    }
  };

  const handleToggleMic = () => {
    if (listening && sttSessionIdRef.current !== null) {
      stopDictation(sttSessionIdRef.current);
      return;
    }
    const reqId = ++voiceRequestIdRef.current;
    void props.onRequestVoicePermission(
      () => {
        if (reqId !== voiceRequestIdRef.current) return;
        beginVoiceNow();
      },
      () => {
        if (reqId !== voiceRequestIdRef.current) return;
        setMicIssue('blocked');
      },
    );
  };

  const handlePlayMessage = (msg: ApprovedMessage) => {
    setTtsFailed(false);
    const reqId = ++playRequestIdRef.current;
    setPlayingTurn({ messageId: msg.id, reqId });
    void speakTranslation({
      text: msg.turn.translatedText,
      lang: msg.turn.targetLang,
      onDone: () => {
        setPlayingTurn((cur) => (cur?.reqId === reqId ? null : cur));
      },
      onError: () => {
        setPlayingTurn((cur) => (cur?.reqId === reqId ? null : cur));
        setTtsFailed(true);
      },
    });
  };

  const checking = state.checkingRequestVersion !== null;
  const tooLong = isDraftTooLong(state);
  const displayError = tooLong ? 'too_long' : state.error;
  const readyToSend = canApproveTurn(state);
  const canCheck =
    state.draft.trim().length > 0 && !tooLong && !checking && !readyToSend;
  const accentBg = side === 'top' ? '#f8fafc' : '#ffffff';

  return (
    <View
      style={[
        styles.panel,
        { backgroundColor: accentBg },
        rotation === 180 && styles.rotated,
      ]}
    >
      <View style={styles.header}>
        <Pressable
          onPress={() => setPickerOpen(true)}
          style={styles.langChip}
          accessibilityRole="button"
          accessibilityLabel={L.pickLanguage}
        >
          <Text style={styles.langChipText}>{langMeta.nativeName} ▾</Text>
        </Pressable>
        {listening ? (
          <Text style={styles.listeningBadge}>{L.listening}</Text>
        ) : sentNotice ? (
          <Text style={styles.sentBadge}>{L.sent}</Text>
        ) : null}
      </View>

      <ScrollView
        ref={scrollRef}
        style={styles.messagesScroll}
        contentContainerStyle={styles.messagesContent}
        keyboardShouldPersistTaps="handled"
      >
        {incoming.length === 0 ? (
          <Text style={styles.waitingText}>{L.waiting}</Text>
        ) : (
          incoming.map((msg) => (
            <View key={msg.id} style={styles.messageBubble}>
              <Text style={styles.translatedText}>
                {msg.turn.translatedText}
              </Text>
              <View style={styles.messageFooter}>
                <Text style={styles.originalSubtext} numberOfLines={2}>
                  {msg.turn.originalText}
                </Text>
                <Pressable
                  onPress={() => handlePlayMessage(msg)}
                  style={[
                    styles.playBtn,
                    playingTurn?.messageId === msg.id && styles.playBtnActive,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={L.play}
                >
                  <Text
                    style={[
                      styles.playBtnText,
                      playingTurn?.messageId === msg.id &&
                        styles.playBtnTextActive,
                    ]}
                  >
                    {L.play}
                  </Text>
                </Pressable>
              </View>
            </View>
          ))
        )}
      </ScrollView>

      {micTakenOver && (
        <View style={styles.noticeBox}>
          <Text style={styles.noticeText}>{L.micTakenOver}</Text>
        </View>
      )}

      {micIssue && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>
            {micIssue === 'blocked' ? L.micBlocked : L.micFailed}
          </Text>
        </View>
      )}

      {ttsFailed && (
        <View style={styles.noticeBox}>
          <Text style={styles.noticeText}>{L.ttsFailed}</Text>
        </View>
      )}

      {displayError && !uprightSheetOpen && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{L.errors[displayError]}</Text>
        </View>
      )}

      {state.checkedTurn && !uprightSheetOpen && (
        <View style={styles.checkBox}>
          <Text style={styles.checkLabel}>{L.understood}</Text>
          <ScrollView
            style={styles.checkScroll}
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
          >
            <Text style={styles.backText}>
              {state.checkedTurn.backTranslatedText}
            </Text>
          </ScrollView>
        </View>
      )}

      {inlineEditing ? (
        <View style={styles.editorRow}>
          <TextInput
            value={state.draft}
            onChangeText={handleManualDraftChange}
            onBlur={() => {
              if (side === 'top' && !pressingActionRef.current) {
                finishEditing();
              }
            }}
            placeholder={L.placeholder}
            placeholderTextColor="#94a3b8"
            multiline
            autoFocus
            style={styles.inlineInput}
          />
          <View style={styles.actionRow}>
            <Pressable
              onPressIn={() => {
                pressingActionRef.current = true;
              }}
              onPressOut={() => {
                pressingActionRef.current = false;
              }}
              onPress={finishEditing}
              style={styles.secondaryBtn}
              accessibilityRole="button"
            >
              <Text style={styles.secondaryText}>{L.close}</Text>
            </Pressable>
            {state.draft.length > 0 && (
              <Pressable
                onPressIn={() => {
                  pressingActionRef.current = true;
                }}
                onPressOut={() => {
                  pressingActionRef.current = false;
                }}
                onPress={handleClear}
                style={styles.secondaryBtn}
                accessibilityRole="button"
              >
                <Text style={styles.secondaryText}>{L.clear}</Text>
              </Pressable>
            )}
            <Pressable
              onPressIn={() => {
                pressingActionRef.current = true;
              }}
              onPressOut={() => {
                pressingActionRef.current = false;
              }}
              onPress={readyToSend ? handleApprove : runCheck}
              disabled={!readyToSend && !canCheck}
              style={[
                styles.primaryBtn,
                readyToSend && styles.sendBtn,
                !readyToSend && !canCheck && styles.disabledBtn,
              ]}
              accessibilityRole="button"
            >
              {checking ? (
                <ActivityIndicator color="#ffffff" size="small" />
              ) : (
                <Text style={styles.primaryText}>
                  {readyToSend ? L.send : L.check}
                </Text>
              )}
            </Pressable>
          </View>
        </View>
      ) : (
        <View style={styles.actionRow}>
          <Pressable
            onPress={handleToggleMic}
            style={[styles.micBtn, listening && styles.micBtnActive]}
            accessibilityRole="button"
            accessibilityLabel={listening ? L.stop : L.speak}
          >
            <Text style={styles.micBtnText}>
              {listening ? L.stop : L.speak}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => void handleOpenEdit()}
            style={styles.typeBtn}
            accessibilityRole="button"
          >
            <Text
              style={styles.typeBtnText}
              numberOfLines={2}
              ellipsizeMode="tail"
            >
              {state.draft.trim() ? state.draft.trim() : L.typeButton}
            </Text>
          </Pressable>
          {(canCheck || readyToSend || checking) && !listening && (
            <Pressable
              onPress={readyToSend ? handleApprove : runCheck}
              disabled={checking}
              style={[styles.primaryBtn, readyToSend && styles.sendBtn]}
              accessibilityRole="button"
            >
              {checking ? (
                <ActivityIndicator color="#ffffff" size="small" />
              ) : (
                <Text style={styles.primaryText}>
                  {readyToSend ? L.send : L.check}
                </Text>
              )}
            </Pressable>
          )}
        </View>
      )}

      <LanguagePickerModal
        visible={pickerOpen}
        rotationDeg={modalRotation}
        currentLang={lang}
        onSelect={props.onSelectLang}
        onClose={() => setPickerOpen(false)}
      />

      <UprightEditSheet
        visible={uprightSheetOpen}
        state={state}
        onChangeDraft={handleManualDraftChange}
        onCheck={runCheck}
        onSend={handleApprove}
        onClear={handleClear}
        onClose={finishEditing}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    flex: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 10,
  },
  rotated: {
    transform: [{ rotate: '180deg' }],
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  langChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#e2e8f0',
  },
  langChipText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#0f172a',
  },
  listeningBadge: {
    fontSize: 13,
    fontWeight: '700',
    color: '#dc2626',
  },
  sentBadge: {
    fontSize: 13,
    fontWeight: '600',
    color: '#15803d',
  },
  messagesScroll: {
    flex: 1,
  },
  messagesContent: {
    flexGrow: 1,
    justifyContent: 'center',
    gap: 10,
  },
  waitingText: {
    fontSize: 15,
    color: '#64748b',
    textAlign: 'center',
    paddingHorizontal: 12,
  },
  messageBubble: {
    padding: 12,
    borderRadius: 14,
    backgroundColor: '#f1f5f9',
    gap: 6,
  },
  translatedText: {
    fontSize: 20,
    fontWeight: '600',
    lineHeight: 28,
    color: '#0f172a',
  },
  messageFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  originalSubtext: {
    flex: 1,
    fontSize: 13,
    color: '#64748b',
  },
  playBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#e2e8f0',
  },
  playBtnActive: {
    backgroundColor: '#0f172a',
  },
  playBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
  },
  playBtnTextActive: {
    color: '#ffffff',
  },
  noticeBox: {
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
  },
  noticeText: {
    fontSize: 13,
    color: '#92400e',
  },
  errorBox: {
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  errorText: {
    fontSize: 13,
    color: '#b91c1c',
  },
  checkBox: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#bbf7d0',
    gap: 4,
  },
  checkScroll: {
    maxHeight: 84,
  },
  checkLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#166534',
  },
  backText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#14532d',
  },
  editorRow: {
    gap: 8,
  },
  inlineInput: {
    minHeight: 48,
    maxHeight: 110,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    color: '#0f172a',
    backgroundColor: '#ffffff',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  micBtn: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#0f172a',
  },
  micBtnActive: {
    backgroundColor: '#dc2626',
  },
  micBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#ffffff',
  },
  typeBtn: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#ffffff',
  },
  typeBtnText: {
    fontSize: 15,
    color: '#334155',
  },
  secondaryBtn: {
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: '#e2e8f0',
  },
  secondaryText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#334155',
  },
  primaryBtn: {
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: '#0f172a',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtn: {
    backgroundColor: '#15803d',
  },
  disabledBtn: {
    backgroundColor: '#94a3b8',
  },
  primaryText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#ffffff',
  },
});
