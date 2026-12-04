// Tela de Configurações — endereço do servidor (editável) e botão
// de reconexão limpa (ver decisão de arquitetura: testa antes de
// aplicar, limpa cache de referência, NUNCA apaga fila pendente sem
// avisar).
//
// Fase 2 (ver docs/construcao_app_mobile.md §8): "Sair" agora avisa o
// operador quando há operações não sincronizadas — fazer logout
// descarta a fila local (ver queries.js#limparSessao), porque não dá
// pra deixar a fila de quem está saindo ser enviada em nome de quem
// loga a seguir no mesmo aparelho.
import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { getServerUrl, contarOperacoesPendentes } from '../database/queries';
import { testarEReconectar } from '../services/syncService';
import { useAuth } from '../contexts/AuthContext';
import { useConnectivity } from '../contexts/ConnectivityContext';
import { useToast } from '../contexts/ToastContext';
import Campo from '../components/Campo';
import Botao from '../components/Botao';
import Cartao from '../components/Cartao';
import Badge from '../components/Badge';
import { colors, spacing, typography } from '../theme';

export default function ConfiguracoesScreen({ navigation }) {
    const { usuario, logout } = useAuth();
    const { isOnline } = useConnectivity();
    const toast = useToast();

    const [endereco, setEndereco] = useState('');
    const [pendentes, setPendentes] = useState(0);
    const [processando, setProcessando] = useState(false);

    async function carregar() {
        setEndereco(await getServerUrl());
        setPendentes(await contarOperacoesPendentes());
    }

    useFocusEffect(
        useCallback(() => {
            carregar();
        }, [])
    );

    async function handleReconectar() {
        setProcessando(true);
        try {
            const resultado = await testarEReconectar(endereco.trim());
            toast.sucesso(
                `Reconectado! ${resultado.totalItens ?? 0} item(ns) sincronizado(s), ${resultado.aplicadas ?? 0} operação(ões) enviada(s).`
            );
            await carregar();
        } catch (err) {
            toast.erro('Não foi possível conectar nesse endereço. Nada foi alterado.');
        } finally {
            setProcessando(false);
        }
    }

    function handleSair() {
        if (pendentes === 0) {
            logout();
            return;
        }

        Alert.alert(
            'Sair com operações pendentes?',
            `Você tem ${pendentes} operação(ões) ainda não sincronizada(s) com o servidor (veja a Fila de Sincronização). ` +
                'Sair agora DESCARTA essa fila — ela não pode ser enviada depois de outra pessoa logar neste aparelho. ' +
                'Se puder, sincronize antes de sair.',
            [
                { text: 'Cancelar', style: 'cancel' },
                { text: 'Sair e descartar a fila', style: 'destructive', onPress: () => logout() },
            ]
        );
    }

    return (
        <ScrollView style={{ backgroundColor: colors.bg }} contentContainerStyle={styles.container}>
            <Cartao style={{ marginBottom: spacing.md }}>
                <Text style={styles.label}>Usuário logado</Text>
                <Text style={styles.valor}>{usuario?.nome} ({usuario?.papel})</Text>

                <Text style={styles.label}>Status da conexão</Text>
                <Badge
                    texto={isOnline ? 'Online' : 'Offline'}
                    bg={isOnline ? '#E8F5DB' : '#FDECEC'}
                    cor={isOnline ? colors.accentDark : colors.danger}
                />

                <Text style={[styles.label, { marginTop: spacing.md }]}>Operações pendentes de sincronização</Text>
                <Text style={styles.valor} onPress={() => navigation.navigate('Fila')}>
                    {pendentes} {pendentes > 0 ? '— ver fila' : ''}
                </Text>
            </Cartao>

            <Cartao>
                <Campo
                    label="Endereço do servidor"
                    value={endereco}
                    onChangeText={setEndereco}
                    placeholder="http://192.168.0.10:3001"
                    autoCapitalize="none"
                />
                <Botao titulo="Testar e reconectar" variante="accent" onPress={handleReconectar} carregando={processando} />
            </Cartao>

            <Botao titulo="Sair" variante="danger" onPress={handleSair} style={{ marginTop: spacing.xl }} />
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    container: { padding: spacing.lg, paddingBottom: spacing.xl },
    label: { ...typography.label, marginTop: spacing.sm, marginBottom: 4 },
    valor: { fontSize: 16, color: colors.text, fontWeight: '600' },
});
