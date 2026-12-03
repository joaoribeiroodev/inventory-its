'use client';

import React, { useEffect, useRef } from 'react';

// Modal genérico reaproveitável — substitui os formulários "soltos"
// no fim das páginas de Usuários/Setores por um diálogo de verdade.
// Fecha com Esc, clique fora, ou pelo botão de fechar.
export default function Modal({ titulo, aberto, onFechar, children, className = '' }) {
    // Só fecha no "clique fora" se o CLIQUE (mousedown + mouseup) começou
    // e terminou de verdade no overlay. Sem isso, selecionar um texto
    // dentro do modal e soltar o botão um pouco fora da borda (bem comum
    // ao tentar copiar algo) contava como clique no overlay e fechava o
    // modal no meio da seleção.
    const mousedownNoOverlay = useRef(false);

    useEffect(() => {
        if (!aberto) return;
        function handleKeyDown(e) {
            if (e.key === 'Escape') onFechar();
        }
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [aberto, onFechar]);

    if (!aberto) return null;

    function handleOverlayMouseDown(e) {
        mousedownNoOverlay.current = e.target === e.currentTarget;
    }

    function handleOverlayClick(e) {
        if (mousedownNoOverlay.current && e.target === e.currentTarget) {
            onFechar();
        }
        mousedownNoOverlay.current = false;
    }

    return (
        <div className="modal-overlay" onMouseDown={handleOverlayMouseDown} onClick={handleOverlayClick}>
            <div className={`modal-card${className ? ` ${className}` : ''}`} onClick={(e) => e.stopPropagation()}>
                <div className="modal-header">
                    <h2 style={{ margin: 0 }}>{titulo}</h2>
                    <button type="button" className="modal-close" onClick={onFechar} aria-label="Fechar">
                        ×
                    </button>
                </div>
                {children}
            </div>
        </div>
    );
}
