// Fase 3 do app mobile (ver docs/construcao_app_mobile.md §4.1/§10):
// o mobile só enxerga a(s) campanha(s) em que o usuário logado está
// na equipe — nunca a lista completa de campanhas (isso é tela de
// gestão, exclusiva do painel web). Mostra o progresso nos mesmos 4
// baldes do doc e a fila de itens pendentes dessa campanha pra
// conferir, cada um abrindo direto a tela de Conferência já vinculada
// a ela (ver ConferenciaScreen.js#campanhaId).
import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, FlatList, RefreshControl, Pressable } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../services/api';
import { useConnectivity } from '../contexts/ConnectivityContext';
import { useToast } from '../contexts/ToastContext';
import Cartao from '../components/Cartao';
import Badge from '../components/Badge';
import { colors, spacing, typography } from '../theme';

function CardProgresso({ campanha }) {
    const { progresso, totalItens } = campanha;
    return (
        <Cartao style={{ marginBottom: spacing.md }}>
            <Text style={typography.subtitle}>{campanha.titulo}</Text>
            <Text style={styles.departamento}>{campanha.departamento.nome}</Text>

            <View style={styles.linhaNumeros}>
                <Text style={styles.numeroGrande}>{totalItens}</Text>
                <Text style={styles.rotuloNumero}>itens atribuídos</Text>
            </View>
            <View style={styles.gradeBadges}>
                <Badge texto={`${progresso.conferido} conferidos`} bg={colors.accentLight} cor={colors.accentDark} />
                <Badge texto={`${progresso.divergente} divergentes`} bg={colors.warningBg ?? '#FFF4CC'} cor={colors.warning ?? '#8A6D00'} />
                <Badge texto={`${progresso.ausente} ausentes`} bg={colors.dangerBg} cor={colors.danger} />
                <Badge texto={`${progresso.pendente} pendentes`} bg={colors.border} cor={colors.textMuted} />
            </View>
        </Cartao>
    );
}

export default function CampanhaScreen({ navigation }) {
    const { isOnline } = useConnectivity();
    const toast = useToast();
    const [campanhas, setCampanhas] = useState([]);
    const [carregando, setCarregando] = useState(true);

    const carregar = useCallback(async () => {
        if (!isOnline) {
            setCarregando(false);
            return;
        }
        try {
            const resposta = await api.minhaCampanhaAtual();
            setCampanhas(resposta.campanhas ?? []);
        } catch (err) {
            toast.erro(`Não foi possível carregar a campanha: ${err.message}`);
        } finally {
            setCarregando(false);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOnline]);

    useFocusEffect(
        useCallback(() => {
            carregar();
        }, [carregar])
    );

    if (!isOnline) {
        return (
            <View style={styles.vazio}>
                <Text style={typography.body}>Sem conexão — a campanha só é visível online.</Text>
            </View>
        );
    }

    if (!carregando && campanhas.length === 0) {
        return (
            <View style={styles.vazio}>
                <Text style={typography.body}>Você não está em nenhuma campanha de inventário aberta no momento.</Text>
            </View>
        );
    }

    // Fila de itens pendentes de todas as campanhas do usuário —
    // normalmente é uma só, mas o backend já devolve uma lista pra
    // cobrir o caso de mais de uma campanha aberta ao mesmo tempo.
    const itensPendentes = campanhas.flatMap((c) =>
        c.itensPendentes.map((item) => ({ ...item, campanhaId: c.id, campanhaTitulo: c.titulo }))
    );

    return (
        <FlatList
            style={{ backgroundColor: colors.bg }}
            contentContainerStyle={styles.container}
            refreshControl={<RefreshControl refreshing={carregando} onRefresh={carregar} />}
            data={itensPendentes}
            keyExtractor={(item) => `${item.campanhaId}-${item.itemId}`}
            ListHeaderComponent={
                <>
                    {campanhas.map((c) => (
                        <CardProgresso key={c.id} campanha={c} />
                    ))}
                    {itensPendentes.length > 0 && <Text style={styles.secao}>Itens pendentes</Text>}
                </>
            }
            renderItem={({ item }) => (
                <Pressable
                    onPress={() =>
                        navigation.navigate('Conferencia', {
                            itemId: item.itemId,
                            descricaoItem: item.descricao,
                            campanhaId: item.campanhaId,
                            quantidadeItem: item.quantidade,
                        })
                    }
                >
                    <Cartao style={{ marginBottom: spacing.sm }}>
                        <Text style={typography.body}>{item.descricao}</Text>
                        {item.localizacaoFisica && <Text style={styles.localizacao}>{item.localizacaoFisica}</Text>}
                    </Cartao>
                </Pressable>
            )}
        />
    );
}

const styles = StyleSheet.create({
    container: { padding: spacing.lg, paddingBottom: spacing.xl },
    vazio: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
    departamento: { color: colors.textMuted, marginBottom: spacing.sm },
    linhaNumeros: { flexDirection: 'row', alignItems: 'baseline', marginBottom: spacing.sm },
    numeroGrande: { fontSize: 28, fontWeight: '700', color: colors.text, marginRight: spacing.xs },
    rotuloNumero: { color: colors.textMuted },
    gradeBadges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
    secao: { ...typography.subtitle, marginTop: spacing.sm, marginBottom: spacing.sm },
    localizacao: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
});
