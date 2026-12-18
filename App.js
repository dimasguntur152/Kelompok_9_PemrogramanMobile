import React, { useEffect } from 'react';
import { AppState } from 'react-native';
import { AppProvider } from './src/context/AppContext';
import { AppRoot } from './src/AppRoot';
import { logPerformanceSnapshot } from './src/utils/performanceMonitor';

export default function App() {
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'active') {
        console.log('Aplikasi masuk ke Foreground');
      } else if (nextAppState === 'background') {
        console.log('Aplikasi masuk ke Background');
        logPerformanceSnapshot('AppState:background');
      } else if (nextAppState === 'inactive') {
        console.log('Aplikasi masuk ke status Inactive');
      }
    });

    return () => subscription.remove();
  }, []);

  return (
    <AppProvider>
      <AppRoot />
    </AppProvider>
  );
}
