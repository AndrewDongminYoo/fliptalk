import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { findLanguageInfo, languageDirection } from '@workspace/shared';
import {
  canApproveTurn,
  isDraftTooLong,
  type DraftState,
} from '../lib/checked-turn';
import { mobileLabelsFor } from '../lib/mobile-labels';
import { cjkTextProps } from '../lib/text-wrap';

export function UprightEditSheet(props: {
  visible: boolean;
  state: DraftState;
  saving?: boolean;
  saveIssue?: 'full' | 'expired_check' | 'error' | null;
  onChangeDraft: (text: string) => void;
  onCheck: () => void;
  onSend: () => void;
  onSaveAction?: () => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const { state, saving = false, saveIssue = null } = props;
  const L = mobileLabelsFor(state.sourceLang);
  const sourceInfo = findLanguageInfo(state.sourceLang);
  const targetInfo = findLanguageInfo(state.targetLang);
  const dir = languageDirection(state.sourceLang);
  const textAlign = dir === 'rtl' ? 'right' : 'left';
  const checking = state.checkingRequestVersion !== null;
  const tooLong = isDraftTooLong(state);
  const displayError = tooLong ? 'too_long' : state.error;
  const readyToSend = canApproveTurn(state);
  const canCheck =
    state.draft.trim().length > 0 && !tooLong && !checking && !readyToSend;

  return (
    <Modal
      visible={props.visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={props.onClose}
    >
      <SafeAreaView style={styles.safeArea}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={styles.header}>
            <View>
              <Text style={styles.heading}>{L.editHeading}</Text>
              <Text style={styles.pair}>
                {sourceInfo.nativeName} → {targetInfo.nativeName}
              </Text>
            </View>
            <Pressable
              onPress={props.onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
            >
              <Text style={styles.closeText}>{L.close}</Text>
            </Pressable>
          </View>

          <View style={styles.cueBanner}>
            <Text {...cjkTextProps(state.sourceLang)} style={styles.cueText}>
              {L.turnDeviceCue}
            </Text>
          </View>

          <ScrollView
            style={styles.flex}
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled"
          >
            <TextInput
              value={state.draft}
              onChangeText={props.onChangeDraft}
              placeholder={L.keyboardPlaceholder}
              placeholderTextColor="#94a3b8"
              multiline
              autoFocus
              style={[styles.input, { writingDirection: dir, textAlign }]}
              textAlignVertical="top"
            />

            {saveIssue && (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>
                  {saveIssue === 'full' ? L.conversationFull : L.saveFailed}
                </Text>
                {props.onSaveAction && (
                  <Pressable
                    onPress={props.onSaveAction}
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
                )}
              </View>
            )}

            {displayError && (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{L.errors[displayError]}</Text>
              </View>
            )}

            {state.checkedTurn && (
              <View style={styles.checkBox}>
                <Text style={styles.checkLabel}>{L.understood}</Text>
                <Text
                  {...cjkTextProps(state.sourceLang)}
                  style={[
                    styles.backText,
                    { writingDirection: dir, textAlign },
                  ]}
                >
                  {state.checkedTurn.backTranslatedText}
                </Text>
              </View>
            )}

            {state.checkedTurn && (
              <Text
                {...cjkTextProps(state.sourceLang)}
                testID="machine-translation-notice"
                style={[
                  styles.machineTranslationNotice,
                  { writingDirection: dir, textAlign },
                ]}
              >
                {L.machineTranslated}
              </Text>
            )}
          </ScrollView>

          <View style={styles.footer}>
            {state.draft.length > 0 && (
              <Pressable
                onPress={props.onClear}
                style={styles.secondaryBtn}
                accessibilityRole="button"
              >
                <Text style={styles.secondaryText}>{L.clear}</Text>
              </Pressable>
            )}
            <Pressable
              onPress={readyToSend ? props.onSend : props.onCheck}
              disabled={saving || (!readyToSend && !canCheck)}
              style={[
                styles.primaryBtn,
                readyToSend && styles.sendBtn,
                (saving || (!readyToSend && !canCheck)) && styles.disabledBtn,
              ]}
              accessibilityRole="button"
            >
              {checking || saving ? (
                <ActivityIndicator color="#ffffff" size="small" />
              ) : (
                <Text style={styles.primaryText}>
                  {readyToSend ? L.send : L.check}
                </Text>
              )}
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e2e8f0',
  },
  heading: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0f172a',
  },
  pair: {
    fontSize: 13,
    color: '#64748b',
    marginTop: 2,
  },
  closeBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#f1f5f9',
  },
  closeText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#334155',
  },
  cueBanner: {
    backgroundColor: '#eff6ff',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#bfdbfe',
  },
  cueText: {
    fontSize: 13,
    fontWeight: '500',
    color: '#1e40af',
  },
  body: {
    padding: 20,
    gap: 14,
  },
  input: {
    minHeight: 130,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 14,
    padding: 14,
    fontSize: 18,
    lineHeight: 26,
    color: '#0f172a',
    backgroundColor: '#f8fafc',
  },
  errorBox: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  errorText: {
    fontSize: 14,
    color: '#b91c1c',
  },
  checkBox: {
    padding: 16,
    borderRadius: 14,
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#bbf7d0',
    gap: 6,
  },
  checkLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#166534',
  },
  backText: {
    fontSize: 18,
    fontWeight: '600',
    lineHeight: 26,
    color: '#14532d',
  },
  machineTranslationNotice: {
    fontSize: 12,
    color: '#475569',
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    padding: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#e2e8f0',
    backgroundColor: '#ffffff',
  },
  secondaryBtn: {
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: '#f1f5f9',
    justifyContent: 'center',
  },
  secondaryText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#334155',
  },
  primaryBtn: {
    flex: 1,
    paddingVertical: 14,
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
    fontSize: 16,
    fontWeight: '700',
    color: '#ffffff',
  },
  saveActionBtn: {
    marginTop: 8,
    alignSelf: 'flex-start',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 8,
    backgroundColor: '#b91c1c',
  },
  saveActionText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#ffffff',
  },
});
