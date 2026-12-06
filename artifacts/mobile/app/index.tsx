import { useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { HalfPanel, type ApprovedMessage } from '../src/components/half-panel';
import { OrientedModal } from '../src/components/oriented-modal';
import type { CheckedTurn, Phase1LangCode } from '../src/lib/checked-turn';
import { labelsFor } from '../src/lib/labels';
import { overlayRotationDeg, type Side } from '../src/lib/orientation-policy';
import { useScreenOrientationControl } from '../src/lib/use-screen-orientation';

export default function ConversationScreen() {
  const [topLang, setTopLang] = useState<Phase1LangCode>('EN-US');
  const [bottomLang, setBottomLang] = useState<Phase1LangCode>('KO');
  const [messages, setMessages] = useState<ApprovedMessage[]>([]);
  const [clearConfirmSide, setClearConfirmSide] = useState<Side | null>(null);
  const nextIdRef = useRef(1);

  const orientation = useScreenOrientationControl();

  const handleSelectLang = (side: Side, nextCode: Phase1LangCode) => {
    if (side === 'top') {
      if (nextCode === topLang) return;
      if (nextCode === bottomLang) setBottomLang(topLang);
      setTopLang(nextCode);
    } else {
      if (nextCode === bottomLang) return;
      if (nextCode === topLang) setTopLang(bottomLang);
      setBottomLang(nextCode);
    }
  };

  const handleApproveTurn = (senderSide: Side, turn: CheckedTurn) => {
    const id = nextIdRef.current++;
    setMessages((prev) => [...prev, { id, senderSide, turn }]);
  };

  const topIncoming = messages.filter((m) => m.senderSide === 'bottom');
  const bottomIncoming = messages.filter((m) => m.senderSide === 'top');

  const confirmLang = clearConfirmSide === 'top' ? topLang : bottomLang;
  const confirmLabels = labelsFor(confirmLang);

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <HalfPanel
          side="top"
          lang={topLang}
          otherLang={bottomLang}
          incoming={topIncoming}
          screenMode={orientation.screenMode}
          supportsPortraitDown={orientation.supportsPortraitDown}
          onSelectLang={(code) => handleSelectLang('top', code)}
          onApproveTurn={handleApproveTurn}
          onEnterPortraitDown={orientation.enterPortraitDown}
          onRestorePortraitUp={orientation.restorePortraitUp}
        />

        <View style={styles.divider}>
          <Pressable
            onPress={() => {
              setTopLang(bottomLang);
              setBottomLang(topLang);
            }}
            style={styles.dividerBtn}
            accessibilityRole="button"
            accessibilityLabel="Swap languages"
          >
            <Text style={styles.dividerBtnText}>⇅</Text>
          </Pressable>
          {messages.length > 0 && (
            <Pressable
              onPress={() =>
                setClearConfirmSide(
                  orientation.screenMode === 'portrait_down' ? 'top' : 'bottom',
                )
              }
              style={styles.dividerBtn}
              accessibilityRole="button"
            >
              <Text style={styles.dividerBtnText}>
                {labelsFor(bottomLang).newConversation}
              </Text>
            </Pressable>
          )}
        </View>

        <HalfPanel
          side="bottom"
          lang={bottomLang}
          otherLang={topLang}
          incoming={bottomIncoming}
          screenMode={orientation.screenMode}
          supportsPortraitDown={orientation.supportsPortraitDown}
          onSelectLang={(code) => handleSelectLang('bottom', code)}
          onApproveTurn={handleApproveTurn}
          onEnterPortraitDown={orientation.enterPortraitDown}
          onRestorePortraitUp={orientation.restorePortraitUp}
        />
      </KeyboardAvoidingView>

      <OrientedModal
        visible={clearConfirmSide !== null}
        rotationDeg={overlayRotationDeg(
          clearConfirmSide ?? 'bottom',
          orientation.screenMode,
        )}
        onRequestClose={() => setClearConfirmSide(null)}
      >
        <Text style={styles.dialogTitle}>
          {confirmLabels.newConversationConfirmTitle}
        </Text>
        <Text style={styles.dialogBody}>
          {confirmLabels.newConversationConfirmBody}
        </Text>
        <View style={styles.dialogActions}>
          <Pressable
            onPress={() => setClearConfirmSide(null)}
            style={styles.dialogCancelBtn}
            accessibilityRole="button"
          >
            <Text style={styles.dialogCancelText}>{confirmLabels.cancel}</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setMessages([]);
              setClearConfirmSide(null);
            }}
            style={styles.dialogConfirmBtn}
            accessibilityRole="button"
          >
            <Text style={styles.dialogConfirmText}>
              {confirmLabels.confirm}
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
    backgroundColor: '#ffffff',
  },
  flex: {
    flex: 1,
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingVertical: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: '#cbd5e1',
    backgroundColor: '#f1f5f9',
  },
  dividerBtn: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#ffffff',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#cbd5e1',
  },
  dividerBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
  },
  dialogTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 8,
  },
  dialogBody: {
    fontSize: 14,
    lineHeight: 20,
    color: '#475569',
    marginBottom: 18,
  },
  dialogActions: {
    flexDirection: 'row',
    gap: 10,
  },
  dialogCancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
  },
  dialogCancelText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#334155',
  },
  dialogConfirmBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#dc2626',
    alignItems: 'center',
  },
  dialogConfirmText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#ffffff',
  },
});
