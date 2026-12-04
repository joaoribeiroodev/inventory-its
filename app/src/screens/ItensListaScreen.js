// Lista de itens — lê do cache local (offline-first, ver
// docs/construcao_app_mobile.md §5.1), não depende de rede pra abrir.
// Puxar pra atualizar (pull-to-refresh) dispara uma sincronização de
// verdade com o servidor.
//
// Fase 1 da reformulação do app mobile: troca "codigo"/"patrimonioDuplicado"/
// "setorAtual" (etiqueta de patrimônio, removida por completo) por
// "departamentoNome" — ver src/database/queries.js. A tela dedicada de
// busca/catálogo fotográfico completa (§4.2) é Fase 2; por ora a busca
// textual simples já cobre o essencial.
import React, { useCallback, useState } from 'react';
import { View, Text, TextInput, FlatList, StyleSheet, ActivityIndicator, RefreshControl } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { listarItensLocais, buscarItensPorTexto } from '../database/queries';
import { sincronizacaoCompleta } from '../services/syncService';
import Botao from '../components/Botao';
import Badge from '../components/Badge';
import { colors, spacing, infoSituacao } from '../theme';

export default function ItensListaScreen({ navigation }) {
    const [itens, setItens] = useState([]);
    const [busca, setBusca] = useState('');
    const [carregando, setCarregando] = useState(true);
    const [sincronizando, setSincronizando] = useState(false);

    const carregarDoCache = useCallback(async (termo) => {
        const lista = termo?.trim() ? await buscarItensPorTexto(termo) : await listarItensLocais();
        setItens(lista);
    }, []);

    useFocusEffect(
        useCallback(() => {
            let ativo = true;
            (async () => {
                setCarregando(true);
                try {
                    const lista = busca.trim() ? await buscarItensPorTexto(busca) : await listarItensLocais();
                    if (ativo) setItens(lista);
                } finally {
                    if (ativo) setCarregando(false);
                }
            })();
            return () => { ativo = false; };
            // eslint-disable-next-line react-hooks/exhaustive-deps
        }, [])
    );

    async function aoDigitarBusca(texto) {
        setBusca(texto);
        await carregarDoCache(texto);
    }

    async function aoPuxarPraAtualizar() {
        setSincronizando(true);
        try {
            await sincronizacaoCompleta();
            await carregarDoCache(busca);
        } catch {
            // Falha de sincronização não é fatal aqui — a lista
            // continua mostrando o cache local; ConnectivityContext já
            // cuida de avisar sobre o estado da conexão em outro lugar.
        } finally {
            setSincronizando(false);
        }
    }

    if (carregando) return <ActivityIndicator style={{ marginTop: 40 }} color={colors.primary} />;

    return (
        <View style={{ flex: 1, backgroundColor: colors.bg }}>
            <View style={styles.topo}>
                <TextInput
                    style={styles.busca}
                    placeholder="Buscar por descrição, categoria, local..."
                    placeholderTextColor={colors.textMuted}
                    value={busca}
                    onChangeText={aoDigitarBusca}
                />
                <Botao titulo="+ Novo item" variante="accent" onPress={() => navigation.navigate('ItemForm')} />
            </View>
            <FlatList
                data={itens}
                keyExtractor={(item) => String(item.id)}
                contentContainerStyle={{ padding: spacing.md, paddingTop: 0 }}
                refreshControl={<RefreshControl refreshing={sincronizando} onRefresh={aoPuxarPraAtualizar} />}
                ListEmptyComponent={<Text style={styles.vazio}>Nenhum item encontrado</Text>}
                renderItem={({ item }) => {
                    const situacao = infoSituacao(item.situacao_atual);
                    return (
                        <View style={styles.linha} onTouchEnd={() => navigation.navigate('ItemDetalhe', { itemId: item.id })}>
                            <Text style={styles.descricao}>{item.descricao}</Text>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 6 }}>
                                <Badge texto={situacao.rotulo} bg={situacao.bg} cor={situacao.cor} />
                                <Text style={styles.detalhe}>{item.departamento_nome ?? 'Sem departamento'}</Text>
                            </View>
                            {!!item.localizacao_fisica && <Text style={styles.detalhe}>{item.localizacao_fisica}</Text>}
                        </View>
                    );
                }}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    topo: { padding: spacing.md, gap: spacing.sm },
    busca: {
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 10,
        paddingVertical: 10,
        paddingHorizontal: spacing.md,
        backgroundColor: colors.surface,
        color: colors.text,
    },
    linha: {
        padding: spacing.md,
        backgroundColor: colors.surface,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: colors.border,
        marginBottom: spacing.sm,
    },
    descricao: { fontSize: 16, fontWeight: '700', color: colors.text },
    detalhe: { fontSize: 13, color: colors.textMuted },
    vazio: { padding: 40, textAlign: 'center', color: colors.textMuted },
});
