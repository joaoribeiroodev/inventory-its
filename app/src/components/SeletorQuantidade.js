// Seletor de quantidade com botões de mais/menos — substitui o campo
// de texto numérico livre (ver achado do usuário 08/12/2026: "em
// todos os lugares a quantidade deve ter os botões de mais e menos
// para acrescentar e diminuir a quantidade"). Reaproveitado em
// ItemFormScreen.js (quantidade do cadastro) e ConferenciaScreen.js
// (quantidadeObservada).
import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { colors, radius, spacing, typography } from '../theme';

export default function SeletorQuantidade({ label, valor, onAlterar, min = 0, max = 9999 }) {
    const valorNumerico = Number.isInteger(valor) ? valor : Number.parseInt(valor, 10) || min;

    function alterar(delta) {
        const proximo = valorNumerico + delta;
        if (proximo < min || proximo > max) return;
        onAlterar(proximo);
    }

    const podeDiminuir = valorNumerico > min;
    const podeAumentar = valorNumerico < max;

    return (
        <View style={{ marginBottom: spacing.sm }}>
            {label && <Text style={styles.label}>{label}</Text>}
            <View style={styles.linha}>
                <Pressable
                    onPress={() => alterar(-1)}
                    disabled={!podeDiminuir}
                    style={({ pressed }) => [
                        styles.botao,
                        !podeDiminuir && styles.botaoDesabilitado,
                        pressed && podeDiminuir && styles.botaoPressionado,
                    ]}
                >
                    <Text style={[styles.simbolo, !podeDiminuir && styles.simboloDesabilitado]}>−</Text>
                </Pressable>

                <View style={styles.valorCaixa}>
                    <Text style={styles.valorTexto}>{valorNumerico}</Text>
                </View>

                <Pressable
                    onPress={() => alterar(1)}
                    disabled={!podeAumentar}
                    style={({ pressed }) => [
                        styles.botao,
                        !podeAumentar && styles.botaoDesabilitado,
                        pressed && podeAumentar && styles.botaoPressionado,
                    ]}
                >
                    <Text style={[styles.simbolo, !podeAumentar && styles.simboloDesabilitado]}>+</Text>
                </Pressable>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    label: { ...typography.label, marginBottom: spacing.xs },
    linha: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    botao: {
        width: 44,
        height: 44,
        borderRadius: radius.sm,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface,
        alignItems: 'center',
        justifyContent: 'center',
    },
    botaoPressionado: {
        backgroundColor: colors.accentLight,
        borderColor: colors.accent,
    },
    botaoDesabilitado: {
        opacity: 0.4,
    },
    simbolo: {
        fontSize: 22,
        fontWeight: '700',
        color: colors.primary,
        lineHeight: 24,
    },
    simboloDesabilitado: {
        color: colors.textMuted,
    },
    valorCaixa: {
        minWidth: 64,
        alignItems: 'center',
        justifyContent: 'center',
        marginHorizontal: spacing.sm,
    },
    valorTexto: {
        fontSize: 20,
        fontWeight: '700',
        color: colors.text,
    },
});
