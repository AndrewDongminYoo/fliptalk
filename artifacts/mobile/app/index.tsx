import { useCheckTranslation } from '@workspace/api-client-react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { resolveApiBaseUrl } from '../src/lib/api';

export default function BootstrapScreen() {
  const checkTranslation = useCheckTranslation();
  const apiBaseUrl = resolveApiBaseUrl();

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.card}>
        <Text style={styles.title}>FlipTalk</Text>
        <Text style={styles.subtitle}>Phase 1 Expo bootstrap ready</Text>
        <Text style={styles.meta}>API: {apiBaseUrl}</Text>
        <Text style={styles.meta}>
          Translation client: {checkTranslation.status}
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    backgroundColor: '#ffffff',
  },
  card: {
    width: '100%',
    maxWidth: 420,
    gap: 8,
    padding: 20,
    borderRadius: 16,
    backgroundColor: '#f5f5f5',
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    color: '#111111',
  },
  subtitle: {
    fontSize: 16,
    color: '#333333',
  },
  meta: {
    fontSize: 13,
    color: '#555555',
  },
});
