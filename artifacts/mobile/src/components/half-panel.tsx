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
  findLanguageInfo,
  languageDirection,
  type LanguageInfo,
} from '@workspace/shared';
import {
  applyTranslationCheckError,
  applyTranslationCheckSuccess,
  approveCheckedTurn,
  beginTranslationCheck,
  canApproveTurn,
  classifyCheckError,
  clearDraft,
  createDraftState,
  invalidateCheckedTurn,
  isDraftTooLong,
  updateDraftLanguages,
  updateDraftText,
  type CheckedTurn,
  type DraftState,
  type LangCode,
} from '../lib/checked-turn';
import { mobileLabelsFor } from '../lib/mobile-labels';
import {
  overlayRotationDeg,
  panelRotationDeg,
  resolveTopEditStrategy,
  shouldCloseTopInlineEditor,
  type ScreenMode,
  type Side,
} from '../lib/orientation-policy';
import { isDirectPartnerTurn, resolveSoloUiLabels } from '../lib/solo-mode';
import { cancelDictation, startDictation, stopDictation } from '../lib/stt';
import { cjkTextProps } from '../lib/text-wrap';
import { speakTranslation } from '../lib/tts';
import { LanguagePickerModal } from './language-picker-modal';
import { UprightEditSheet } from './upright-edit-sheet';

export type ApprovedMessage = Readonly<{
  id: number;
  senderSide: Side;
  turn: CheckedTurn;
}>;

export type ApproveTurnOutcome = 'ok' | 'full' | 'expired_check' | 'error';

