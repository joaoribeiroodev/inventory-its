// Tela de bloqueio por atualização obrigatória (Fase 3, doc §8) —
// substitui o app inteiro (ver App.js) quando o servidor já rejeitou
// alguma chamada por versão mínima (HTTP 426). Diferente de um toast,
// que o operador pode ignorar e continuar usando uma versão que o
// servidor já não aceita mais (gerando só erro atrás de erro), essa
// tela trava o uso até a pessoa atualizar — não existe "continuar
// mesmo assim".
import React from 'react';
import { View, Text, StyleSheet, Linking, Platform } from 'react-native';
import Botao from './Botao';
import { colors, spacing, typography } from '../theme';

export default function AtualizacaoObrigatoriaScreen({ versaoMinimaApp }) {
    function abrirLoja() {
        const url = Platform.OS === 'ios'
            ? 'itms-apps://itunes.apple.com/app/id0000000000'
            : 'market://details?id=com.inventoryits.app';
        Linking.openURL(url).catch(() => {});
    }

    return (
        <View style={styles.container}>
            <Text style={styles.icone}>⚠️</Text>
            <Text style={styles.titulo}>Atualização necessária</Text>
            <Text style={styles.texto}>
                Esta versão do aplicativo não é mais aceita pelo servidor
                {versaoMinimaApp ? ` (versão mínima: ${versaoMinimaApp})` : ''}. Atualize para continuar
                usando o inventário.
            </Text>
            <Botao titulo="Buscar atualização" variante="accent" onPress={abrirLoja} style={{ marginTop: spacing.lg }} />
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.bg,
        alignItems: 'center',
        justifyContent: 'center',
        padding: spacing.xl,
    },
    icone: { fontSize: 48, marginBottom: spacing.md },
    titulo: { ...typography.title, textAlign: 'center', marginBottom: spacing.sm },
    texto: { ...typography.body, color: colors.textMuted, textAlign: 'center' },
});
