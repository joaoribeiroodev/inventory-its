// Fase 3 (doc §8: "bloquear versões incompatíveis") — expõe pro app
// inteiro se o servidor já rejeitou alguma chamada por versão mínima
// (HTTP 426). Ver api.js#onVersaoDesatualizada: qualquer tela que
// fizer uma chamada rejeitada dispara isso uma vez só, globalmente.
import React, { createContext, useContext, useEffect, useState } from 'react';
import { onVersaoDesatualizada } from '../services/api';

const AtualizacaoContext = createContext({ versaoDesatualizada: false, versaoMinimaApp: null });

export function AtualizacaoProvider({ children }) {
    const [estado, setEstado] = useState({ versaoDesatualizada: false, versaoMinimaApp: null });

    useEffect(() => {
        const cancelar = onVersaoDesatualizada(({ versaoMinimaApp }) => {
            setEstado({ versaoDesatualizada: true, versaoMinimaApp: versaoMinimaApp ?? null });
        });
        return cancelar;
    }, []);

    return <AtualizacaoContext.Provider value={estado}>{children}</AtualizacaoContext.Provider>;
}

export function useAtualizacao() {
    return useContext(AtualizacaoContext);
}
