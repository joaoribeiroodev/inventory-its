// Fila de Sincronização — Fase 2 (ver docs/construcao_app_mobile.md
// §4.5): "cada linha mostra a operação, item, horário e estado. Para
// erro permanente, o usuário pode tentar novamente, editar os dados
// ou descartar apenas a operação rejeitada; nunca apagar a fila
// inteira silenciosamente."
//
// Resolução de conflito (§6.4): "manter o servidor" descarta a
// operação local (o cache já foi atualizado com o valor do servidor
// no momento em que o conflito chegou — ver syncService.js); "reenviar
// com valor atual" reaplica a MESMA mudança desejada, mas com o
// baseVersion atual do servidor.
import React, { useCallback, useState } from 'react';
import { View, Text, FlatList, StyleSheet, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import {
    listarFilaCompleta,
    buscarItemPorId,
    reenviarOperacao,
    removerOperacao,
    removerFotosPendentesDaOperacao,
    atualizarBaseVersionOperacao,
} from '../database/queries';
import { enviarOperacoesPendentes } from '../services/syncService';
import { useConnectivity } from '../contexts/ConnectivityContext';
import { useToast } from '../contexts/ToastContext';
import Badge from '../components/Badge';
import Botao from '../components/Botao';
import Cartao from '../components/Cartao';
import { colors, spacing } from '../theme';

const ROTULOS_TIPO = {
    MOVIMENTACAO: 'Movimentação',
    CONFERENCIA: 'Conferência',
};

const SELO_ESTADO = {
    PENDENTE: { texto: 'Pendente', bg: '#EEF0F2', cor: colors.textMuted },
    ENVIANDO: { texto: 'Enviando...', bg: colors.accentLight, cor: colors.accentDark },
    SINCRONIZADO: { texto: 'Sincronizado', bg: colors.accentLight, cor: colors.accentDark },
    CONFLITO: { texto: 'Conflito', bg: colors.dangerBg, cor: colors.danger },
    REJEITADO: { texto: 'Erro', bg: colors.dangerBg, cor: colors.danger },
};

export default function FilaScreen() {
    const { isOnline } = useConnectivity();
    const toast = useToast();
    const [fila, setFila] = useState([]);
    const [processando, setProcessando] = useState(null); // operation_id em ação

    const carregar = useCallback(async () => {
        const operacoes = await listarFilaCompleta();
        const comItem = await Promise.all(
            operacoes.map(async (op) => ({ ...op, item: op.item_id ? await buscarItemPorId(op.item_id) : null }))
        );
        setFila(comItem);
    }, []);

    useFocusEffect(
        useCallback(() => {
            carregar();
        }, [carregar])
    );

    async function tentarNovamente(operationId) {
        setProcessando(operationId);
        try {
            await reenviarOperacao(operationId);
            if (isOnline) await enviarOperacoesPendentes();
            await carregar();
        } catch (err) {
            toast.erro(`Não foi possível reenviar: ${err.message}`);
        } finally {
            setProcessando(null);
        }
    }

    function descartar(op) {
        Alert.alert('Descartar operação?', 'Essa operação específica será removida da fila e não será enviada ao servidor.', [
            { text: 'Cancelar', style: 'cancel' },
            {
                text: 'Descartar',
                style: 'destructive',
                onPress: async () => {
                    await removerFotosPendentesDaOperacao(op.operation_id);
                    await removerOperacao(op.operation_id);
                    await carregar();
                },
            },
        ]);
    }

    function resolverConflitoManterServidor(op) {
        Alert.alert('Manter valor do servidor?', 'Sua alteração local será descartada — o item fica como está no servidor.', [
            { text: 'Cancelar', style: 'cancel' },
            {
                text: 'Manter servidor',
                style: 'destructive',
                onPress: async () => {
                    await removerOperacao(op.operation_id);
                    await carregar();
                },
            },
        ]);
    }

    async function resolverConflitoReenviar(op) {
        if (!op.item) {
            toast.erro('Item não encontrado no cache local — sincronize antes de tentar de novo.');
            return;
        }
        setProcessando(op.operation_id);
        try {
            // O item em cache já foi atualizado com a versão do servidor
            // quando o conflito chegou (ver syncService.js) — reenviamos a
            // MESMA decisão do operador, mas com esse baseVersion novo.
            await atualizarBaseVersionOperacao(op.operation_id, op.item.versao);
            if (isOnline) await enviarOperacoesPendentes();
            await carregar();
        } catch (err) {
            toast.erro(`Não foi possível reenviar: ${err.message}`);
        } finally {
            setProcessando(null);
        }
    }

    return (
        <FlatList
            style={{ backgroundColor: colors.bg }}
            contentContainerStyle={{ padding: spacing.md, flexGrow: 1 }}
            data={fila}
            keyExtractor={(op) => op.operation_id}
            ListEmptyComponent={<Text style={styles.vazio}>Nenhuma operação na fila.</Text>}
            renderItem={({ item: op }) => {
                const selo = SELO_ESTADO[op.estado] ?? SELO_ESTADO.PENDENTE;
                const emProcesso = processando === op.operation_id;
                return (
                    <Cartao style={{ marginBottom: spacing.sm }}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                            <Text style={styles.tipo}>{ROTULOS_TIPO[op.tipo] ?? op.tipo}</Text>
                            <Badge texto={selo.texto} bg={selo.bg} cor={selo.cor} />
                        </View>
                        <Text style={styles.item}>{op.item?.descricao ?? `Item #${op.item_id}`}</Text>
                        <Text style={styles.horario}>{new Date(op.criado_em.endsWith('Z') ? op.criado_em : `${op.criado_em}Z`).toLocaleString('pt-BR')}</Text>
                        {op.ultimo_erro && <Text style={styles.erro}>{op.ultimo_erro}</Text>}

                        {op.estado === 'CONFLITO' ? (
                            <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm }}>
                                <Botao titulo="Manter servidor" variante="secondary" onPress={() => resolverConflitoManterServidor(op)} style={{ flex: 1 }} />
                                <Botao titulo="Reenviar" variante="accent" carregando={emProcesso} onPress={() => resolverConflitoReenviar(op)} style={{ flex: 1 }} />
                            </View>
                        ) : op.estado === 'REJEITADO' ? (
                            <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm }}>
                                <Botao titulo="Descartar" variante="secondary" onPress={() => descartar(op)} style={{ flex: 1 }} />
                                <Botao titulo="Tentar de novo" variante="accent" carregando={emProcesso} onPress={() => tentarNovamente(op.operation_id)} style={{ flex: 1 }} />
                            </View>
                        ) : null}
                    </Cartao>
                );
            }}
        />
    );
}

const styles = StyleSheet.create({
    tipo: { fontSize: 13, fontWeight: '700', color: colors.primary },
    item: { fontSize: 15, color: colors.text, marginTop: 4 },
    horario: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
    erro: { fontSize: 12, color: colors.danger, marginTop: spacing.xs },
    vazio: { padding: 40, textAlign: 'center', color: colors.textMuted },
});
