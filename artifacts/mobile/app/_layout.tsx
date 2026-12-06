import { QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { configureApiClient, createMobileQueryClient } from '../src/lib/api';
import { AuthProvider, useAuth } from '../src/lib/auth';

configureApiClient();

function RootStack() {
  const { identityVersion } = useAuth();
  return <Stack key={identityVersion} screenOptions={{ headerShown: false }} />;
}

export default function RootLayout() {
  const [queryClient] = useState(createMobileQueryClient);

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <RootStack />
          <StatusBar style="auto" />
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