export function HalfPanel(props: {
  side: Side;
  conversationId?: number | null;
  lang: LangCode;
  otherLang: LangCode;
  languages: readonly LanguageInfo[];
  incoming: readonly ApprovedMessage[];
  screenMode: ScreenMode;
  supportsPortraitDown: boolean;
  solo?: boolean;
  ownerLang?: LangCode;
  disabled?: boolean;
  onBeforeVoiceStart?: () => void;
  onSelectLang: (code: LangCode) => void;
  onApproveTurn: (side: Side, turn: CheckedTurn) => Promise<ApproveTurnOutcome>;
  onRolloverAndSend?: (
    side: Side,
    turn: CheckedTurn,
  ) => Promise<ApproveTurnOutcome>;
  onEnterPortraitDown: () => Promise<boolean>;
  onRestorePortraitUp: () => Promise<void>;
  onRequestVoicePermission: (
    onGranted: () => void,
    onDenied: () => void,
  ) => Promise<void>;
}) {
  const { side, lang, otherLang, languages, incoming, screenMode } = props;
  const solo = Boolean(props.solo);
  const partnerTurn = isDirectPartnerTurn(solo ? 'solo' : 'split', side);
  const labelLang = solo && props.ownerLang ? props.ownerLang : lang;
  const L = mobileLabelsFor(labelLang);
  const soloL = resolveSoloUiLabels(labelLang);
  const langMeta = findLanguageInfo(lang, languages);
  const dir = languageDirection(labelLang);
  const textAlign = dir === 'rtl' ? 'right' : 'left';
  const inputDir = languageDirection(lang);
  const inputTextAlign = inputDir === 'rtl' ? 'right' : 'left';
  const rotation = solo ? 0 : panelRotationDeg(side, screenMode);
  const modalRotation = solo ? 0 : overlayRotationDeg(side, screenMode);

  const [state, setState] = useState<DraftState>(() =>
    createDraftState(lang, otherLang),
  );
  const stateRef = useRef(state);
  stateRef.current = state;

  const [inlineEditing, setInlineEditing] = useState(false);
  const [uprightSheetOpen, setUprightSheetOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [sentNotice, setSentNotice] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveIssue, setSaveIssue] = useState<
    'full' | 'expired_check' | 'error' | null
  >(null);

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
  const draftScrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const checkMutation = useCheckTranslation();
  const mutateRef = useRef(checkMutation.mutateAsync);
  mutateRef.current = checkMutation.mutateAsync;
  const partnerTurnRef = useRef(partnerTurn);
  partnerTurnRef.current = partnerTurn;
  const savingRef = useRef(saving);
  savingRef.current = saving;
  const disabledRef = useRef(Boolean(props.disabled));
  disabledRef.current = Boolean(props.disabled);
  const onApproveTurnRef = useRef(props.onApproveTurn);
  onApproveTurnRef.current = props.onApproveTurn;
  const conversationIdRef = useRef<number | null>(props.conversationId ?? null);
  conversationIdRef.current = props.conversationId ?? null;
  const directSaveEpochRef = useRef(0);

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
    setInlineEditing(false);
    setUprightSheetOpen(false);
  }, [solo]);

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
    if (!inlineEditing && incoming.length > 0) {
      scrollRef.current?.scrollToEnd({ animated: true });
    }
  }, [incoming.length, inlineEditing]);

  const submitCheckedTurn = async (
    submittedVersion: number,
    turn: CheckedTurn,
    rollover = false,
  ) => {
    if (savingRef.current || disabledRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setSaveIssue(null);
    try {
      const outcome =
        rollover && props.onRolloverAndSend
          ? await props.onRolloverAndSend(side, turn)
          : await onApproveTurnRef.current(side, turn);
      const unchanged = stateRef.current.version === submittedVersion;
      if (outcome === 'ok') {
        setState((cur) =>
          cur.version === submittedVersion ? clearDraft(cur) : cur,
        );
        setSentNotice(true);
        if (unchanged) finishEditing();
      } else if (outcome === 'expired_check') {
        // Keep the draft intact so the speaker can re-check without retyping.
        setState((cur) =>
          cur.version === submittedVersion ? invalidateCheckedTurn(cur) : cur,
        );
        if (unchanged) setSaveIssue('expired_check');
      } else if (unchanged) {
        setSaveIssue(outcome);
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const runCheckOnState = (candidate: DraftState) => {
    const started = beginTranslationCheck(candidate);
    if (!started) {
      setState(candidate);
      return;
    }
    const directSaveRequested = partnerTurnRef.current;
    const startedConversationId = conversationIdRef.current;
    const startedDirectSaveEpoch = directSaveEpochRef.current;
    setState(started.nextState);
    void mutateRef
      .current({ data: started.input })
      .then((res) => {
        const nextState = applyTranslationCheckSuccess(
          stateRef.current,
          started.requestVersion,
          {
            translatedText: res.translatedText,
            backTranslatedText: res.backTranslatedText,
            checkToken: res.checkToken,
          },
        );
        setState(nextState);
        if (
          directSaveRequested &&
          partnerTurnRef.current &&
          conversationIdRef.current === startedConversationId &&
          directSaveEpochRef.current === startedDirectSaveEpoch &&
          sttSessionIdRef.current === null &&
          nextState.version === started.requestVersion
        ) {
          const direct = approveCheckedTurn(nextState);
          if (direct) {
            void submitCheckedTurn(started.requestVersion, direct.turn, false);
          }
        }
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
    if (side === 'top' && !solo) {
      void props.onRestorePortraitUp();
    }
  };

  const handleApprove = async (rollover = false) => {
    if (saving || props.disabled) return;
    cancelOwnDictation('send');
    const submittedVersion = stateRef.current.version;
    const approved = approveCheckedTurn(stateRef.current);
    if (!approved) return;
    await submitCheckedTurn(submittedVersion, approved.turn, rollover);
  };

  const handleClear = () => {
    cancelOwnDictation('clear');
    setMicTakenOver(false);
    setMicIssue((prev) => (prev === 'blocked' ? prev : null));
    setSaveIssue(null);
    setState((prev) => clearDraft(prev));
    setSentNotice(false);
  };

  const handleManualDraftChange = (text: string) => {
    cancelOwnDictation('manual_edit');
    setMicTakenOver(false);
    setSaveIssue(null);
    setState((prev) => updateDraftText(prev, text));
  };

  const handleOpenEdit = async () => {
    cancelOwnDictation('manual_edit');
    setSentNotice(false);
    setMicTakenOver(false);
    if (side === 'top' && !solo) {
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
    directSaveEpochRef.current += 1;
    props.onBeforeVoiceStart?.();
    setSentNotice(false);
    setMicTakenOver(false);
    setMicIssue(null);
    setTtsFailed(false);
    if (
      stateRef.current.checkingRequestVersion !== null ||
      stateRef.current.checkedTurn !== null
    ) {
      const invalidated = invalidateCheckedTurn(stateRef.current);
      stateRef.current = invalidated;
      setState(invalidated);
    }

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
  const accent =
    side === 'top'
      ? {
          bg: '#f4f7ff',
          chipBg: '#e4ecff',
          chipText: '#1e3a8a',
          bubbleBorder: '#d7e3ff',
          cta: '#2b50c6',
        }
      : {
          bg: '#ffffff',
          chipBg: '#fff0eb',
          chipText: '#9a3412',
          bubbleBorder: '#fce1d8',
          cta: '#d94e32',
        };
  // Translation Attribution (Azure AI Translator terms): one notice for this
  // half whenever it shows received translations or the back-translation.
  const showsMachineTranslation =
    (!solo && !inlineEditing && incoming.length > 0) ||
    (!!state.checkedTurn && !uprightSheetOpen && !partnerTurn);

  return (
    <View
      style={[
        styles.panel,
        solo && styles.soloPanel,
        { backgroundColor: accent.bg, direction: dir },
        listening && {
          borderWidth: 2,
          borderColor: accent.cta,
        },
        rotation === 180 && styles.rotated,
      ]}
    >
      {listening && (
        <View style={styles.listeningGlow} pointerEvents="none">
          <View
            style={[
              styles.listeningGlowBand,
              { backgroundColor: accent.cta, opacity: 0.04 },
            ]}
          />
          <View
            style={[
              styles.listeningGlowBand,
              { backgroundColor: accent.cta, opacity: 0.09 },
            ]}
          />
          <View
            style={[
              styles.listeningGlowBand,
              { backgroundColor: accent.cta, opacity: 0.16 },
            ]}
          />
        </View>
      )}
      <View style={styles.header}>
        <View style={styles.headerStart}>
          <Pressable
            onPress={() => setPickerOpen(true)}
            style={[styles.langChip, { backgroundColor: accent.chipBg }]}
            accessibilityRole="button"
            accessibilityLabel={L.pickLanguage}
          >
            <Text style={[styles.langChipText, { color: accent.chipText }]}>
              {langMeta.nativeName} ▾
            </Text>
          </Pressable>
          {partnerTurn && (
            <Text style={styles.partnerBadge} numberOfLines={1}>
              {soloL.partnerTurn}
            </Text>
          )}
        </View>
        {listening ? (
          <Text style={styles.listeningBadge}>{L.listening}</Text>
        ) : sentNotice ? (
          <Text style={styles.sentBadge}>{L.sent}</Text>
        ) : null}
      </View>

      {!solo && (
        <ScrollView
          ref={scrollRef}
          style={[
            styles.messagesScroll,
            inlineEditing && styles.hiddenMessages,
          ]}
          contentContainerStyle={styles.messagesContent}
          keyboardShouldPersistTaps="handled"
        >
          {incoming.length === 0 ? (
            <Text
              {...cjkTextProps(lang)}
              style={[styles.waitingText, { writingDirection: dir, textAlign }]}
            >
              {L.waiting}
            </Text>
          ) : (
            incoming.map((msg) => {
              const origDir = languageDirection(msg.turn.sourceLang);
              return (
                <View
                  key={msg.id}
                  style={[
                    styles.messageBubble,
                    { borderColor: accent.bubbleBorder },
                  ]}
                >
                  <Text
                    {...cjkTextProps(lang)}
                    style={[
                      styles.translatedText,
                      { writingDirection: dir, textAlign },
                    ]}
                  >
                    {msg.turn.translatedText}
                  </Text>
                  <View style={styles.messageFooter}>
                    <Text
                      {...cjkTextProps(msg.turn.sourceLang)}
                      style={[
                        styles.originalSubtext,
                        {
                          writingDirection: origDir,
                          textAlign: origDir === 'rtl' ? 'right' : 'left',
                        },
                      ]}
                      numberOfLines={2}
                    >
                      {msg.turn.originalText}
                    </Text>
                    <Pressable
                      onPress={() => handlePlayMessage(msg)}
                      style={[
                        styles.playBtn,
                        playingTurn?.messageId === msg.id &&
                          styles.playBtnActive,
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
              );
            })
          )}
        </ScrollView>
      )}

      {listening && !inlineEditing && state.draft.trim().length > 0 && (
        <View
          style={[
            styles.liveDraftBox,
            { borderColor: accent.bubbleBorder, backgroundColor: '#ffffff' },
          ]}
        >
          <ScrollView
            ref={draftScrollRef}
            style={styles.liveDraftScroll}
            nestedScrollEnabled
            onContentSizeChange={() =>
              draftScrollRef.current?.scrollToEnd({ animated: true })
            }
          >
            <Text
              {...cjkTextProps(lang)}
              style={[
                styles.liveDraftText,
                { writingDirection: inputDir, textAlign: inputTextAlign },
              ]}
            >
              {state.draft}
            </Text>
          </ScrollView>
        </View>
      )}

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

      {saveIssue && !uprightSheetOpen && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>
            {saveIssue === 'full'
              ? L.conversationFull
              : saveIssue === 'expired_check'
                ? L.saveFailed
                : L.saveFailed}
          </Text>
          <Pressable
            onPress={() => {
              if (saveIssue === 'expired_check') {
                setSaveIssue(null);
                runCheck();
              } else {
                void handleApprove(saveIssue === 'full');
              }
            }}
            disabled={saving || checking}
            style={styles.saveActionBtn}
            accessibilityRole="button"
          >
            <Text style={styles.saveActionText}>
              {saveIssue === 'full'
                ? L.startNewAndSend
                : saveIssue === 'expired_check'
                  ? L.check
                  : L.retry}
            </Text>
          </Pressable>
        </View>
      )}

      {displayError && !uprightSheetOpen && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{L.errors[displayError]}</Text>
        </View>
      )}

      {state.checkedTurn && !uprightSheetOpen && !partnerTurn && (
        <View style={styles.checkBox}>
          <Text style={styles.checkLabel}>{L.understood}</Text>
          <ScrollView
            style={[
              styles.checkScroll,
              inlineEditing && styles.checkScrollCompact,
            ]}
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
          >
            <Text
              {...cjkTextProps(lang)}
              style={[styles.backText, { writingDirection: dir, textAlign }]}
            >
              {state.checkedTurn.backTranslatedText}
            </Text>
          </ScrollView>
        </View>
      )}

      {showsMachineTranslation && (
        <Text
          {...cjkTextProps(labelLang)}
          testID={`machine-translation-notice-${side}`}
          style={[
            styles.machineTranslationNotice,
            { writingDirection: dir, textAlign },
          ]}
        >
          {L.machineTranslated}
        </Text>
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
            placeholder={L.keyboardPlaceholder}
            placeholderTextColor="#94a3b8"
            multiline
            autoFocus
            style={[
              styles.inlineInput,
              { writingDirection: inputDir, textAlign: inputTextAlign },
            ]}
          />
          <View style={[styles.actionRow, styles.editorActionRow]}>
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
              onPress={readyToSend ? () => void handleApprove(false) : runCheck}
              disabled={saving || props.disabled || (!readyToSend && !canCheck)}
              style={[
                styles.primaryBtn,
                readyToSend && styles.sendBtn,
                (saving || props.disabled || (!readyToSend && !canCheck)) &&
                  styles.disabledBtn,
              ]}
              accessibilityRole="button"
            >
              {checking || saving ? (
                <ActivityIndicator color="#ffffff" size="small" />
              ) : (
                <View style={styles.primaryBtnContent}>
                  <Text style={styles.primaryText}>
                    {readyToSend || partnerTurn ? L.send : L.check}
                  </Text>
                  {(readyToSend || partnerTurn) && (
                    <Text style={styles.primaryArrow}>
                      {dir === 'rtl' ? '←' : '→'}
                    </Text>
                  )}
                </View>
              )}
            </Pressable>
          </View>
        </View>
      ) : (
        <View style={styles.actionRow}>
          <Pressable
            onPress={() => void handleOpenEdit()}
            style={styles.typeBtn}
            accessibilityRole="button"
          >
            <Text
              style={[styles.typeBtnText, { writingDirection: dir, textAlign }]}
              numberOfLines={2}
              ellipsizeMode="tail"
            >
              {state.draft.trim() ? state.draft.trim() : L.typeButton}
            </Text>
          </Pressable>
          <Pressable
            onPress={handleToggleMic}
            style={[
              styles.micBtn,
              {
                backgroundColor:
                  readyToSend && !listening ? accent.chipBg : accent.cta,
              },
              listening && styles.micBtnActive,
            ]}
            accessibilityRole="button"
            accessibilityLabel={listening ? L.stop : L.speak}
          >
            <View style={styles.micIcon} accessible={false}>
              <View
                style={[
                  styles.micCapsule,
                  readyToSend &&
                    !listening && { backgroundColor: accent.chipText },
                ]}
              />
              <View
                style={[
                  styles.micCradle,
                  readyToSend && !listening && { borderColor: accent.chipText },
                ]}
              />
              <View
                style={[
                  styles.micStem,
                  readyToSend &&
                    !listening && { backgroundColor: accent.chipText },
                ]}
              />
            </View>
            <Text
              style={[
                styles.micBtnText,
                readyToSend && !listening && { color: accent.chipText },
              ]}
            >
              {listening ? L.stop : L.speak}
            </Text>
          </Pressable>
          {(canCheck || readyToSend || checking || saving) && !listening && (
            <Pressable
              onPress={readyToSend ? () => void handleApprove(false) : runCheck}
              disabled={checking || saving || props.disabled}
              style={[styles.primaryBtn, readyToSend && styles.sendBtn]}
              accessibilityRole="button"
            >
              {checking || saving ? (
                <ActivityIndicator color="#ffffff" size="small" />
              ) : (
                <View style={styles.primaryBtnContent}>
                  <Text style={styles.primaryText}>
                    {readyToSend || partnerTurn ? L.send : L.check}
                  </Text>
                  {(readyToSend || partnerTurn) && (
                    <Text style={styles.primaryArrow}>
                      {dir === 'rtl' ? '←' : '→'}
                    </Text>
                  )}
                </View>
              )}
            </Pressable>
          )}
        </View>
      )}

      <LanguagePickerModal
        visible={pickerOpen}
        rotationDeg={modalRotation}
        currentLang={lang}
        languages={languages}
        onSelect={props.onSelectLang}
        onClose={() => setPickerOpen(false)}
      />

      <UprightEditSheet
        visible={uprightSheetOpen}
        state={state}
        saving={saving}
        saveIssue={saveIssue}
        onChangeDraft={handleManualDraftChange}
        onCheck={runCheck}
        onSend={() => void handleApprove(false)}
        onSaveAction={() => {
          if (saveIssue === 'expired_check') {
            setSaveIssue(null);
            runCheck();
          } else {
            void handleApprove(saveIssue === 'full');
          }
        }}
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
    overflow: 'hidden',
  },
  soloPanel: {
    flex: 0,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
  },
  headerStart: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  partnerBadge: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1e3a8a',
    flexShrink: 1,
  },
  listeningGlow: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'flex-end',
  },
  listeningGlowBand: {
    height: '22%',
    width: '100%',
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
    minHeight: 40,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: '#e2e8f0',
    justifyContent: 'center',
  },
  langChipText: {
    fontSize: 15,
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
  hiddenMessages: {
    display: 'none',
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
    minHeight: 36,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: '#e2e8f0',
    justifyContent: 'center',
  },
  playBtnActive: {
    backgroundColor: '#0f172a',
  },
  playBtnText: {
    fontSize: 13,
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
  checkScrollCompact: {
    maxHeight: 48,
  },
  liveDraftBox: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  liveDraftScroll: {
    maxHeight: 92,
  },
  liveDraftText: {
    fontSize: 16,
    lineHeight: 23,
    fontWeight: '500',
    color: '#0f172a',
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
  machineTranslationNotice: {
    fontSize: 12,
    color: '#475569',
  },
  editorRow: {
    flex: 1,
    gap: 8,
    justifyContent: 'flex-end',
  },
  inlineInput: {
    flex: 1,
    minHeight: 48,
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
  editorActionRow: {
    justifyContent: 'flex-end',
  },
  micBtn: {
    minHeight: 48,
    paddingHorizontal: 18,
    paddingVertical: 13,
    borderRadius: 12,
    backgroundColor: '#2b50c6',
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  micIcon: {
    width: 14,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micCapsule: {
    width: 7,
    height: 10,
    borderRadius: 4,
    backgroundColor: '#ffffff',
  },
  micCradle: {
    position: 'absolute',
    bottom: 3,
    width: 12,
    height: 7,
    borderBottomLeftRadius: 6,
    borderBottomRightRadius: 6,
    borderLeftWidth: 1.6,
    borderRightWidth: 1.6,
    borderBottomWidth: 1.6,
    borderColor: '#ffffff',
  },
  micStem: {
    width: 1.8,
    height: 4,
    backgroundColor: '#ffffff',
    marginTop: 2,
  },
  micBtnActive: {
    backgroundColor: '#dc2626',
  },
  micBtnText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#ffffff',
  },
  typeBtn: {
    flex: 1,
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
    justifyContent: 'center',
  },
  typeBtnText: {
    fontSize: 15,
    color: '#64748b',
  },
  secondaryBtn: {
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderRadius: 12,
    backgroundColor: '#e2e8f0',
    justifyContent: 'center',
    alignItems: 'center',
  },
  secondaryText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#334155',
  },
  primaryBtn: {
    minHeight: 48,
    paddingHorizontal: 20,
    paddingVertical: 13,
    borderRadius: 12,
    backgroundColor: '#0f172a',
    minWidth: 78,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtn: {
    backgroundColor: '#15803d',
  },
  disabledBtn: {
    backgroundColor: '#94a3b8',
  },
  primaryBtnContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  primaryArrow: {
    fontSize: 16,
    fontWeight: '700',
    color: '#ffffff',
  },
  primaryText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#ffffff',
  },
  saveActionBtn: {
    marginTop: 6,
    alignSelf: 'flex-start',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#b91c1c',
  },
  saveActionText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#ffffff',
  },
});
