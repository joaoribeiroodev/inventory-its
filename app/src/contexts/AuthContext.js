// Estado de autenticação. Carrega a sessão salva no SQLite ao
// abrir o app — importante para continuar logado mesmo offline
// (a decisão de arquitetura é: app continua operando mesmo com
// token expirado, sem sinal para revalidar).

import React, { createContext, useContext, useEffect, useState } from 'react';
import { api } from '../services/api';
import { getUsuarioAtual, salvarSessao, limparSessao } from '../database/queries';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
    const [usuario, setUsuario] = useState(null);
    const [carregando, setCarregando] = useState(true);

    useEffect(() => {
        (async () => {
            try {
                const salvo = await getUsuarioAtual();
                setUsuario(salvo);
            } catch (err) {
                // Achado 07/12/2026: sem esse try/catch, qualquer falha
                // ao ler o SQLite local no boot (ex: banco corrompido,
                // erro de migração) deixava "carregando" true pra
                // sempre — a tela de login nunca aparecia (spinner
                // infinito / tela em branco, sem nenhum erro visível
                // numa build de produção, onde promise rejection não
                // vira red screen). Loga e segue como deslogado em vez
                // de travar o app inteiro.
                console.warn('[AuthContext] falha ao carregar sessão salva — seguindo deslogado', err);
                setUsuario(null);
            } finally {
                setCarregando(false);
            }
        })();
    }, []);

    async function login(identificador, senha) {
        // Login em si EXIGE conexão — não há como validar credenciais
        // offline sem a senha estar salva em claro no aparelho.
        const resposta = await api.login(identificador, senha);
        await salvarSessao(resposta);
        setUsuario({
            nome: resposta.usuario.nome,
            papel: resposta.usuario.papel,
            terminal: resposta.usuario.terminal,
            departamentos: resposta.usuario.departamentos,
        });
    }

    async function logout() {
        await limparSessao();
        setUsuario(null);
    }

    return (
        <AuthContext.Provider value={{ usuario, carregando, login, logout }}>
            {children}
        </AuthContext.Provider>
    );
}

export function useAuth() {
    return useContext(AuthContext);
}
