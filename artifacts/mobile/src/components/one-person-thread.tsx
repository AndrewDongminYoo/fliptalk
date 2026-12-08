import {
  findLanguageInfo,
  languageDirection,
  type LanguageInfo,
} from '@workspace/shared';
import { useEffect, useRef, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { LangCode } from '../lib/checked-turn';
import { mobileLabelsFor } from '../lib/mobile-labels';
import { resolveSoloUiLabels } from '../lib/solo-mode';
import { cjkTextProps } from '../lib/text-wrap';
import type { ApprovedMessage } from './half-panel';

export function OnePersonThread(props: {
  messages: readonly ApprovedMessage[];
  ownerLang: LangCode;
  languages: readonly LanguageInfo[];
  playingMessageId: number | null;
  speechNotice: string | null;
  onPlayMessage: (msg: ApprovedMessage) => void;
  onStopPlayback: () => void;
}) {
  const {
    messages,
    ownerLang,
    languages,
    playingMessageId,
    speechNotice,
    onPlayMessage,
    onStopPlayback,
  } = props;
  const uiDir = languageDirection(ownerLang);
  const uiTextAlign = uiDir === 'rtl' ? 'right' : 'left';
  const soloL = resolveSoloUiLabels(ownerLang);
  const mobileL = mobileLabelsFor(ownerLang);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    if (messages.length > 0) {
      scrollRef.current?.scrollToEnd({ animated: true });
    }
  }, [messages.length]);

  const langName = (code: string) =>
    findLanguageInfo(code, languages).nativeName;

  return (
    <View style={[styles.container, { direction: uiDir }]}>
      {speechNotice && (
        <View style={styles.noticeBanner} accessibilityRole="alert">
          <Text
            {...cjkTextProps(ownerLang)}
            style={[
              styles.noticeText,
              { writingDirection: uiDir, textAlign: uiTextAlign },
            ]}
          >
            {speechNotice}
          </Text>
        </View>
      )}
      {messages.length > 0 && (
        <Text
          {...cjkTextProps(ownerLang)}
          testID="machine-translation-notice"
          style={[
            styles.machineTranslationNotice,
            { writingDirection: uiDir, textAlign: uiTextAlign },
          ]}
        >
          {mobileL.machineTranslated}
        </Text>
      )}
      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        {messages.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text
              {...cjkTextProps(ownerLang)}
              style={[
                styles.emptyText,
                { writingDirection: uiDir, textAlign: uiTextAlign },
              ]}
            >
              {mobileL.waiting}
            </Text>
          </View>
        ) : (
          messages.map((msg) => {
            const isPartner = msg.senderSide === 'top';
            const isPlaying = playingMessageId === msg.id;
            const targetDir = languageDirection(msg.turn.targetLang);
            const sourceDir = languageDirection(msg.turn.sourceLang);
            return (
              <View
                key={msg.id}
                style={[
                  styles.card,
                  isPartner ? styles.partnerCard : styles.ownerCard,
                ]}
              >
                <View style={styles.cardHeader}>
                  <Text
                    style={[
                      styles.speakerTag,
                      isPartner ? styles.partnerTag : styles.ownerTag,
                    ]}
                    numberOfLines={1}
                  >
                    {langName(msg.turn.sourceLang)} →{' '}
                    {langName(msg.turn.targetLang)}
                  </Text>
                  <Pressable
                    onPress={() =>
                      isPlaying ? onStopPlayback() : onPlayMessage(msg)
                    }
                    style={[styles.playBtn, isPlaying && styles.playBtnActive]}
                    accessibilityRole="button"
                    accessibilityLabel={isPlaying ? soloL.stop : soloL.play}
                  >
                    <Text
                      style={[
                        styles.playBtnText,
                        isPlaying && styles.playBtnTextActive,
                      ]}
                    >
                      {isPlaying ? soloL.stop : soloL.play}
                    </Text>
                  </Pressable>
                </View>

                <Text
                  {...cjkTextProps(msg.turn.targetLang)}
                  style={[
                    styles.translatedText,
                    {
                      writingDirection: targetDir,
                      textAlign: targetDir === 'rtl' ? 'right' : 'left',
                    },
                  ]}
                >
                  {msg.turn.translatedText}
                </Text>

                <Text
                  {...cjkTextProps(msg.turn.sourceLang)}
                  style={[
                    styles.originalText,
                    {
                      writingDirection: sourceDir,
                      textAlign: sourceDir === 'rtl' ? 'right' : 'left',
                    },
                  ]}
                >
                  {msg.turn.originalText}
                </Text>
              </View>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  noticeBanner: {
    marginHorizontal: 14,
    marginTop: 10,
    backgroundColor: '#fef2f2',
    borderColor: '#fecaca',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  noticeText: {
    fontSize: 13,
    lineHeight: 19,
    color: '#991b1b',
  },
  machineTranslationNotice: {
    marginHorizontal: 14,
    marginTop: 10,
    fontSize: 12,
    color: '#475569',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: 14,
    gap: 12,
    flexGrow: 1,
  },
  emptyBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 32,
  },
  emptyText: {
    fontSize: 15,
    color: '#64748b',
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 8,
  },
  ownerCard: {
    backgroundColor: '#ffffff',
    borderColor: '#fce1d8',
  },
  partnerCard: {
    backgroundColor: '#f4f7ff',
    borderColor: '#d7e3ff',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  speakerTag: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '700',
  },
  ownerTag: {
    color: '#9a3412',
  },
  partnerTag: {
    color: '#1e3a8a',
  },
  playBtn: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: '#e2e8f0',
    justifyContent: 'center',
    alignItems: 'center',
  },
  playBtnActive: {
    backgroundColor: '#0f172a',
  },
  playBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
  },
  playBtnTextActive: {
    color: '#ffffff',
  },
  translatedText: {
    fontSize: 24,
    lineHeight: 32,
    fontWeight: '700',
    color: '#0f172a',
  },
  originalText: {
    fontSize: 14,
    lineHeight: 20,
    color: '#475569',
  },
});
