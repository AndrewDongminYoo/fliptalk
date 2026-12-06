import { useCallback, useEffect, useRef, useState } from 'react';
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
import { stopAllAudio } from '../src/lib/audio-runtime';
import type { CheckedTurn, Phase1LangCode } from '../src/lib/checked-turn';
import { labelsFor } from '../src/lib/labels';
import { overlayRotationDeg, type Side } from '../src/lib/orientation-policy';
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
  const [topLang, setTopLang] = useState<Phase1LangCode>('EN-US');
  const [bottomLang, setBottomLang] = useState<Phase1LangCode>('KO');
  const [messages, setMessages] = useState<ApprovedMessage[]>([]);
  const [clearConfirmSide, setClearConfirmSide] = useState<Side | null>(null);
  const [permissionPromptOpen, setPermissionPromptOpen] = useState(false);
  const pendingPermissionRef = useRef<PendingPermissionCallbacks | null>(null);
  const nextIdRef = useRef(1);

  const orientation = useScreenOrientationControl();

  useEffect(() => {
    return () => {
      stopAllAudio();
    };
  }, []);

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
      // Show a bottom-oriented pre-prompt so the OS permission dialog faces the
      // device owner instead of appearing upside down for the top person.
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
  const ownerLabels = labelsFor(bottomLang);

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
          onRequestVoicePermission={handleRequestVoicePermission}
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
                {ownerLabels.newConversation}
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
          onRequestVoicePermission={handleRequestVoicePermission}
        />
      </KeyboardAvoidingView>

      <OrientedModal
        visible={permissionPromptOpen}
        rotationDeg={overlayRotationDeg('bottom', orientation.screenMode)}
        onRequestClose={handleCancelPermission}
      >
        <Text style={styles.dialogTitle}>{ownerLabels.permissionTitle}</Text>
        <Text style={styles.dialogBody}>{ownerLabels.permissionBody}</Text>
        <View style={styles.dialogActions}>
          <Pressable
            onPress={handleCancelPermission}
            style={styles.dialogCancelBtn}
            accessibilityRole="button"
          >
            <Text style={styles.dialogCancelText}>{ownerLabels.cancel}</Text>
          </Pressable>
          <Pressable
            onPress={() => void handleConfirmPermission()}
            style={styles.dialogPrimaryBtn}
            accessibilityRole="button"
          >
            <Text style={styles.dialogConfirmText}>
              {ownerLabels.permissionAllow}
            </Text>
          </Pressable>
        </View>
      </OrientedModal>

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
              stopAllAudio();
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
  dialogPrimaryBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#0f172a',
    alignItems: 'center',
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
