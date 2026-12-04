import React from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider } from './src/contexts/AuthContext';
import { ConnectivityProvider } from './src/contexts/ConnectivityContext';
import { ToastProvider } from './src/contexts/ToastContext';
import { AtualizacaoProvider, useAtualizacao } from './src/contexts/AtualizacaoContext';
import ErrorBoundary from './src/components/ErrorBoundary';
import AtualizacaoObrigatoriaScreen from './src/components/AtualizacaoObrigatoriaScreen';
import AppNavigator from './src/navigation/AppNavigator';

// Fase 3 (doc §8) — quando o servidor já rejeitou alguma chamada por
// versão mínima, substitui o app inteiro pela tela de bloqueio em vez
// de deixar a navegação normal continuar (ver AtualizacaoContext.js).
function ConteudoApp() {
    const { versaoDesatualizada, versaoMinimaApp } = useAtualizacao();

    if (versaoDesatualizada) {
        return <AtualizacaoObrigatoriaScreen versaoMinimaApp={versaoMinimaApp} />;
    }

    return (
        <ConnectivityProvider>
            <StatusBar style="light" backgroundColor="#0B3B60" />
            <AppNavigator />
        </ConnectivityProvider>
    );
}

export default function App() {
    return (
        <ErrorBoundary>
            <SafeAreaProvider>
                <ToastProvider>
                    <AuthProvider>
                        <AtualizacaoProvider>
                            <ConteudoApp />
                        </AtualizacaoProvider>
                    </AuthProvider>
                </ToastProvider>
            </SafeAreaProvider>
        </ErrorBoundary>
    );
}
