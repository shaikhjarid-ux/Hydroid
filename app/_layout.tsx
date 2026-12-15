import 'react-native-reanimated';
import '../global.css';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import * as SystemUI from 'expo-system-ui';
import { colorScheme } from 'nativewind';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';

import { ThemeProvider as UIThemeProvider } from '@/components/ui/theme';
import { ErrorBoundary } from '@/components/error-boundary';
import { scheduleUpdateChecks } from '@/services/background';
import { syncRepos } from '@/services/repoService';

// Permanently dark, whatever the device setting is.
colorScheme.set('dark');
SystemUI.setBackgroundColorAsync('#000000');
SplashScreen.preventAutoHideAsync();

const theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: '#FFFFFF',
    background: '#000000',
    card: '#000000',
    text: '#FFFFFF',
    border: '#27272A',
    notification: '#FFFFFF',
  },
};

export default function RootLayout() {
  useEffect(() => {
    SplashScreen.hideAsync();
    syncRepos();
    scheduleUpdateChecks();
  }, []);

  return (
    <ErrorBoundary>
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: '#000000' }}>
        <BottomSheetModalProvider>
          <UIThemeProvider theme="dark">
            <ThemeProvider value={theme}>
              <Stack screenOptions={{ headerShown: false }}>
                <Stack.Screen name="(tabs)" />
                <Stack.Screen name="app/[id]" />
                <Stack.Screen name="favourites" />
                <Stack.Screen name="settings" />
                <Stack.Screen name="+not-found" />
              </Stack>
              <StatusBar style="light" />
            </ThemeProvider>
          </UIThemeProvider>
        </BottomSheetModalProvider>
      </GestureHandlerRootView>
    </ErrorBoundary>
  );
}
