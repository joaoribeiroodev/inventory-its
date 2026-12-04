// Tela de detalhe do item — funciona 100% offline para consulta
// e registro de movimentação. O botão de histórico completo só
// aparece quando o app está online (buscado sob demanda, nunca
// cacheado — ver decisão de arquitetura).
//
// Fase 1 da reformulação do app mobile: "setor" virou "departamento";
// "código"/"etiqueta duplicada" saiu por completo (bipagem removida);
// a checagem de permissão por papel usava 'cadastrador', que não
// existe mais no enum atual (admin/gerencia/supervisor/encarregado/
// operador) — esse bug também é corrigido aqui. A movimentação
// offline agora viaja como uma operação com baseVersion (ver §5.2/
// §6.4), não mais um evento solto sem controle de conflito.
// Comparação de foto de cadastro x foto atual e conferência com
// evidência fotográfica (§4.4) são Fase 2.
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, ScrollView } from 'react-native';
import { Picker } from '@react-native-picker/picker';
import * as Crypto from 'expo-crypto';
import {
    buscarItemPorId,
    listarDepartamentosLocais,
    enfileirarOperacao,
    aplicarMovimentacaoNoCacheLocal,
    aplicarEdicaoNoCacheLocal,
} from '../database/queries';
import { useConnectivity } from '../contexts/ConnectivityContext';
import { useToast } from '../contexts/ToastContext';
import { api } from '../services/api';
import { enviarOperacoesPendentes } from '../services/syncService';
import Botao from '../components/Botao';
import Badge from '../components/Badge';
import Cartao from '../components/Cartao';
import Campo from '../components/Campo';
import SeletorBusca from '../components/SeletorBusca';
import { colors, spacing, typography, infoSituacao } from '../theme';

const SITUACOES = ['bom', 'ruim'];

