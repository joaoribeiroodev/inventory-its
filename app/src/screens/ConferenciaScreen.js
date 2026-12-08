// Conferência — Fase 2 do app mobile (ver
// docs/construcao_app_mobile.md §4.4). É sua PRÓPRIA operação,
// separada de movimentação: registra "o operador viu esse item,
// nesse estado, com essa evidência fotográfica", sem
// necessariamente mudar o cadastro (ver §4.4: "isso permite medir
// uma campanha de inventário sem transformar toda conferência em uma
// edição cadastral"). Funciona offline — a foto é comprimida e
// guardada localmente, e só sobe quando houver conexão (ver
// syncService.js#enviarFotosPendentes); a operação CONFERENCIA em si
// só é enviada depois que a foto já tiver um fotoId do servidor.
//
// Uma conferência sem foto nunca é concluída (ver critério de
// aceite no doc) — por isso o botão de salvar fica desabilitado até
// existir ao menos uma foto capturada.
import React, { useState } from 'react';
import { View, Text, Image, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { Picker } from '@react-native-picker/picker';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import * as FileSystem from 'expo-file-system';
import * as Crypto from 'expo-crypto';
import { inserirFotoPendente, enfileirarOperacao } from '../database/queries';
import { useToast } from '../contexts/ToastContext';
import { useConnectivity } from '../contexts/ConnectivityContext';
import { enviarOperacoesPendentes } from '../services/syncService';
import Botao from '../components/Botao';
import Cartao from '../components/Cartao';
import Campo from '../components/Campo';
import SeletorQuantidade from '../components/SeletorQuantidade';
import { colors, spacing, typography } from '../theme';

const RESULTADOS = [
    { valor: 'encontrado', rotulo: 'Encontrado' },
    { valor: 'divergente', rotulo: 'Divergente' },
    { valor: 'ausente', rotulo: 'Ausente' },
    { valor: 'nao_acessivel', rotulo: 'Não acessível' },
];

const PASTA_FOTOS_PENDENTES = `${FileSystem.documentDirectory}fotos_pendentes/`;

// Compressão local (ver §7: "comprimir no aparelho antes de
// enfileirar") — reduz pro tamanho que basta pra conferir visualmente
// o item, sem carregar a fila (e a rede, depois) com fotos em
// resolução de câmera cheia.
async function comprimirFoto(uriOriginal) {
    const resultado = await ImageManipulator.manipulateAsync(
        uriOriginal,
        [{ resize: { width: 1280 } }],
        { compress: 0.6, format: ImageManipulator.SaveFormat.JPEG }
    );
    return resultado.uri;
}

async function salvarFotoNaPasta(uriComprimida) {
    await FileSystem.makeDirectoryAsync(PASTA_FOTOS_PENDENTES, { intermediates: true }).catch(() => {});
    const destino = `${PASTA_FOTOS_PENDENTES}${Crypto.randomUUID()}.jpg`;
    await FileSystem.copyAsync({ from: uriComprimida, to: destino });
    const info = await FileSystem.getInfoAsync(destino);
    return { uri: destino, tamanho: info.size ?? null };
}

export default function ConferenciaScreen({ route, navigation }) {
    const { itemId, descricaoItem, campanhaId, quantidadeItem } = route.params;
    const toast = useToast();
    const { isOnline } = useConnectivity();

    const [fotos, setFotos] = useState([]); // [{ uri, tamanho }]
    const [resultado, setResultado] = useState('encontrado');
    const [situacaoObservada, setSituacaoObservada] = useState(null);
    const [localizacaoObservada, setLocalizacaoObservada] = useState('');
    const [observacao, setObservacao] = useState('');
    // Achado do usuário 08/12/2026: campo de texto livre virou seletor
    // com +/- (ver SeletorQuantidade) — por padrão parte do que está
    // cadastrado, em vez de começar vazio, já que a maioria das
    // conferências confirma a quantidade cadastrada sem mudar nada.
    const [quantidadeObservada, setQuantidadeObservada] = useState(quantidadeItem > 1 ? quantidadeItem : null);
    const [capturando, setCapturando] = useState(false);
    const [salvando, setSalvando] = useState(false);

    async function tirarFoto() {
        const permissao = await ImagePicker.requestCameraPermissionsAsync();
        if (!permissao.granted) {
            toast.erro('Permissão da câmera negada — não dá pra conferir sem foto.');
            return;
        }

        setCapturando(true);
        try {
            const resultadoCaptura = await ImagePicker.launchCameraAsync({ quality: 0.8 });
            if (resultadoCaptura.canceled) return;

            const uriComprimida = await comprimirFoto(resultadoCaptura.assets[0].uri);
            const salva = await salvarFotoNaPasta(uriComprimida);
            setFotos((atual) => [...atual, salva]);
        } catch (err) {
            toast.erro(`Não foi possível capturar a foto: ${err.message}`);
        } finally {
            setCapturando(false);
        }
    }

    function removerFoto(uri) {
        setFotos((atual) => atual.filter((f) => f.uri !== uri));
    }

    async function handleSalvar() {
        if (fotos.length === 0) {
            toast.erro('Tire ao menos uma foto do item antes de salvar a conferência.');
            return;
        }

        setSalvando(true);
        try {
            const operationId = Crypto.randomUUID();

            await enfileirarOperacao({
                operationId,
                tipo: 'CONFERENCIA',
                itemId,
                // Conferência não usa baseVersion — é um fato observado,
                // continua válida mesmo que o cadastro tenha mudado nesse
                // meio tempo (ver §6.4).
                baseVersion: null,
                payload: {
                    resultado,
                    situacaoObservada: situacaoObservada || undefined,
                    localizacaoObservada: localizacaoObservada.trim() || undefined,
                    observacao: observacao.trim() || undefined,
                    // Só pra itens com quantidade > 1 (ver
                    // Item.quantidade/Conferencia.quantidadeObservada no
                    // schema do backend) — informativo, não decide
                    // sozinho o "resultado" escolhido acima.
                    quantidadeObservada: quantidadeItem > 1 ? quantidadeObservada : undefined,
                    // Fase 3 (doc §10): quando a conferência vem da fila
                    // de uma campanha (ver CampanhaScreen.js), vincula a
                    // conferência a ela — o servidor atualiza o
                    // progresso da campanha (ver mobile.controller.js).
                    campanhaId: campanhaId || undefined,
                },
            });

            for (const foto of fotos) {
                await inserirFotoPendente({
                    operationId,
                    itemId,
                    localUri: foto.uri,
                    tamanho: foto.tamanho,
                });
            }

            toast.sucesso('Conferência registrada — a foto será enviada assim que houver conexão.');
            navigation.goBack();

            if (isOnline) {
                enviarOperacoesPendentes().catch((err) => {
                    console.warn('Envio imediato da conferência falhou (fica pra próxima sincronização):', err.message);
                });
            }
        } catch (err) {
            toast.erro(`Não foi possível registrar a conferência: ${err.message}`);
        } finally {
            setSalvando(false);
        }
    }

    return (
        <ScrollView style={{ backgroundColor: colors.bg }} contentContainerStyle={styles.container}>
            <Text style={typography.title}>Conferir item</Text>
            <Text style={styles.subtitulo}>{descricaoItem}</Text>

            <Cartao style={{ marginTop: spacing.md }}>
                <Text style={styles.label}>Foto do item (obrigatória)</Text>
                <View style={styles.galeria}>
                    {fotos.map((foto) => (
                        <TouchableOpacity key={foto.uri} onLongPress={() => removerFoto(foto.uri)}>
                            <Image source={{ uri: foto.uri }} style={styles.miniatura} />
                        </TouchableOpacity>
                    ))}
                </View>
                <Text style={styles.dica}>Toque e segure numa foto pra removê-la.</Text>
                <Botao
                    titulo={fotos.length === 0 ? 'Tirar foto' : 'Tirar outra foto'}
                    variante="secondary"
                    onPress={tirarFoto}
                    carregando={capturando}
                    style={{ marginTop: spacing.sm }}
                />
            </Cartao>

            <Cartao style={{ marginTop: spacing.md }}>
                <Text style={styles.label}>Resultado</Text>
                <View style={styles.pickerBorda}>
                    <Picker selectedValue={resultado} onValueChange={setResultado}>
                        {RESULTADOS.map((r) => (
                            <Picker.Item key={r.valor} label={r.rotulo} value={r.valor} />
                        ))}
                    </Picker>
                </View>

                <Text style={styles.label}>Situação observada (opcional)</Text>
                <View style={styles.pickerBorda}>
                    <Picker selectedValue={situacaoObservada} onValueChange={setSituacaoObservada}>
                        <Picker.Item label="Não informar" value={null} />
                        <Picker.Item label="Bom" value="bom" />
                        <Picker.Item label="Ruim" value="ruim" />
                    </Picker>
                </View>

                {quantidadeItem > 1 && (
                    <SeletorQuantidade
                        label={`Quantidade observada (cadastrado: ${quantidadeItem})`}
                        valor={quantidadeObservada}
                        onAlterar={setQuantidadeObservada}
                        min={0}
                    />
                )}
                <Campo
                    label="Localização observada (opcional)"
                    placeholder="Onde o item foi encontrado"
                    value={localizacaoObservada}
                    onChangeText={setLocalizacaoObservada}
                />
                <Campo
                    label="Observação (opcional)"
                    placeholder="Qualquer nota sobre essa conferência"
                    value={observacao}
                    onChangeText={setObservacao}
                    multiline
                    numberOfLines={3}
                    style={{ minHeight: 80, textAlignVertical: 'top' }}
                />

                <Botao
                    titulo="Salvar conferência"
                    variante="accent"
                    onPress={handleSalvar}
                    carregando={salvando}
                    disabled={fotos.length === 0}
                    style={{ marginTop: spacing.sm }}
                />
            </Cartao>
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    container: { padding: spacing.lg, paddingBottom: spacing.xl },
    subtitulo: { ...typography.subtitle, marginTop: 2 },
    label: { ...typography.label, marginBottom: spacing.xs },
    dica: { fontSize: 12, color: colors.textMuted, marginTop: spacing.xs },
    galeria: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    miniatura: { width: 90, height: 90, borderRadius: 8, backgroundColor: colors.border },
    pickerBorda: {
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 8,
        overflow: 'hidden',
        backgroundColor: colors.surface,
        marginBottom: spacing.sm,
    },
});
