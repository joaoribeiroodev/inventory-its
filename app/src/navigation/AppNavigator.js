import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';

import { useAuth } from '../contexts/AuthContext';
import LoginScreen from '../screens/LoginScreen';
import InicioScreen from '../screens/InicioScreen';
import ItemDetalheScreen from '../screens/ItemDetalheScreen';
import HistoricoScreen from '../screens/HistoricoScreen';
import ItensListaScreen from '../screens/ItensListaScreen';
import ItemFormScreen from '../screens/ItemFormScreen';
import ConferenciaScreen from '../screens/ConferenciaScreen';
import CampanhaScreen from '../screens/CampanhaScreen';
import FilaScreen from '../screens/FilaScreen';
import ConfiguracoesScreen from '../screens/ConfiguracoesScreen';
import { colors } from '../theme';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

// Fase 1 da reformulação do app mobile (ver
// docs/construcao_app_mobile.md §2): a aba "Bipar" (ScannerScreen,
// QR/código de barras) saiu — etiqueta de patrimônio não existe mais
// como mecanismo de identificação, a confirmação agora é por foto.
// Fase 2 (§4.1): "Início" vira a primeira aba, com status de rede/fila
// e atalhos — ver InicioScreen.js.
const ICONES_ABAS = {
    Início: 'home',
    Itens: 'cube',
    Configurações: 'settings-sharp',
};

const headerScreenOptions = {
    headerStyle: { backgroundColor: colors.primary },
    headerTintColor: '#fff',
    headerTitleStyle: { fontWeight: '700' },
};

const navigationTheme = {
    ...DefaultTheme,
    colors: {
        ...DefaultTheme.colors,
        primary: colors.primary,
        background: colors.bg,
        card: colors.surface,
        border: colors.border,
    },
};

function AbasPrincipais() {
    return (
        <Tab.Navigator
            screenOptions={({ route }) => ({
                ...headerScreenOptions,
                tabBarActiveTintColor: colors.accentDark,
                tabBarInactiveTintColor: colors.textMuted,
                tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
                tabBarIcon: ({ color, size, focused }) => (
                    <Ionicons
                        name={focused ? ICONES_ABAS[route.name] : `${ICONES_ABAS[route.name]}-outline`}
                        size={size}
                        color={color}
                    />
                ),
            })}
        >
            <Tab.Screen name="Início" component={InicioScreen} />
            <Tab.Screen name="Itens" component={ItensListaScreen} />
            <Tab.Screen name="Configurações" component={ConfiguracoesScreen} />
        </Tab.Navigator>
    );
}

export default function AppNavigator() {
    const { usuario, carregando } = useAuth();

    if (carregando) {
        return (
            <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.bg }}>
                <ActivityIndicator color={colors.primary} />
            </View>
        );
    }

    return (
        <NavigationContainer theme={navigationTheme}>
            <Stack.Navigator screenOptions={headerScreenOptions}>
                {!usuario ? (
                    <Stack.Screen name="Login" component={LoginScreen} options={{ headerShown: false }} />
                ) : (
                    <>
                        <Stack.Screen name="Principal" component={AbasPrincipais} options={{ headerShown: false }} />
                        <Stack.Screen name="ItemDetalhe" component={ItemDetalheScreen} options={{ title: 'Item' }} />
                        <Stack.Screen name="Historico" component={HistoricoScreen} options={{ title: 'Histórico' }} />
                        <Stack.Screen name="ItemForm" component={ItemFormScreen} options={{ title: 'Novo item' }} />
                        <Stack.Screen name="Conferencia" component={ConferenciaScreen} options={{ title: 'Conferência' }} />
                        <Stack.Screen name="Campanha" component={CampanhaScreen} options={{ title: 'Campanha de inventário' }} />
                        <Stack.Screen name="Fila" component={FilaScreen} options={{ title: 'Fila de sincronização' }} />
                    </>
                )}
            </Stack.Navigator>
        </NavigationContainer>
    );
}
