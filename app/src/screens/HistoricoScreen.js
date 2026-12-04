// Histórico completo de um item — SEMPRE buscado da API, nunca
// cacheado localmente (ver decisão de arquitetura). Só funciona
// online; a tela de detalhe já esconde o link quando offline.
//
// Fase 1 da reformulação do app mobile: "setorNovo" virou
// "departamentoNovo" (ver GET /itens/:id/eventos no backend,
// itens.controller.js#listarHistorico — devolve só {nome}, sem
// terminal). A tabela ROTULOS_TERMINAL que existia aqui antes não
// fazia mais sentido nesse evento (o terminal é um campo do item, não
// da movimentação entre departamentos) — removida.
import React, { useEffect, useState } from 'react';
import { View, Text, FlatList, StyleSheet, ActivityIndicator } from 'react-native';
import { api } from '../services/api';
import Badge from '../components/Badge';
import { colors, spacing, infoSituacao } from '../theme';

export default function HistoricoScreen({ route }) {
    const { itemId } = route.params;
    const [eventos, setEventos] = useState(null);

    useEffect(() => {
        (async () => {
            const lista = await api.buscarHistoricoItem(itemId).catch(() => []);
            setEventos(lista);
        })();
    }, [itemId]);

    if (!eventos) return <ActivityIndicator style={{ marginTop: 40 }} color={colors.primary} />;

    return (
        <FlatList
            style={{ backgroundColor: colors.bg }}
            contentContainerStyle={{ padding: spacing.md, flexGrow: 1 }}
            data={eventos}
            keyExtractor={(e) => String(e.id)}
            ListEmptyComponent={<Text style={styles.vazio}>Nenhuma movimentação registrada ainda.</Text>}
            renderItem={({ item: evento }) => {
                const situacao = evento.situacaoNova ? infoSituacao(evento.situacaoNova) : null;
                return (
                    <View style={styles.linha}>
                        <Text style={styles.data}>
                            {new Date(evento.timestampEvento).toLocaleString('pt-BR')}
                        </Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 4 }}>
                            {evento.departamentoNovo && (
                                <Text style={styles.texto}>{evento.departamentoNovo.nome}</Text>
                            )}
                            {situacao && <Badge texto={situacao.rotulo} bg={situacao.bg} cor={situacao.cor} />}
                        </View>
                        <Text style={styles.usuario}>por {evento.usuario?.nome}</Text>
                    </View>
                );
            }}
        />
    );
}

const styles = StyleSheet.create({
    linha: {
        padding: spacing.md,
        backgroundColor: colors.surface,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: colors.border,
        marginBottom: spacing.sm,
    },
    data: { fontSize: 12, color: colors.textMuted, fontWeight: '600' },
    texto: { fontSize: 15, color: colors.text },
    usuario: { fontSize: 12, color: colors.textMuted, marginTop: 6 },
    vazio: { padding: 20, textAlign: 'center', color: colors.textMuted },
});
