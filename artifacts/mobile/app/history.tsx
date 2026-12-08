import { useQueryClient } from '@tanstack/react-query';
import {
  getGetConversationQueryKey,
  getGetConversationStatsQueryKey,
  getListConversationsQueryKey,
  listConversations,
  useDeleteConversation,
  useGetConversationStats,
  useListConversations,
  type ConversationSummary,
} from '@workspace/api-client-react';
import {
  findLanguageInfo,
  labelsFor,
  languageDirection,
} from '@workspace/shared';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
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
import { useAuth } from '../src/lib/auth';
import { isSessionExpiredError } from '../src/lib/conversation-loader';
import {
  readRememberedConversationId,
  storeRememberedConversationId,
} from '../src/lib/storage';
import { cjkTextProps } from '../src/lib/text-wrap';

const PAGE_LIMIT = 100;

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('ko-KR', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function HistoryScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const auth = useAuth();

  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [extraPages, setExtraPages] = useState<ConversationSummary[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const searchEpochRef = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    searchEpochRef.current += 1;
    setExtraPages([]);
    setLoadingMore(false);
  }, [debouncedQuery, auth.identityVersion]);

  const queryParams = useMemo(
    () => (debouncedQuery ? { q: debouncedQuery } : undefined),
    [debouncedQuery],
  );

  const listQuery = useListConversations(queryParams, {
    query: { enabled: auth.sessionReady },
  });
  const statsQuery = useGetConversationStats({
    query: { enabled: auth.sessionReady },
  });
  const deleteMutation = useDeleteConversation();

  useEffect(() => {
    if (isSessionExpiredError(listQuery.error)) {
      void auth.handleSessionExpired();
    }
  }, [auth, listQuery.error]);

  useEffect(() => {
    if (listQuery.data) {
      setHasMore(listQuery.data.length >= PAGE_LIMIT);
    }
  }, [listQuery.data]);

  const items = useMemo(() => {
    const first = listQuery.data ?? [];
    if (extraPages.length === 0) return first;
    const seen = new Set(first.map((c) => c.id));
    return [...first, ...extraPages.filter((c) => !seen.has(c.id))];
  }, [listQuery.data, extraPages]);

  const handleLoadMore = async () => {
    if (loadingMore || items.length === 0) return;
    const last = items[items.length - 1];
    if (!last) return;
    const requestEpoch = searchEpochRef.current;
    const requestQuery = debouncedQuery;
    setLoadingMore(true);
    try {
      const next = await listConversations({
        ...(requestQuery ? { q: requestQuery } : {}),
        beforeUpdatedAt: last.updatedAt,
        beforeId: last.id,
      });
      if (requestEpoch !== searchEpochRef.current) return;
      setExtraPages((prev) => [...prev, ...next]);
      setHasMore(next.length >= PAGE_LIMIT);
    } catch (err) {
      if (requestEpoch !== searchEpochRef.current) return;
      if (isSessionExpiredError(err)) {
        await auth.handleSessionExpired();
      }
    } finally {
      if (requestEpoch === searchEpochRef.current) {
        setLoadingMore(false);
      }
    }
  };

  const handleDelete = (conv: ConversationSummary) => {
    Alert.alert(
      '대화를 삭제할까요?',
      '삭제한 대화와 메시지는 되돌릴 수 없어요.',
      [
        { text: '취소', style: 'cancel' },
        {
          text: '삭제',
          style: 'destructive',
          onPress: () => {
            void deleteMutation
              .mutateAsync({ id: conv.id })
              .then(async () => {
                setExtraPages((prev) => prev.filter((c) => c.id !== conv.id));
                const remembered = await readRememberedConversationId();
                if (remembered === conv.id) {
                  await storeRememberedConversationId(null);
                }
                await Promise.all([
                  queryClient.invalidateQueries({
                    queryKey: getGetConversationQueryKey(conv.id),
                  }),
                  queryClient.invalidateQueries({
                    queryKey: getListConversationsQueryKey(),
                  }),
                  queryClient.invalidateQueries({
                    queryKey: getGetConversationStatsQueryKey(),
                  }),
                ]);
              })
              .catch((err) => {
                if (isSessionExpiredError(err)) {
                  void auth.handleSessionExpired();
                } else {
                  Alert.alert(
                    '삭제하지 못했어요',
                    '잠시 뒤 다시 시도해 주세요.',
                  );
                }
              });
          },
        },
      ],
    );
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          style={styles.backBtn}
          accessibilityRole="button"
        >
          <Text style={styles.backBtnText}>← 대화</Text>
        </Pressable>
        <Text style={styles.headerTitle}>대화 기록</Text>
        <Pressable
          onPress={() => router.push('/account')}
          style={styles.backBtn}
          accessibilityRole="button"
        >
          <Text style={styles.backBtnText}>계정</Text>
        </Pressable>
      </View>

      {statsQuery.data && (
        <View style={styles.statsBar}>
          <Text style={styles.statsText}>
            대화 {statsQuery.data.totalConversations}개 · 메시지{' '}
            {statsQuery.data.totalMessages}개
          </Text>
        </View>
      )}

      <View style={styles.searchWrap}>
        <TextInput
          value={searchInput}
          onChangeText={setSearchInput}
          placeholder="대화 제목이나 내용 검색"
          placeholderTextColor="#94a3b8"
          style={styles.searchInput}
          returnKeyType="search"
          clearButtonMode="while-editing"
        />
      </View>

      {auth.loading || listQuery.isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#0f172a" />
        </View>
      ) : auth.sessionFailed || listQuery.isError ? (
        <View style={styles.center}>
          <Text style={styles.emptyText}>대화 기록을 불러오지 못했어요.</Text>
          <Pressable
            onPress={() => {
              if (auth.sessionFailed) {
                void auth.refreshSession();
              } else {
                void listQuery.refetch();
              }
            }}
            style={styles.retryBtn}
            accessibilityRole="button"
          >
            <Text style={styles.retryBtnText}>다시 시도</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={
            items.length === 0 ? styles.emptyContainer : styles.listContent
          }
          ListHeaderComponent={
            items.length > 0 ? (
              <Text
                {...cjkTextProps('KO')}
                testID="machine-translation-notice"
                style={styles.machineTranslationNotice}
              >
                {labelsFor('KO').machineTranslated}
              </Text>
            ) : undefined
          }
          ListEmptyComponent={
            <Text style={styles.emptyText}>
              {debouncedQuery
                ? '검색 결과가 없어요.'
                : '아직 저장된 대화가 없어요.'}
            </Text>
          }
          renderItem={({ item }) => {
            const topMeta = findLanguageInfo(item.topLang);
            const bottomMeta = findLanguageInfo(item.bottomLang);
            const preview = item.matchedMessage ?? item.lastMessage;
            const previewDir = preview
              ? languageDirection(preview.sourceLang)
              : 'ltr';

            return (
              <Pressable
                onPress={() => router.push(`/history/${item.id}`)}
                style={styles.card}
                accessibilityRole="button"
              >
                <View style={styles.cardTop}>
                  <Text style={styles.pairBadge}>
                    {item.firstSpeaker === 'top'
                      ? `${topMeta.nativeName} ↔ ${bottomMeta.nativeName}`
                      : `${bottomMeta.nativeName} ↔ ${topMeta.nativeName}`}
                  </Text>
                  <Text style={styles.dateText}>
                    {formatDate(item.updatedAt)}
                  </Text>
                </View>

                {item.title ? (
                  <Text style={styles.cardTitle} numberOfLines={1}>
                    {item.title}
                  </Text>
                ) : null}

                {preview ? (
                  <View style={styles.previewBox}>
                    <Text
                      {...cjkTextProps(preview.sourceLang)}
                      style={[
                        styles.previewOriginal,
                        {
                          writingDirection: previewDir,
                          textAlign: previewDir === 'rtl' ? 'right' : 'left',
                        },
                      ]}
                      numberOfLines={2}
                    >
                      {preview.originalText}
                    </Text>
                    <Text
                      {...cjkTextProps(preview.targetLang)}
                      style={styles.previewTranslated}
                      numberOfLines={1}
                    >
                      {preview.translatedText}
                    </Text>
                  </View>
                ) : null}

                <View style={styles.cardFooter}>
                  <Text style={styles.countText}>
                    메시지 {item.messageCount}개
                  </Text>
                  <Pressable
                    onPress={() => handleDelete(item)}
                    style={styles.deleteBtn}
                    accessibilityRole="button"
                  >
                    <Text style={styles.deleteBtnText}>삭제</Text>
                  </Pressable>
                </View>
              </Pressable>
            );
          }}
          ListFooterComponent={
            hasMore ? (
              <Pressable
                onPress={() => void handleLoadMore()}
                disabled={loadingMore}
                style={styles.loadMoreBtn}
                accessibilityRole="button"
              >
                {loadingMore ? (
                  <ActivityIndicator size="small" color="#0f172a" />
                ) : (
                  <Text style={styles.loadMoreText}>이전 대화 더 보기</Text>
                )}
              </Pressable>
            ) : undefined
          }
        />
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
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#0f172a',
  },
  backBtn: {
    minHeight: 40,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#f1f5f9',
    justifyContent: 'center',
  },
  backBtnText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#334155',
  },
  statsBar: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: '#f1f5f9',
  },
  statsText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#475569',
  },
  searchWrap: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  searchInput: {
    backgroundColor: '#f1f5f9',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: '#0f172a',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 24,
  },
  emptyContainer: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  emptyText: {
    fontSize: 15,
    color: '#64748b',
    textAlign: 'center',
  },
  retryBtn: {
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 10,
    backgroundColor: '#0f172a',
  },
  retryBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#ffffff',
  },
  listContent: {
    padding: 16,
    gap: 12,
  },
  machineTranslationNotice: {
    fontSize: 12,
    color: '#475569',
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 14,
    gap: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  pairBadge: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1d4ed8',
  },
  dateText: {
    fontSize: 12,
    color: '#64748b',
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
  },
  previewBox: {
    gap: 3,
  },
  previewOriginal: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1e293b',
  },
  previewTranslated: {
    fontSize: 13,
    color: '#64748b',
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  countText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748b',
  },
  deleteBtn: {
    minHeight: 36,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 8,
    backgroundColor: '#fee2e2',
    justifyContent: 'center',
  },
  deleteBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#b91c1c',
  },
  loadMoreBtn: {
    marginTop: 6,
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: '#e2e8f0',
  },
  loadMoreText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0f172a',
  },
});
