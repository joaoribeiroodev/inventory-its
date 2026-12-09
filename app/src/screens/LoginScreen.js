import React, { useState } from 'react';
import { View, Text, Image, StyleSheet, KeyboardAvoidingView, Platform, ScrollView, TouchableOpacity } from 'react-native';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { getServerUrl, setConfig } from '../database/queries';
import { testarConexao } from '../services/api';
import Campo from '../components/Campo';
import Botao from '../components/Botao';
import { colors, spacing, typography } from '../theme';

export default function LoginScreen() {
    const { login } = useAuth();
    const toast = useToast();
    const [identificador, setIdentificador] = useState('');
    const [senha, setSenha] = useState('');
    const [erro, setErro] = useState(null);
    const [carregando, setCarregando] = useState(false);

    // Achado do usuário 09/12/2026: o erro de conexão abaixo manda a
    // pessoa ir em "Configurações" trocar o endereço do servidor, mas
    // essa tela só existe DEPOIS de logado — quem tem o endereço
    // errado salvo (ex: aparelho configurado antes da migração pra
    // Render/Supabase) ficava sem nenhum jeito de corrigir isso pelo
    // app, só desinstalando ou limpando os dados do app manualmente.
    // Esse bloco deixa editar o endereço aqui mesmo, sem precisar
    // estar logado — mesma lógica de teste de conexão usada na tela
    // de Configurações (testarConexao), só sem o reconectar/sincronizar
    // completo de lá, que exige sessão.
    const [mostrarServidor, setMostrarServidor] = useState(false);
    const [endereco, setEndereco] = useState('');
    const [testandoServidor, setTestandoServidor] = useState(false);

    async function abrirConfigServidor() {
        if (!mostrarServidor) {
            setEndereco(await getServerUrl());
        }
        setMostrarServidor(!mostrarServidor);
    }

    async function handleSalvarServidor() {
        const novoEndereco = endereco.trim().replace(/\/+$/, '');
        if (!novoEndereco) {
            toast.erro('Informe um endereço.');
            return;
        }
        setTestandoServidor(true);
        try {
            await testarConexao(novoEndereco);
            await setConfig('server_url', novoEndereco);
            toast.sucesso('Endereço salvo — já pode tentar logar de novo.');
            setErro(null);
            setMostrarServidor(false);
        } catch (err) {
            toast.erro('Não foi possível conectar nesse endereço. Nada foi alterado.');
        } finally {
            setTestandoServidor(false);
        }
    }

    async function handleLogin() {
        setErro(null);
        setCarregando(true);
        try {
            await login(identificador, senha);
            toast.sucesso('Login realizado com sucesso.');
        } catch (err) {
            setErro(
                err.status === 401
                    ? 'Usuário/email ou senha incorretos'
                    : 'Não foi possível conectar ao servidor. Verifique o endereço nas Configurações.'
            );
        } finally {
            setCarregando(false);
        }
    }

    return (
        <KeyboardAvoidingView
            style={{ flex: 1, backgroundColor: colors.bg }}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
            <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
                <Image source={require('../../assets/logo.png')} style={styles.logo} />
                <Text style={styles.titulo}>Inventário ITS</Text>
                <Text style={styles.subtitulo}>Internacional Travessias</Text>

                <View style={styles.form}>
                    <Campo
                        label="Usuário ou email"
                        placeholder="seu.usuario ou seu.nome@empresa.com"
                        autoCapitalize="none"
                        value={identificador}
                        onChangeText={setIdentificador}
                    />
                    <Campo
                        label="Senha"
                        placeholder="••••••••"
                        secureTextEntry
                        value={senha}
                        onChangeText={setSenha}
                    />

                    {erro && <Text style={styles.erro}>{erro}</Text>}

                    <Botao titulo="Entrar" onPress={handleLogin} carregando={carregando} style={{ marginTop: spacing.sm }} />
                </View>

                <Text style={styles.aviso}>
                    O login exige conexão com o servidor na primeira vez. Depois, o app continua
                    funcionando mesmo sem sinal.
                </Text>

                <TouchableOpacity onPress={abrirConfigServidor} style={{ marginTop: spacing.md }}>
                    <Text style={styles.linkServidor}>
                        {mostrarServidor ? 'Ocultar endereço do servidor' : 'Problema de conexão? Configurar endereço do servidor'}
                    </Text>
                </TouchableOpacity>

                {mostrarServidor && (
                    <View style={styles.form}>
                        <Campo
                            label="Endereço do servidor"
                            placeholder="https://inventory-its.onrender.com"
                            autoCapitalize="none"
                            value={endereco}
                            onChangeText={setEndereco}
                        />
                        <Botao
                            titulo="Testar e salvar"
                            variante="secondary"
                            onPress={handleSalvarServidor}
                            carregando={testandoServidor}
                        />
                    </View>
                )}
            </ScrollView>
        </KeyboardAvoidingView>
    );
}

const styles = StyleSheet.create({
    container: { flexGrow: 1, justifyContent: 'center', padding: spacing.lg, maxWidth: 420, width: '100%', alignSelf: 'center' },
    logo: { width: 88, height: 88, borderRadius: 44, alignSelf: 'center', marginBottom: spacing.md },
    titulo: { ...typography.title, textAlign: 'center' },
    subtitulo: { ...typography.subtitle, textAlign: 'center', marginBottom: spacing.xl },
    form: { width: '100%' },
    erro: { color: colors.danger, marginBottom: spacing.sm, textAlign: 'center' },
    aviso: { marginTop: spacing.xl, fontSize: 12, color: colors.textMuted, textAlign: 'center' },
    linkServidor: { fontSize: 13, color: colors.primary, textAlign: 'center', textDecorationLine: 'underline' },
});
