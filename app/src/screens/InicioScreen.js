// Tela inicial — Fase 2 (ver docs/construcao_app_mobile.md §4.1):
// primeira coisa que o operador vê ao abrir o app. Mostra o essencial
// pra decidir o que fazer antes de qualquer outra coisa: tem rede
// agora? Quando sincronizou pela última vez? Tem algo pendente ou em
// conflito esperando atenção?
import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { contarOperacoesPendentes, getUltimaSincronizacaoEm } from '../database/queries';
import { useAuth } from '../contexts/AuthContext';
import { useConnectivity } from '../contexts/ConnectivityContext';
import Botao from '../components/Botao';
import Cartao from '../components/Cartao';
import Badge from '../components/Badge';
import { colors, spacing, typography } from '../theme';

function formatarUltimaSincronizacao(valor) {
    if (!valor) return 'Nunca sincronizado';
    const data = new Date(valor.endsWith('Z') ? valor : `${valor}Z`);
    return `Última sincronização: ${data.toLocaleString('pt-BR')}`;
}

export default function InicioScreen({ navigation }) {
    const { usuario } = useAuth();
    const { isOnline, sincronizando } = useConnectivity();
    const [pendentes, setPendentes] = useState(0);
    const [ultimaSync, setUltimaSync] = useState(null);

    useFocusEffect(
        useCallback(() => {
            let ativo = true;
            (async () => {
                const total = await contarOperacoesPendentes();
                const ultima = await getUltimaSincronizacaoEm();
                if (ativo) {
                    setPendentes(total);
                    setUltimaSync(ultima);
                }
            })();
            return () => { ativo = false; };
        }, [])
    );

    return (
        <ScrollView style={{ backgroundColor: colors.bg }} contentContainerStyle={styles.container}>
            <Text style={typography.title}>Olá, {usuario?.nome?.split(' ')[0]}</Text>

            <Cartao style={{ marginTop: spacing.md }}>
                <View style={styles.linhaStatus}>
                    <Badge
                        texto={sincronizando ? 'Sincronizando...' : isOnline ? 'Online' : 'Offline'}
                        bg={isOnline ? colors.accentLight : colors.dangerBg}
                        cor={isOnline ? colors.accentDark : colors.danger}
                    />
                </View>
                <Text style={styles.ultimaSync}>{formatarUltimaSincronizacao(ultimaSync)}</Text>

                {pendentes > 0 && (
                    <Text style={styles.linkFila} onPress={() => navigation.navigate('Fila')}>
                        {pendentes} operação(ões) aguardando sincronização — ver fila
                    </Text>
                )}
            </Cartao>

            <Botao
                titulo="Minha campanha de inventário"
                variante="accent"
                onPress={() => navigation.navigate('Campanha')}
                style={{ marginTop: spacing.lg }}
            />
            <Botao
                titulo="Conferir item"
                variante="secondary"
                onPress={() => navigation.navigate('Itens')}
                style={{ marginTop: spacing.sm }}
            />
            <Botao
                titulo="+ Novo item"
                variante="secondary"
                onPress={() => navigation.navigate('ItemForm')}
                style={{ marginTop: spacing.sm }}
            />
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    container: { padding: spacing.lg, paddingBottom: spacing.xl },
    linhaStatus: { flexDirection: 'row', marginBottom: spacing.xs },
    ultimaSync: { fontSize: 13, color: colors.textMuted },
    linkFila: { marginTop: spacing.sm, color: colors.primary, fontWeight: '600' },
});
