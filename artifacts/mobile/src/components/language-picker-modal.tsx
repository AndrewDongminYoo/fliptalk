import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Phase1LangCode } from '../lib/checked-turn';
import { labelsFor, PHASE1_LANGUAGES } from '../lib/labels';
import { OrientedModal } from './oriented-modal';

export function LanguagePickerModal(props: {
  visible: boolean;
  rotationDeg: 0 | 180;
  currentLang: Phase1LangCode;
  onSelect: (code: Phase1LangCode) => void;
  onClose: () => void;
}) {
  const L = labelsFor(props.currentLang);

  return (
    <OrientedModal
      visible={props.visible}
      rotationDeg={props.rotationDeg}
      onRequestClose={props.onClose}
    >
      <Text style={styles.title}>{L.pickLanguage}</Text>
      <View style={styles.list}>
        {PHASE1_LANGUAGES.map((lang) => {
          const selected = lang.code === props.currentLang;
          return (
            <Pressable
              key={lang.code}
              onPress={() => {
                props.onSelect(lang.code);
                props.onClose();
              }}
              style={[styles.option, selected && styles.optionSelected]}
              accessibilityRole="button"
              accessibilityState={{ selected }}
            >
              <Text
                style={[
                  styles.optionText,
                  selected && styles.optionTextSelected,
                ]}
              >
                {lang.nativeName}
              </Text>
              {selected && <Text style={styles.checkMark}>✓</Text>}
            </Pressable>
          );
        })}
      </View>
      <Pressable
        onPress={props.onClose}
        style={styles.closeButton}
        accessibilityRole="button"
      >
        <Text style={styles.closeText}>{L.close}</Text>
      </Pressable>
    </OrientedModal>
  );
}

const styles = StyleSheet.create({
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 14,
  },
  list: {
    gap: 8,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: '#f1f5f9',
  },
  optionSelected: {
    backgroundColor: '#0f172a',
  },
  optionText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#0f172a',
  },
  optionTextSelected: {
    color: '#ffffff',
  },
  checkMark: {
    fontSize: 16,
    fontWeight: '700',
    color: '#ffffff',
  },
  closeButton: {
    marginTop: 14,
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#e2e8f0',
  },
  closeText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#334155',
  },
});