export default function ItemDetalheScreen({ route, navigation }) {
    const { itemId } = route.params;
    const { isOnline } = useConnectivity();
    const toast = useToast();

    const [item, setItem] = useState(null);
    const [carregando, setCarregando] = useState(true);
    const [departamentos, setDepartamentos] = useState([]);
    const [departamentoSelecionado, setDepartamentoSelecionado] = useState(null);
    const [situacaoSelecionada, setSituacaoSelecionada] = useState(null);
    const [salvando, setSalvando] = useState(false);

    const [editando, setEditando] = useState(false);
    const [descricaoEdit, setDescricaoEdit] = useState('');
    const [categoriaEdit, setCategoriaEdit] = useState('');
    const [observacoesEdit, setObservacoesEdit] = useState('');
    const [salvandoEdicao, setSalvandoEdicao] = useState(false);

    useEffect(() => {
        (async () => {
            const itemAtual = await buscarItemPorId(itemId);
            const departamentosLocais = await listarDepartamentosLocais();
            setItem(itemAtual ?? null);
            setDepartamentos(departamentosLocais);
            setSituacaoSelecionada(itemAtual?.situacao_atual);
            setDepartamentoSelecionado(itemAtual?.departamento_id ?? null);
            setCarregando(false);
        })();
    }, [itemId]);

    if (carregando) return <ActivityIndicator style={{ marginTop: 40 }} color={colors.primary} />;

    // Item não existe mais no cache local — foi excluído no servidor e
    // o pull incremental já aplicou o tombstone (ver upsertItens/
    // removerItensLocais em database/queries.js), ou o id é inválido.
    if (!item) {
        return (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg, backgroundColor: colors.bg }}>
                <Text style={{ ...typography.title, textAlign: 'center', marginBottom: spacing.sm }}>
                    Item não encontrado
                </Text>
                <Text style={{ ...typography.body, color: colors.textMuted, textAlign: 'center', marginBottom: spacing.lg }}>
                    Esse item não está mais no cache local do aparelho — pode ter sido excluído, ou o
                    cache ainda não sincronizou. Tente sincronizar na lista de itens.
                </Text>
                <Botao titulo="Voltar" variante="secondary" onPress={() => navigation.goBack()} />
            </View>
        );
    }

    async function registrarMovimentacao() {
        setSalvando(true);

        const departamentoNovo = departamentos.find((d) => d.id === departamentoSelecionado) ?? null;
        const mudouDepartamento = String(departamentoSelecionado) !== String(item.departamento_id);
        const mudouSituacao = situacaoSelecionada !== item.situacao_atual;

        if (!mudouDepartamento && !mudouSituacao) {
            setSalvando(false);
            navigation.goBack();
            return;
        }

        try {
            // O baseVersion é a versão do item que esta tela viu por
            // último — é o que permite ao servidor detectar se alguém
            // mudou o item enquanto o aparelho estava offline (ver
            // docs/construcao_app_mobile.md §6.4), em vez de aceitar
            // sempre "o último que chegou".
            const operationId = Crypto.randomUUID();
            await enfileirarOperacao({
                operationId,
                tipo: 'MOVIMENTACAO',
                itemId: item.id,
                baseVersion: item.versao,
                payload: {
                    departamentoNovoId: mudouDepartamento ? departamentoSelecionado : undefined,
                    situacaoNova: mudouSituacao ? situacaoSelecionada : undefined,
                },
            });

            // Reflete a mudança no cache local na hora (otimista), sem
            // esperar a sincronização — "versao" só é atualizada de
            // verdade quando o servidor confirmar (ver syncService.js),
            // pra não invalidar o baseVersion que acabou de ser enfileirado.
            await aplicarMovimentacaoNoCacheLocal(item.id, {
                departamentoNovoId: mudouDepartamento ? departamentoSelecionado : null,
                departamentoNovoNome: mudouDepartamento ? departamentoNovo?.nome : null,
                situacaoNova: mudouSituacao ? situacaoSelecionada : null,
            });

            toast.sucesso('Movimentação registrada — será sincronizada com o servidor.');
            navigation.goBack();

            // Dispara o envio da fila agora mesmo se já estiver online —
            // sem isso, a operação só sairia do aparelho na próxima vez
            // que a conectividade mudasse de "inalcançável" pra
            // "alcançável" (ver ConnectivityContext). Fire-and-forget:
            // falha aqui não é erro pro usuário, a operação continua
            // segura na fila e tenta de novo na próxima sincronização.
            if (isOnline) {
                enviarOperacoesPendentes().catch((err) => {
                    console.warn('Envio imediato da fila falhou (fica pra próxima sincronização):', err.message);
                });
            }
        } catch (err) {
            toast.erro(`Não foi possível registrar a movimentação: ${err.message}`);
        } finally {
            setSalvando(false);
        }
    }

    // Edição cadastral (descrição/categoria) exige conexão — ver
    // docs/construcao_app_mobile.md §5.3.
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
                    {item.localizacao_fisica && <Text style={styles.observacoes}>{item.localizacao_fisica}</Text>}
                    {isOnline && (
                        <Text style={styles.linkEditar} onPress={iniciarEdicao}>
                            Editar
                        </Text>
                    )}
                </>
            )}

            <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs, marginBottom: spacing.md }}>
                <Badge texto={situacaoAtual.rotulo} bg={situacaoAtual.bg} cor={situacaoAtual.cor} />
                <Badge texto={item.departamento_nome ?? 'Sem departamento'} bg="#E7EEF5" cor={colors.primary} />
            </View>

            <Cartao>
                <Text style={styles.label}>Departamento</Text>
                <SeletorBusca
                    opcoes={departamentos.map((d) => ({ id: d.id, nome: d.nome }))}
                    valorId={departamentoSelecionado}
                    onSelecionar={setDepartamentoSelecionado}
                    placeholder="Buscar departamento..."
                    opcaoVazia={null}
                />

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
                    onPress={() => navigation.navigate('Historico', { itemId: item.id })}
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
