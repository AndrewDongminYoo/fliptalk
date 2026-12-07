import { useQueryClient } from '@tanstack/react-query';
import {
  getListAuthSessionsQueryKey,
  useListAuthSessions,
  useRevokeAuthSession,
} from '@workspace/api-client-react';
import * as AppleAuthentication from 'expo-apple-authentication';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../src/lib/auth';
import { cjkTextProps } from '../src/lib/text-wrap';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const googleGLogo = require('../assets/google-g.png');

function formatSessionDate(iso: string | null): string {
  if (!iso) return '기록 없음';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('ko-KR', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function AccountScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const auth = useAuth();
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const sessionsQuery = useListAuthSessions({
    query: { enabled: auth.sessionReady && Boolean(auth.user) },
  });
  const revokeMutation = useRevokeAuthSession();

  const handleImportGuest = async () => {
    setStatusMessage(null);
    try {
      const count = await auth.importGuestConversations();
      setStatusMessage(
        count > 0
          ? `게스트 대화 ${count}개를 계정으로 가져왔어요.`
          : '가져올 게스트 대화가 없어요.',
      );
    } catch {
      Alert.alert(
        '가져오지 못했어요',
        '게스트 대화를 옮기는 중 문제가 생겼어요. 다시 시도해 주세요.',
      );
    }
  };

  const handleRevokeSession = (sessionId: number) => {
    void revokeMutation
      .mutateAsync({ sessionId, data: {} })
      .then(() =>
        queryClient.invalidateQueries({
          queryKey: getListAuthSessionsQueryKey(),
        }),
      )
      .catch(() => {
        Alert.alert(
          '기기를 로그아웃하지 못했어요',
          '잠시 뒤 다시 시도해 주세요.',
        );
      });
  };

  const handleLogoutAll = () => {
    Alert.alert(
      '모든 기기에서 로그아웃할까요?',
      '현재 기기를 포함해 로그인된 모든 세션이 종료됩니다. 대화 기록은 유지돼요.',
      [
        { text: '취소', style: 'cancel' },
        {
          text: '모두 로그아웃',
          style: 'destructive',
          onPress: () => {
            void auth
              .signOutAllDevices()
              .then((revoked) => {
                setStatusMessage(`기기 ${revoked}곳에서 로그아웃했어요.`);
              })
              .catch(() => {
                Alert.alert(
                  '로그아웃하지 못했어요',
                  '잠시 뒤 다시 시도해 주세요.',
                );
              });
          },
        },
      ],
    );
  };

  const handleDeleteAccount = () => {
    Alert.alert(
      '계정을 영구적으로 삭제할까요?',
      '계정 정보, 모든 로그인 세션, 저장된 대화가 즉시 삭제되며 복구할 수 없어요.',
      [
        { text: '취소', style: 'cancel' },
        {
          text: '영구 삭제',
          style: 'destructive',
          onPress: () => {
            void auth
              .deleteMyAccount()
              .then(() => {
                setStatusMessage('계정과 대화 기록을 모두 삭제했어요.');
              })
              .catch(() => {
                Alert.alert(
                  '계정을 삭제하지 못했어요',
                  '잠시 뒤 다시 시도해 주세요.',
                );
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
          <Text style={styles.backBtnText}>← 뒤로</Text>
        </Pressable>
        <Text style={styles.headerTitle}>계정</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {auth.authError && (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{auth.authError}</Text>
            <Pressable onPress={auth.clearAuthError}>
              <Text style={styles.dismissText}>닫기</Text>
            </Pressable>
          </View>
        )}

        {statusMessage && (
          <View style={styles.infoBox}>
            <Text style={styles.infoText}>{statusMessage}</Text>
          </View>
        )}

        {auth.loading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color="#0f172a" />
          </View>
        ) : auth.sessionFailed ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>계정 상태를 확인하지 못했어요</Text>
            <Text style={styles.cardDesc}>
              네트워크 연결을 확인한 뒤 다시 시도해 주세요.
            </Text>
            <Pressable
              onPress={() => void auth.refreshSession()}
              style={styles.primaryBtn}
              accessibilityRole="button"
            >
              <Text style={styles.primaryBtnText}>다시 시도</Text>
            </Pressable>
          </View>
        ) : !auth.user ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>로그인하고 대화 기록 동기화</Text>
            <Text {...cjkTextProps('KO')} style={styles.cardDesc}>
              로그인 없이도 번역할 수 있어요. 로그인하면 여러 기기에서 대화
              기록을 이어서 볼 수 있습니다.
            </Text>

            {auth.googleConfigured && (
              <Pressable
                onPress={() => void auth.signInWithGoogle()}
                disabled={auth.busy}
                style={({ pressed }) => [
                  styles.googleBtn,
                  pressed && styles.googleBtnPressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Google로 계속하기"
              >
                {auth.busy ? (
                  <ActivityIndicator size="small" color="#1f1f1f" />
                ) : (
                  <View style={styles.googleBtnContent}>
                    <Image
                      source={googleGLogo}
                      style={styles.googleLogo}
                      resizeMode="contain"
                    />
                    <Text style={styles.googleBtnText}>Google로 계속하기</Text>
                  </View>
                )}
              </Pressable>
            )}

            {Platform.OS === 'ios' && auth.appleAvailable && (
              <AppleAuthentication.AppleAuthenticationButton
                buttonType={
                  AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN
                }
                buttonStyle={
                  AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
                }
                cornerRadius={12}
                style={styles.appleBtn}
                onPress={() => {
                  if (!auth.busy) void auth.signInWithApple();
                }}
              />
            )}

            {!auth.googleConfigured &&
              !(Platform.OS === 'ios' && auth.appleAvailable) && (
                <Text style={styles.mutedText}>
                  현재 서버에 로그인 공급자가 설정되어 있지 않아요. 게스트
                  모드로 계속 사용할 수 있습니다.
                </Text>
              )}
          </View>
        ) : (
          <>
            <View style={styles.card}>
              <View style={styles.profileRow}>
                {auth.user.picture ? (
                  <Image
                    source={{ uri: auth.user.picture }}
                    style={styles.profileAvatar}
                  />
                ) : null}
                <View style={styles.profileInfo}>
                  <Text style={styles.cardTitle}>
                    {auth.user.name || '로그인된 계정'}
                  </Text>
                  {auth.user.email ? (
                    <Text style={styles.cardDesc}>{auth.user.email}</Text>
                  ) : null}
                </View>
              </View>

              <Pressable
                onPress={() => void auth.signOut()}
                disabled={auth.busy}
                style={styles.secondaryBtn}
                accessibilityRole="button"
              >
                <Text style={styles.secondaryBtnText}>로그아웃</Text>
              </Pressable>
            </View>

            {auth.hasGuestHistoryToImport && (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>게스트 대화 가져오기</Text>
                <Text {...cjkTextProps('KO')} style={styles.cardDesc}>
                  이 기기에서 로그인 전에 저장한 게스트 대화가 있어요. 이 계정에
                  합칠까요?
                </Text>
                <Pressable
                  onPress={() => void handleImportGuest()}
                  disabled={auth.busy}
                  style={styles.primaryBtn}
                  accessibilityRole="button"
                >
                  <Text style={styles.primaryBtnText}>
                    이 계정으로 가져오기
                  </Text>
                </Pressable>
              </View>
            )}

            <View style={styles.card}>
              <View style={styles.sessionsHeader}>
                <Text style={styles.cardTitle}>로그인된 기기</Text>
                <Pressable
                  onPress={handleLogoutAll}
                  disabled={auth.busy}
                  style={styles.logoutAllBtn}
                  accessibilityRole="button"
                >
                  <Text style={styles.logoutAllBtnText}>
                    모든 기기 로그아웃
                  </Text>
                </Pressable>
              </View>
              <Text {...cjkTextProps('KO')} style={styles.sessionsHelper}>
                모든 기기 로그아웃을 누르면 현재 기기를 포함한 모든 세션이
                종료됩니다.
              </Text>
              {sessionsQuery.isLoading ? (
                <ActivityIndicator size="small" color="#0f172a" />
              ) : (sessionsQuery.data?.sessions ?? []).length === 0 ? (
                <Text style={styles.mutedText}>활성 세션이 없어요.</Text>
              ) : (
                (sessionsQuery.data?.sessions ?? []).map((session) => (
                  <View key={session.id} style={styles.sessionRow}>
                    <View style={styles.sessionInfo}>
                      <Text style={styles.sessionLabel}>
                        {session.browser} · {session.os}
                        {session.current ? ' (현재 기기)' : ''}
                      </Text>
                      <Text style={styles.sessionDate}>
                        최근 활동: {formatSessionDate(session.lastSeenAt)}
                      </Text>
                    </View>
                    {!session.current && (
                      <Pressable
                        onPress={() => handleRevokeSession(session.id)}
                        disabled={revokeMutation.isPending}
                        style={styles.revokeBtn}
                        accessibilityRole="button"
                      >
                        <Text style={styles.revokeBtnText}>해제</Text>
                      </Pressable>
                    )}
                  </View>
                ))
              )}
            </View>

            <View style={styles.dangerCard}>
              <Text style={styles.dangerTitle}>계정 삭제</Text>
              <Text {...cjkTextProps('KO')} style={styles.cardDesc}>
                계정과 모든 대화 기록, 로그인 세션을 영구적으로 삭제합니다.
              </Text>
              <Pressable
                onPress={handleDeleteAccount}
                disabled={auth.busy}
                style={styles.dangerBtn}
                accessibilityRole="button"
              >
                <Text style={styles.dangerBtnText}>계정 영구 삭제</Text>
              </Pressable>
            </View>
          </>
        )}
      </ScrollView>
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
  headerSpacer: {
    width: 64,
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
  content: {
    padding: 16,
    gap: 14,
  },
  center: {
    paddingVertical: 40,
    alignItems: 'center',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 10,
    backgroundColor: '#fee2e2',
    gap: 10,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: '#991b1b',
  },
  dismissText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#991b1b',
  },
  infoBox: {
    padding: 12,
    borderRadius: 10,
    backgroundColor: '#dcfce7',
  },
  infoText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#166534',
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 16,
    gap: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  dangerCard: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 16,
    gap: 10,
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#0f172a',
  },
  dangerTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#b91c1c',
  },
  cardDesc: {
    fontSize: 14,
    color: '#475569',
    lineHeight: 20,
  },
  mutedText: {
    fontSize: 13,
    color: '#64748b',
  },
  googleBtn: {
    minHeight: 52,
    borderRadius: 12,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#747775',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  googleBtnPressed: {
    backgroundColor: '#f8fafc',
  },
  googleBtnContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  googleLogo: {
    width: 20,
    height: 20,
  },
  googleBtnText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1f1f1f',
  },
  appleBtn: {
    width: '100%',
    height: 52,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  profileAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#e2e8f0',
  },
  profileInfo: {
    flex: 1,
    gap: 2,
  },
  sessionsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  logoutAllBtn: {
    minHeight: 38,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
    justifyContent: 'center',
  },
  logoutAllBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
  },
  sessionsHelper: {
    fontSize: 12,
    color: '#64748b',
    lineHeight: 17,
    marginTop: -4,
  },
  primaryBtn: {
    minHeight: 48,
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: '#0f172a',
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#ffffff',
  },
  secondaryBtn: {
    minHeight: 46,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#334155',
  },
  sessionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    gap: 10,
  },
  sessionInfo: {
    flex: 1,
    gap: 2,
  },
  sessionLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#0f172a',
  },
  sessionDate: {
    fontSize: 12,
    color: '#64748b',
  },
  revokeBtn: {
    minHeight: 38,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 8,
    backgroundColor: '#fee2e2',
    justifyContent: 'center',
  },
  revokeBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#b91c1c',
  },
  dangerBtn: {
    minHeight: 48,
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: '#dc2626',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#ffffff',
  },
});
