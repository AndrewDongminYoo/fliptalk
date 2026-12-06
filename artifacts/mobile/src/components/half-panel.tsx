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

  const pressingActionRef = useRef(false);
  const prevScreenModeRef = useRef<ScreenMode>(screenMode);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const checkMutation = useCheckTranslation();

  useEffect(() => {
    const prevMode = prevScreenModeRef.current;
    prevScreenModeRef.current = screenMode;
    if (shouldCloseTopInlineEditor(side, prevMode, screenMode)) {
      setInlineEditing(false);
    }
  }, [screenMode, side]);

  useEffect(() => {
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

  const runCheck = () => {
    const started = beginTranslationCheck(stateRef.current);
    if (!started) return;
    setState(started.nextState);
    void checkMutation
      .mutateAsync({ data: started.input })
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

  const finishEditing = () => {
    setInlineEditing(false);
    setUprightSheetOpen(false);
    if (side === 'top') {
      void props.onRestorePortraitUp();
    }
  };

  const handleApprove = () => {
    const approved = approveCheckedTurn(stateRef.current);
    if (!approved) return;
    setState(approved.nextState);
    props.onApproveTurn(side, approved.turn);
    setSentNotice(true);
    finishEditing();
  };

  const handleClear = () => {
    setState((prev) => clearDraft(prev));
    setSentNotice(false);
  };

  const handleOpenEdit = async () => {
    setSentNotice(false);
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
        {sentNotice && <Text style={styles.sentBadge}>{L.sent}</Text>}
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
              <Text style={styles.originalSubtext}>
                {msg.turn.originalText}
              </Text>
            </View>
          ))
        )}
      </ScrollView>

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
            onChangeText={(text) =>
              setState((prev) => updateDraftText(prev, text))
            }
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
          {(canCheck || readyToSend || checking) && (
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
        onChangeDraft={(text) =>
          setState((prev) => updateDraftText(prev, text))
        }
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
    gap: 4,
  },
  translatedText: {
    fontSize: 20,
    fontWeight: '600',
    lineHeight: 28,
    color: '#0f172a',
  },
  originalSubtext: {
    fontSize: 13,
    color: '#64748b',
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
