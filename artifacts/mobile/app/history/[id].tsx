import { useQueryClient } from '@tanstack/react-query';
import {
  getGetConversationQueryKey,
  getGetConversationStatsQueryKey,
  getListConversationsQueryKey,
  useDeleteConversation,
  useGetConversation,
  useUpdateConversation,
} from '@workspace/api-client-react';
import {
  findLanguageInfo,
  labelsFor,
  languageDirection,
} from '@workspace/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { stopAllAudio } from '../../src/lib/audio-runtime';
import { useAuth } from '../../src/lib/auth';
import { isSessionExpiredError } from '../../src/lib/conversation-loader';
import {
  readRememberedConversationId,
  storeRememberedConversationId,
} from '../../src/lib/storage';
import { cjkTextProps } from '../../src/lib/text-wrap';
import { speakTranslation } from '../../src/lib/tts';

export default function HistoryDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const queryClient = useQueryClient();
  const auth = useAuth();

  const convId = params.id ? Number.parseInt(params.id, 10) : 0;
  const validId = Number.isInteger(convId) && convId > 0;

  const convQuery = useGetConversation(convId, {
    query: { enabled: auth.sessionReady && validId, retry: false },
  });
  const updateMutation = useUpdateConversation();
  const deleteMutation = useDeleteConversation();

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [playingId, setPlayingId] = useState<number | null>(null);

  useEffect(() => {
    return () => {
      stopAllAudio();
    };
  }, []);

  useEffect(() => {
    if (isSessionExpiredError(convQuery.error)) {
      void auth.handleSessionExpired();
    }
  }, [auth, convQuery.error]);

  useEffect(() => {
    if (convQuery.data) {
      setTitleDraft(convQuery.data.title ?? '');
    }
  }, [convQuery.data]);

  const handleSaveTitle = async () => {
    if (!validId) return;
    try {
      await updateMutation.mutateAsync({
        id: convId,
        data: { title: titleDraft.trim() },
      });
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: getGetConversationQueryKey(convId),
        }),
        queryClient.invalidateQueries({
          queryKey: getListConversationsQueryKey(),
        }),
      ]);
      setEditingTitle(false);
    } catch {
      Alert.alert('제목을 저장하지 못했어요', '잠시 뒤 다시 시도해 주세요.');
    }
  };

  const handleDelete = () => {
    Alert.alert(
      '이 대화를 삭제할까요?',
      '삭제한 대화와 메시지는 되돌릴 수 없어요.',
      [
        { text: '취소', style: 'cancel' },
        {
          text: '삭제',
          style: 'destructive',
          onPress: () => {
            void deleteMutation
              .mutateAsync({ id: convId })
              .then(async () => {
                const remembered = await readRememberedConversationId();
                if (remembered === convId) {
                  await storeRememberedConversationId(null);
                }
                await Promise.all([
                  queryClient.invalidateQueries({
                    queryKey: getGetConversationQueryKey(convId),
                  }),
                  queryClient.invalidateQueries({
                    queryKey: getListConversationsQueryKey(),
                  }),
                  queryClient.invalidateQueries({
                    queryKey: getGetConversationStatsQueryKey(),
                  }),
                ]);
                router.back();
              })
              .catch(() => {
                Alert.alert('삭제하지 못했어요', '잠시 뒤 다시 시도해 주세요.');
              });
          },
        },
      ],
    );
  };

  const conv = convQuery.data;

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          style={styles.headerBtn}
          accessibilityRole="button"
        >
          <Text style={styles.headerBtnText}>← 기록</Text>
        </Pressable>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {conv?.title || '대화 상세'}
        </Text>
        <Pressable
          onPress={handleDelete}
          style={styles.deleteBtn}
          accessibilityRole="button"
        >
          <Text style={styles.deleteBtnText}>삭제</Text>
        </Pressable>
      </View>

      {convQuery.isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#0f172a" />
        </View>
      ) : convQuery.isError || !conv ? (
        <View style={styles.center}>
          <Text style={styles.emptyText}>대화를 불러오지 못했어요.</Text>
          <Pressable
            onPress={() => void convQuery.refetch()}
            style={styles.primaryBtn}
            accessibilityRole="button"
          >
            <Text style={styles.primaryBtnText}>다시 시도</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <View style={styles.metaBar}>
            <Text style={styles.pairText}>
              {conv.messages[0]?.speaker === 'top'
                ? `${findLanguageInfo(conv.topLang).nativeName} ↔ ${findLanguageInfo(conv.bottomLang).nativeName}`
                : `${findLanguageInfo(conv.bottomLang).nativeName} ↔ ${findLanguageInfo(conv.topLang).nativeName}`}
            </Text>
            {conv.messages.length > 0 && (
              <Text
                {...cjkTextProps('KO')}
                testID="machine-translation-notice"
                style={styles.machineTranslationNotice}
              >
                {labelsFor('KO').machineTranslated}
              </Text>
            )}
            {editingTitle ? (
              <View style={styles.titleEditRow}>
                <TextInput
                  value={titleDraft}
                  onChangeText={setTitleDraft}
                  placeholder="대화 제목 입력"
                  placeholderTextColor="#94a3b8"
                  style={styles.titleInput}
                  autoFocus
                />
                <Pressable
                  onPress={() => void handleSaveTitle()}
                  style={styles.saveTitleBtn}
                  accessibilityRole="button"
                >
                  <Text style={styles.saveTitleText}>저장</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setTitleDraft(conv.title ?? '');
                    setEditingTitle(false);
                  }}
                  style={styles.cancelTitleBtn}
                  accessibilityRole="button"
                >
                  <Text style={styles.cancelTitleText}>취소</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.metaActions}>
                <Pressable
                  onPress={() => setEditingTitle(true)}
                  style={styles.smallBtn}
                  accessibilityRole="button"
                >
                  <Text style={styles.smallBtnText}>제목 편집</Text>
                </Pressable>
                <Pressable
                  onPress={() =>
                    router.replace({
                      pathname: '/',
                      params: { conversationId: String(conv.id) },
                    })
                  }
                  style={styles.resumeBtn}
                  accessibilityRole="button"
                >
                  <Text style={styles.resumeBtnText}>이 대화 이어서 하기</Text>
                </Pressable>
              </View>
            )}
          </View>

          <FlatList
            data={conv.messages}
            keyExtractor={(item) => String(item.id)}
            contentContainerStyle={styles.listContent}
            ListEmptyComponent={
              <Text style={styles.emptyText}>저장된 메시지가 없어요.</Text>
            }
            renderItem={({ item }) => {
              const isTop = item.speaker === 'top';
              const origDir = languageDirection(item.sourceLang);
              const transDir = languageDirection(item.targetLang);
              return (
                <View
                  style={[
                    styles.msgCard,
                    isTop ? styles.msgTop : styles.msgBottom,
                  ]}
                >
                  <View style={styles.msgHeader}>
                    <Text style={styles.speakerLabel}>
                      {isTop ? '상대방' : '나'} ·{' '}
                      {findLanguageInfo(item.sourceLang).nativeName} →{' '}
                      {findLanguageInfo(item.targetLang).nativeName}
                    </Text>
                    <Pressable
                      onPress={() => {
                        setPlayingId(item.id);
                        void speakTranslation({
                          text: item.translatedText,
                          lang: item.targetLang,
                          onDone: () =>
                            setPlayingId((cur) =>
                              cur === item.id ? null : cur,
                            ),
                          onError: () =>
                            setPlayingId((cur) =>
                              cur === item.id ? null : cur,
                            ),
                        });
                      }}
                      style={[
                        styles.playBtn,
                        playingId === item.id && styles.playBtnActive,
                      ]}
                      accessibilityRole="button"
                    >
                      <Text
                        style={[
                          styles.playBtnText,
                          playingId === item.id && styles.playBtnTextActive,
                        ]}
                      >
                        다시 듣기
                      </Text>
                    </Pressable>
                  </View>
                  <Text
                    {...cjkTextProps(item.targetLang)}
                    style={[
                      styles.translatedText,
                      {
                        writingDirection: transDir,
                        textAlign: transDir === 'rtl' ? 'right' : 'left',
                      },
                    ]}
                  >
                    {item.translatedText}
                  </Text>
                  <Text
                    {...cjkTextProps(item.sourceLang)}
                    style={[
                      styles.originalText,
                      {
                        writingDirection: origDir,
                        textAlign: origDir === 'rtl' ? 'right' : 'left',
                      },
                    ]}
                  >
                    {item.originalText}
                  </Text>
                </View>
              );
            }}
          />
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    gap: 10,
  },
  headerTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
    textAlign: 'center',
  },
  headerBtn: {
    minHeight: 40,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#f1f5f9',
    justifyContent: 'center',
  },
  headerBtnText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#334155',
  },
  deleteBtn: {
    minHeight: 40,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#fee2e2',
    justifyContent: 'center',
  },
  deleteBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#b91c1c',
  },
  metaBar: {
    backgroundColor: '#ffffff',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    gap: 10,
  },
  pairText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1d4ed8',
  },
  machineTranslationNotice: {
    fontSize: 12,
    color: '#475569',
  },
  metaActions: {
    flexDirection: 'row',
    gap: 8,
  },
  smallBtn: {
    minHeight: 44,
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 10,
    backgroundColor: '#f1f5f9',
    justifyContent: 'center',
  },
  smallBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#334155',
  },
  resumeBtn: {
    minHeight: 44,
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 10,
    backgroundColor: '#0f172a',
    justifyContent: 'center',
  },
  resumeBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#ffffff',
  },
  titleEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  titleInput: {
    flex: 1,
    backgroundColor: '#f1f5f9',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
    color: '#0f172a',
  },
  saveTitleBtn: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#0f172a',
  },
  saveTitleText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#ffffff',
  },
  cancelTitleBtn: {
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: '#e2e8f0',
  },
  cancelTitleText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 24,
  },
  emptyText: {
    fontSize: 15,
    color: '#64748b',
    textAlign: 'center',
  },
  primaryBtn: {
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 10,
    backgroundColor: '#0f172a',
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#ffffff',
  },
  listContent: {
    padding: 16,
    gap: 12,
  },
  msgCard: {
    borderRadius: 14,
    padding: 14,
    gap: 6,
    borderWidth: 1,
  },
  msgTop: {
    backgroundColor: '#eff6ff',
    borderColor: '#bfdbfe',
  },
  msgBottom: {
    backgroundColor: '#fff7ed',
    borderColor: '#fed7aa',
  },
  msgHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  speakerLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  playBtn: {
    minHeight: 36,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    justifyContent: 'center',
  },
  playBtnActive: {
    backgroundColor: '#0f172a',
    borderColor: '#0f172a',
  },
  playBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
  },
  playBtnTextActive: {
    color: '#ffffff',
  },
  translatedText: {
    fontSize: 17,
    fontWeight: '700',
    color: '#0f172a',
    lineHeight: 24,
  },
  originalText: {
    fontSize: 13,
    color: '#475569',
    lineHeight: 19,
  },
});
