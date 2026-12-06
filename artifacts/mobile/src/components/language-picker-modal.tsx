import {
  FALLBACK_LANGUAGES,
  languageDirection,
  type LanguageInfo,
} from '@workspace/shared';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { LangCode } from '../lib/checked-turn';
import { mobileLabelsFor } from '../lib/mobile-labels';
import { OrientedModal } from './oriented-modal';

export function LanguagePickerModal(props: {
  visible: boolean;
  rotationDeg: 0 | 180;
  currentLang: LangCode;
  languages?: readonly LanguageInfo[];
  onSelect: (code: LangCode) => void;
  onClose: () => void;
}) {
  const L = mobileLabelsFor(props.currentLang);
  const dir = languageDirection(props.currentLang);
  const items =
    props.languages && props.languages.length > 0
      ? props.languages
      : FALLBACK_LANGUAGES;

  return (
    <OrientedModal
      visible={props.visible}
      rotationDeg={props.rotationDeg}
      onRequestClose={props.onClose}
    >
      <Text
        style={[
          styles.title,
          {
            writingDirection: dir,
            textAlign: dir === 'rtl' ? 'right' : 'left',
          },
        ]}
      >
        {L.pickLanguage}
      </Text>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator
      >
        {items.map((lang) => {
          const selected = lang.code === props.currentLang;
          const itemDir = languageDirection(lang.code);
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
              <View style={styles.optionLabels}>
                <Text
                  style={[
                    styles.optionText,
                    selected && styles.optionTextSelected,
                    { writingDirection: itemDir },
                  ]}
                >
                  {lang.nativeName}
                </Text>
                {lang.name !== lang.nativeName && (
                  <Text
                    style={[
                      styles.optionSubText,
                      selected && styles.optionSubTextSelected,
                    ]}
                  >
                    {lang.name}
                  </Text>
                )}
              </View>
              {selected && <Text style={styles.checkMark}>✓</Text>}
            </Pressable>
          );
        })}
      </ScrollView>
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
    marginBottom: 12,
  },
  scroll: {
    maxHeight: 340,
  },
  list: {
    gap: 8,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: '#f1f5f9',
  },
  optionSelected: {
    backgroundColor: '#0f172a',
  },
  optionLabels: {
    flexShrink: 1,
    gap: 2,
  },
  optionText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#0f172a',
  },
  optionTextSelected: {
    color: '#ffffff',
  },
  optionSubText: {
    fontSize: 12,
    color: '#64748b',
  },
  optionSubTextSelected: {
    color: '#cbd5e1',
  },
  checkMark: {
    fontSize: 16,
    fontWeight: '700',
    color: '#ffffff',
    marginLeft: 10,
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
