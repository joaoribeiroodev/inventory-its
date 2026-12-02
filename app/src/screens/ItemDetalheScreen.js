// Tela de detalhe do item — funciona 100% offline para consulta
// e registro de movimentação. O botão de histórico completo só
// aparece quando o app está online (buscado sob demanda, nunca
// cacheado — ver decisão de arquitetura).

import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, ScrollView } from 'react-native';
import { Picker } from '@react-native-picker/picker';
import * as Crypto from 'expo-crypto';
import { buscarItemPorId, listarSetoresLocais, enfileirarEvento, aplicarEventoNoCacheLocal, aplicarEdicaoNoCacheLocal } from '../database/queries';
import { useConnectivity } from '../contexts/ConnectivityContext';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { api } from '../services/api';
import { enviarEventosPendentes } from '../services/syncService';
import Botao from '../components/Botao';
import Badge from '../components/Badge';
import Cartao from '../components/Cartao';
import Campo from '../components/Campo';
import { colors, spacing, typography, infoSituacao } from '../theme';

const SITUACOES = ['bom', 'ruim'];

export default function ItemDetalheScreen({ route, navigation }) {
    const { id } = route.params;
    const { isOnline } = useConnectivity();
    const { usuario } = useAuth();
    const toast = useToast();
    const podeEditar = usuario?.papel === 'admin' || usuario?.papel === 'cadastrador';

    const [item, setItem] = useState(null);
    const [carregando, setCarregando] = useState(true);
    const [setores, setSetores] = useState([]);
    const [setorSelecionado, setSetorSelecionado] = useState(null);
    const [situacaoSelecionada, setSituacaoSelecionada] = useState(null);
    const [salvando, setSalvando] = useState(false);

    const [editando, setEditando] = useState(false);
    const [descricaoEdit, setDescricaoEdit] = useState('');
    const [categoriaEdit, setCategoriaEdit] = useState('');
    const [observacoesEdit, setObservacoesEdit] = useState('');
    const [salvandoEdicao, setSalvandoEdicao] = useState(false);

    useEffect(() => {
        (async () => {
            const itemAtual = await buscarItemPorId(id);
            const setoresLocais = await listarSetoresLocais();
            setItem(itemAtual ?? null);
            setSetores(setoresLocais);
            setSituacaoSelecionada(itemAtual?.situacao_atual);
            const setorAtual = setoresLocais.find((s) => s.nome === itemAtual?.setor_atual);
            setSetorSelecionado(setorAtual?.id ?? null);
            setCarregando(false);
        })();
    }, [id]);

    if (carregando) return <ActivityIndicator style={{ marginTop: 40 }} color={colors.primary} />;

    // Item não existe mais no cache local — provavelmente foi excluído
    // no servidor e o cache já sincronizou essa remoção (ver
    // upsertItens em database/queries.js), ou o id é inválido. ANTES,
    // isso deixava a tela girando um spinner pra sempre, sem nenhuma
    // mensagem nem jeito de voltar (ver auditoria QA — 02/12/2026).
    if (!item) {
        return (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg, backgroundColor: colors.bg }}>
                <Text style={{ ...typography.title, textAlign: 'center', marginBottom: spacing.sm }}>
                    Item não encontrado
                </Text>
                <Text style={{ ...typography.body, color: colors.textMuted, textAlign: 'center', marginBottom: spacing.lg }}>
                    Esse item não está mais no cache local do aparelho — pode ter sido excluído, ou o
                    cache ainda não sincronizou. Tente sincronizar na tela de Configurações.
                </Text>
                <Botao titulo="Voltar" variante="secondary" onPress={() => navigation.goBack()} />
            </View>
        );
    }

    async function registrarMovimentacao() {
        setSalvando(true);

        const novoSetorNome = setores.find((s) => s.id === setorSelecionado)?.nome ?? null;
        const mudouSetor = novoSetorNome !== item.setor_atual;
        const mudouSituacao = situacaoSelecionada !== item.situacao_atual;

        if (!mudouSetor && !mudouSituacao) {
            setSalvando(false);
            navigation.goBack();
            return;
        }

        try {
            // O timestamp é do PRÓPRIO APARELHO — decisão de arquitetura:
            // a ordem "oficial" dos eventos é definida por ele, não pela
            // ordem de chegada ao servidor.
            await enfileirarEvento({
                uuidEvento: Crypto.randomUUID(),
                itemId: item.id,
                itemCodigo: item.codigo,
                setorNovoId: mudouSetor ? setorSelecionado : null,
                situacaoNova: mudouSituacao ? situacaoSelecionada : null,
                timestampEvento: new Date().toISOString(),
            });

            // Reflete a mudança no cache local na hora, sem esperar sync
            await aplicarEventoNoCacheLocal(item.id, {
                setorNovoNome: mudouSetor ? novoSetorNome : null,
                situacaoNova: mudouSituacao ? situacaoSelecionada : null,
            });

            toast.sucesso('Movimentação registrada — será sincronizada com o servidor.');
            navigation.goBack();

            // Dispara o envio da fila agora mesmo se já estiver online —
            // sem isso, o evento só saía do aparelho na próxima vez que a
            // conectividade mudasse de "inalcançável" pra "alcançável"
            // (ver ConnectivityContext), o que nunca acontece se o
            // aparelho ficou online o tempo todo. Resultado visível era
            // a tela de Monitoramento do painel não mostrar nada mesmo
            // depois de uma movimentação feita com o app online — o
            // evento ficava preso na fila local até o próximo puxão
            // manual ou reconexão. Fire-and-forget: falha aqui não é
            // erro pro usuário, o evento continua seguro na fila e tenta
            // de novo na próxima sincronização.
            if (isOnline) {
                enviarEventosPendentes().catch((err) => {
                    console.warn('Envio imediato da fila falhou (fica pra próxima sincronização):', err.message);
                });
            }
        } catch (err) {
            toast.erro(`Não foi possível registrar a movimentação: ${err.message}`);
        } finally {
            setSalvando(false);
        }
    }

    // Edição cadastral (descrição/categoria) exige conexão — mas agora
    // o cache local guarda o id numérico do item, então não precisa
    // mais de um passo extra só pra descobrir o id no servidor.
    function iniciarEdicao() {
        setDescricaoEdit(item.descricao);
        setCategoriaEdit(item.categoria ?? '');
        setObservacoesEdit(item.observacoes ?? '');
        setEditando(true);
    }

    async function salvarEdicao() {
        setSalvandoEdicao(true);
        try {
            await api.atualizarItem(item.id, {
                descricao: descricaoEdit,
                categoria: categoriaEdit || null,
                observacoes: observacoesEdit.trim() || null,
            });
            await aplicarEdicaoNoCacheLocal(item.id, {
                descricao: descricaoEdit,
                categoria: categoriaEdit || null,
                observacoes: observacoesEdit.trim() || null,
            });
            setItem({ ...item, descricao: descricaoEdit, categoria: categoriaEdit || null, observacoes: observacoesEdit.trim() || null });
            setEditando(false);
            toast.sucesso('Item atualizado com sucesso.');
        } catch (err) {
            toast.erro(`Não foi possível salvar a edição: ${err.message}`);
        } finally {
            setSalvandoEdicao(false);
        }
    }

    const situacaoAtual = infoSituacao(item.situacao_atual);

    return (
        <ScrollView style={{ backgroundColor: colors.bg }} contentContainerStyle={styles.container}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                <Text style={styles.codigo}>{item.codigo}</Text>
                {!!item.patrimonio_duplicado && (
                    <Badge texto="Etiqueta duplicada" bg={colors.warningBg} cor={colors.warning} />
                )}
            </View>
            {!!item.patrimonio_duplicado && (
                <Text style={styles.avisoDuplicado}>
                    Essa etiqueta física está colada em mais de um item — outro bem no sistema usa o
                    mesmo número. Confira fisicamente qual é este.
                </Text>
            )}

            {editando ? (
                <Cartao style={{ marginTop: spacing.xs }}>
                    <Campo label="Descrição" value={descricaoEdit} onChangeText={setDescricaoEdit} />
                    <Campo label="Categoria" placeholder="Categoria" value={categoriaEdit} onChangeText={setCategoriaEdit} />
                    <Campo
                        label="Observações"
                        placeholder="Qualquer nota adicional sobre o item"
                        value={observacoesEdit}
                        onChangeText={setObservacoesEdit}
                        multiline
                        numberOfLines={3}
                        style={{ minHeight: 80, textAlignVertical: 'top' }}
                    />
                    <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                        <Botao titulo="Salvar" variante="accent" onPress={salvarEdicao} carregando={salvandoEdicao} style={{ flex: 1 }} />
                        <Botao titulo="Cancelar" variante="secondary" onPress={() => setEditando(false)} disabled={salvandoEdicao} style={{ flex: 1 }} />
                    </View>
                </Cartao>
            ) : (
                <>
                    <Text style={styles.descricao}>{item.descricao}</Text>
                    {item.categoria && <Text style={styles.categoria}>{item.categoria}</Text>}
                    {item.observacoes && <Text style={styles.observacoes}>{item.observacoes}</Text>}
                    {podeEditar && isOnline && (
                        <Text style={styles.linkEditar} onPress={iniciarEdicao}>
                            Editar
                        </Text>
                    )}
                </>
            )}

            <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs, marginBottom: spacing.md }}>
                <Badge texto={situacaoAtual.rotulo} bg={situacaoAtual.bg} cor={situacaoAtual.cor} />
                <Badge
                    texto={item.setor_atual ?? 'Sem setor'}
                    bg="#E7EEF5"
                    cor={colors.primary}
                />
            </View>

            <Cartao>
                <Text style={styles.label}>Setor</Text>
                <View style={styles.pickerBorda}>
                    <Picker selectedValue={setorSelecionado} onValueChange={setSetorSelecionado}>
                        {setores.map((s) => (
                            <Picker.Item key={s.id} label={s.nome} value={s.id} />
                        ))}
                    </Picker>
                </View>

                <Text style={styles.label}>Situação</Text>
                <View style={styles.pickerBorda}>
                    <Picker selectedValue={situacaoSelecionada} onValueChange={setSituacaoSelecionada}>
                        {SITUACOES.map((s) => (
                            <Picker.Item key={s} label={infoSituacao(s).rotulo} value={s} />
                        ))}
                    </Picker>
                </View>

                <Botao
                    titulo="Confirmar movimentação"
                    variante="accent"
                    onPress={registrarMovimentacao}
                    carregando={salvando}
                    style={{ marginTop: spacing.sm }}
                />
            </Cartao>

            {isOnline ? (
                <Text
                    style={styles.linkHistorico}
                    onPress={() => navigation.navigate('Historico', { id: item.id })}
                >
                    Ver histórico completo
                </Text>
            ) : (
                <Text style={styles.avisoOffline}>
                    Histórico completo só está disponível com conexão.
                </Text>
            )}
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    container: { padding: spacing.lg, paddingBottom: spacing.xl },
    codigo: { fontSize: 13, color: colors.textMuted, fontWeight: '600' },
    avisoDuplicado: { ...typography.body, fontSize: 12, color: colors.warning, marginTop: 4, marginBottom: spacing.xs },
    descricao: { ...typography.title, marginBottom: 2 },
    categoria: { fontSize: 14, color: colors.textMuted, marginBottom: spacing.xs },
    observacoes: { fontSize: 13, color: colors.textMuted, marginBottom: spacing.xs, fontStyle: 'italic' },
    label: { ...typography.label, marginTop: spacing.sm, marginBottom: spacing.xs },
    pickerBorda: {
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 8,
        overflow: 'hidden',
        backgroundColor: colors.surface,
    },
    linkEditar: { marginTop: spacing.xs, color: colors.primary, fontWeight: '600' },
    linkHistorico: { marginTop: spacing.lg, color: colors.primary, fontWeight: '600', textAlign: 'center' },
    avisoOffline: { marginTop: spacing.lg, color: colors.textMuted, textAlign: 'center', fontSize: 12 },
});
