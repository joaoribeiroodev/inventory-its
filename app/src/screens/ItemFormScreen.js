// Cadastro de novo item — exige conexão (ver
// docs/construcao_app_mobile.md §5.3: "alteração cadastral pode ser
// habilitada offline somente após existir resolução de conflito; na
// primeira versão, exigir conexão").
//
// Fase 1 da reformulação do app mobile: campo de "número da etiqueta
// de patrimônio" saiu por completo (bipagem removida — ver schema do
// backend), "setor" virou "departamento" (obrigatório, é quem
// controla o acesso ao item) + terminal/localização física
// estruturados. Foto de cadastro obrigatória (ver §7) é Fase 2 — a
// tela aqui já deixa o item pronto pra receber a primeira foto assim
// que essa tela existir.
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { Picker } from '@react-native-picker/picker';
import { api } from '../services/api';
import { listarDepartamentosLocais, upsertDepartamentos } from '../database/queries';
import { useToast } from '../contexts/ToastContext';
import Campo from '../components/Campo';
import Botao from '../components/Botao';
import Cartao from '../components/Cartao';
import SeletorBusca from '../components/SeletorBusca';
import { colors, spacing, typography } from '../theme';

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

    const [descricao, setDescricao] = useState('');
    const [categoria, setCategoria] = useState('');
    const [observacoes, setObservacoes] = useState('');
    const [localizacaoFisica, setLocalizacaoFisica] = useState('');
    const [departamentos, setDepartamentos] = useState([]);
    const [departamentoId, setDepartamentoId] = useState(null);
    const [terminal, setTerminal] = useState(null);
    const [situacaoInicial, setSituacaoInicial] = useState('bom');
    const [quantidade, setQuantidade] = useState('1');
    const [salvando, setSalvando] = useState(false);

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
            await api.criarItem({
                descricao: descricao.trim(),
                categoria: categoria.trim() || null,
                observacoes: observacoes.trim() || null,
                departamentoId,
                terminal,
                localizacaoFisica: localizacaoFisica.trim() || null,
                situacaoInicial,
                quantidade: Number.parseInt(quantidade, 10) || 1,
            });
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

                <Text style={styles.label}>Departamento</Text>
                <SeletorBusca
                    opcoes={departamentos.map((d) => ({ id: d.id, nome: d.nome }))}
                    valorId={departamentoId}
                    onSelecionar={setDepartamentoId}
                    placeholder="Buscar departamento..."
                    opcaoVazia={null}
                />

                <Text style={styles.label}>Terminal (opcional)</Text>
                <View style={styles.pickerBorda}>
                    <Picker selectedValue={terminal} onValueChange={setTerminal}>
                        <Picker.Item label="Sem terminal definido" value={null} />
                        {Object.entries(ROTULOS_TERMINAL).map(([valor, rotulo]) => (
                            <Picker.Item key={valor} label={rotulo} value={valor} />
                        ))}
                    </Picker>
                </View>

                <Campo
                    label="Quantidade"
                    placeholder="1"
                    value={quantidade}
                    onChangeText={setQuantidade}
                    keyboardType="numeric"
                />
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
    pickerBorda: {
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 8,
        overflow: 'hidden',
        backgroundColor: colors.surface,
        marginBottom: spacing.xs,
    },
});
