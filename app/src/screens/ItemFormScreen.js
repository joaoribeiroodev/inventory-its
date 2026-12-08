// Cadastro de novo item — exige conexão (ver
// docs/construcao_app_mobile.md §5.3: "alteração cadastral pode ser
// habilitada offline somente após existir resolução de conflito; na
// primeira versão, exigir conexão").
//
// Fase 1 da reformulação do app mobile: campo de "número da etiqueta
// de patrimônio" saiu por completo (bipagem removida — ver schema do
// backend), "setor" virou "departamento" (obrigatório, é quem
// controla o acesso ao item) + terminal/localização física
// estruturados.
//
// Achado 08/12/2026: o painel web já tinha foto de cadastro desde
// 03/12 (ver proposta-reformulacao, §6.2 — "opcional, atualizável a
// qualquer momento", NÃO obrigatória, ao contrário do que o
// comentário antigo deste arquivo dizia), mas essa tela do app nunca
// recebeu o campo correspondente. Como o item só existe depois que
// POST /itens responde (essa tela já é online-only, ver §5.3 acima),
// a foto é enviada via upload direto (api.enviarFoto, tipo
// "cadastro") logo após a criação ter sucesso — não entra na fila
// offline de fotos, que é só para fotos de CONFERENCIA (ver
// ConferenciaScreen.js).
import React, { useEffect, useState } from 'react';
import { View, Text, Image, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { Picker } from '@react-native-picker/picker';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { api } from '../services/api';
import { listarDepartamentosLocais, upsertDepartamentos } from '../database/queries';
import { useToast } from '../contexts/ToastContext';
import { useAuth } from '../contexts/AuthContext';
import Campo from '../components/Campo';
import Botao from '../components/Botao';
import Cartao from '../components/Cartao';
import SeletorBusca from '../components/SeletorBusca';
import SeletorQuantidade from '../components/SeletorQuantidade';
import { colors, spacing, typography } from '../theme';

// Mesma compressão usada em ConferenciaScreen.js (ver lá o porquê:
// reduz pro tamanho que basta pra referência visual, sem carregar o
// upload com a resolução cheia da câmera).
async function comprimirFoto(uriOriginal) {
    const resultado = await ImageManipulator.manipulateAsync(
        uriOriginal,
        [{ resize: { width: 1280 } }],
        { compress: 0.6, format: ImageManipulator.SaveFormat.JPEG }
    );
    return resultado.uri;
}

// Mesmo enum Terminal do backend (ver backend/src/utils/terminal.js) —
// duplicado aqui por simplicidade nesta Fase 1; uma versão futura pode
// vir de GET /api/v1/mobile/bootstrap (configuracao.terminaisValidos),
// que já devolve essa lista pro app.
const ROTULOS_TERMINAL = {
    sao_joaquim: 'São Joaquim',
    bom_despacho: 'Bom Despacho',
    ferry_boat: 'Ferry Boat',
};

export default function ItemFormScreen({ navigation }) {
    const toast = useToast();
    const { usuario } = useAuth();
    // Achado do usuário 08/12/2026: operador só pode cadastrar item no
    // seu próprio terminal (travado também no servidor — ver
    // backend/src/utils/escopoAcesso.js#podeOperarTerminal — isso aqui
    // é só reflexo na UI, pra não deixar escolher um terminal que o
    // servidor vai ignorar/rejeitar). Os demais papéis continuam
    // escolhendo livremente.
    const terminalTravado = usuario?.papel === 'operador';

    const [descricao, setDescricao] = useState('');
    const [categoria, setCategoria] = useState('');
    const [observacoes, setObservacoes] = useState('');
    const [localizacaoFisica, setLocalizacaoFisica] = useState('');
    const [departamentos, setDepartamentos] = useState([]);
    const [departamentoId, setDepartamentoId] = useState(null);
    const [terminal, setTerminal] = useState(terminalTravado ? usuario.terminal : null);
    const [situacaoInicial, setSituacaoInicial] = useState('bom');
    const [quantidade, setQuantidade] = useState(1);
    const [foto, setFoto] = useState(null); // { uri } — foto de cadastro, opcional
    const [capturando, setCapturando] = useState(false);
    const [salvando, setSalvando] = useState(false);

    async function tirarFoto() {
        const permissao = await ImagePicker.requestCameraPermissionsAsync();
        if (!permissao.granted) {
            toast.erro('Permissão da câmera negada.');
            return;
        }

        setCapturando(true);
        try {
            const resultadoCaptura = await ImagePicker.launchCameraAsync({ quality: 0.8 });
            if (resultadoCaptura.canceled) return;

            const uriComprimida = await comprimirFoto(resultadoCaptura.assets[0].uri);
            setFoto({ uri: uriComprimida });
        } catch (err) {
            toast.erro(`Não foi possível capturar a foto: ${err.message}`);
        } finally {
            setCapturando(false);
        }
    }

    useEffect(() => {
        listarDepartamentosLocais().then(setDepartamentos);
        // Lista atualizada em segundo plano, se houver conexão — a tela
        // não espera por isso pra abrir (os departamentos do cache
        // local já bastam na maioria das vezes).
        api.bootstrap()
            .then((resposta) => {
                upsertDepartamentos(resposta.departamentos);
                setDepartamentos(resposta.departamentos.map((d) => ({ id: d.id, nome: d.nome })));
            })
            .catch(() => {});
    }, []);

    async function handleSalvar() {
        if (!descricao.trim()) {
            toast.erro('Descrição é obrigatória');
            return;
        }
        if (!departamentoId) {
            toast.erro('Departamento é obrigatório');
            return;
        }

        setSalvando(true);
        try {
            const item = await api.criarItem({
                descricao: descricao.trim(),
                categoria: categoria.trim() || null,
                observacoes: observacoes.trim() || null,
                departamentoId,
                terminal,
                localizacaoFisica: localizacaoFisica.trim() || null,
                situacaoInicial,
                quantidade,
            });

            // A foto é só anexada DEPOIS do item existir no servidor
            // (precisa do id pra POST /itens/:id/fotos). Se esse upload
            // falhar, o item já foi criado com sucesso — não desfazemos
            // o cadastro por causa disso, só avisamos que a foto
            // precisa ser adicionada depois (ver ItemDetalheScreen.js).
            if (foto) {
                try {
                    await api.enviarFoto(item.id, { uri: foto.uri, nome: 'cadastro.jpg', tipoMime: 'image/jpeg' }, 'cadastro');
                } catch (errFoto) {
                    toast.erro(`Item criado, mas a foto não pôde ser enviada: ${errFoto.message}`);
                    navigation.goBack();
                    return;
                }
            }

            toast.sucesso('Item cadastrado com sucesso.');
            navigation.goBack();
        } catch (err) {
            toast.erro(`Não foi possível criar o item: ${err.message}`);
        } finally {
            setSalvando(false);
        }
    }

    return (
        <ScrollView style={{ backgroundColor: colors.bg }} contentContainerStyle={styles.container}>
            <Cartao>
                <Campo label="Descrição" placeholder="Ex: Notebook Dell Latitude" value={descricao} onChangeText={setDescricao} />
                <Campo label="Categoria (opcional)" placeholder="Ex: Informática" value={categoria} onChangeText={setCategoria} />
                <Campo
                    label="Localização física (opcional)"
                    placeholder="Ex: Sala CCO — 2º andar"
                    value={localizacaoFisica}
                    onChangeText={setLocalizacaoFisica}
                />
                <Campo
                    label="Observações (opcional)"
                    placeholder="Qualquer nota adicional sobre o item"
                    value={observacoes}
                    onChangeText={setObservacoes}
                    multiline
                    numberOfLines={3}
                    style={{ minHeight: 80, textAlignVertical: 'top' }}
                />

                <Text style={styles.label}>Foto do item (opcional)</Text>
                {foto && (
                    <TouchableOpacity onLongPress={() => setFoto(null)}>
                        <Image source={{ uri: foto.uri }} style={styles.miniatura} />
                    </TouchableOpacity>
                )}
                {foto && <Text style={styles.dica}>Toque e segure na foto pra removê-la.</Text>}
                <Botao
                    titulo={foto ? 'Tirar outra foto' : 'Tirar foto'}
                    variante="secondary"
                    onPress={tirarFoto}
                    carregando={capturando}
                    style={{ marginBottom: spacing.md }}
                />

                <Text style={styles.label}>Departamento</Text>
                <SeletorBusca
                    opcoes={departamentos.map((d) => ({ id: d.id, nome: d.nome }))}
                    valorId={departamentoId}
                    onSelecionar={setDepartamentoId}
                    placeholder="Buscar departamento..."
                    opcaoVazia={null}
                />

                <Text style={styles.label}>Terminal {terminalTravado ? '' : '(opcional)'}</Text>
                {terminalTravado ? (
                    <View style={[styles.pickerBorda, styles.terminalFixo]}>
                        <Text style={styles.terminalFixoTexto}>{ROTULOS_TERMINAL[terminal] ?? 'Sem terminal definido'}</Text>
                    </View>
                ) : (
                    <View style={styles.pickerBorda}>
                        <Picker selectedValue={terminal} onValueChange={setTerminal}>
                            <Picker.Item label="Sem terminal definido" value={null} />
                            {Object.entries(ROTULOS_TERMINAL).map(([valor, rotulo]) => (
                                <Picker.Item key={valor} label={rotulo} value={valor} />
                            ))}
                        </Picker>
                    </View>
                )}

                <SeletorQuantidade label="Quantidade" valor={quantidade} onAlterar={setQuantidade} min={1} />
                <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: -spacing.xs, marginBottom: spacing.sm }}>
                    Várias unidades idênticas (ex: 20 cadeiras iguais)? Cadastre um único item com essa
                    quantidade em vez de repetir o cadastro.
                </Text>

                <Text style={styles.label}>Situação</Text>
                <View style={styles.pickerBorda}>
                    <Picker selectedValue={situacaoInicial} onValueChange={setSituacaoInicial}>
                        <Picker.Item label="Bom" value="bom" />
                        <Picker.Item label="Ruim" value="ruim" />
                    </Picker>
                </View>

                <Botao titulo="Salvar item" variante="accent" onPress={handleSalvar} carregando={salvando} style={{ marginTop: spacing.md }} />
            </Cartao>
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    container: { padding: spacing.lg },
    label: { ...typography.label, marginBottom: spacing.xs },
    miniatura: {
        width: 96,
        height: 96,
        borderRadius: 8,
        marginBottom: spacing.xs,
    },
    dica: { fontSize: 12, color: colors.textMuted, marginBottom: spacing.xs },
    pickerBorda: {
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 8,
        overflow: 'hidden',
        backgroundColor: colors.surface,
        marginBottom: spacing.xs,
    },
    terminalFixo: {
        paddingVertical: 14,
        paddingHorizontal: spacing.md,
    },
    terminalFixoTexto: {
        fontSize: 15,
        color: colors.text,
    },
});
