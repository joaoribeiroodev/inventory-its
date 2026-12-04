'use client';

// Auditoria de operações do app mobile (Fase 3 — cobre o critério de
// aceite "o web consegue consultar pendências, conflitos e auditoria
// de cada operação", §12 do doc). Lê a tabela operacoes_mobile, que
// já existe desde a Fase 1 como fonte de idempotência — ver
// operacoesMobile.controller.js no backend.
import React, { useEffect, useState } from 'react';
import ProtectedRoute from '../../components/ProtectedRoute';
import { useToast } from '../../contexts/ToastContext';
import { api } from '../../services/api';

const FILTROS = [
    { valor: '', rotulo: 'Todas' },
    { valor: 'conflict', rotulo: 'Conflitos' },
    { valor: 'rejected', rotulo: 'Rejeitadas' },
    { valor: 'applied', rotulo: 'Aplicadas' },
];

const ROTULOS_STATUS = {
    applied: { texto: 'Aplicada', classe: 'badge-bom' },
    already_applied: { texto: 'Já aplicada (reenvio)', classe: 'badge-neutro' },
    conflict: { texto: 'Conflito', classe: 'badge-aviso' },
    rejected: { texto: 'Rejeitada', classe: 'badge-ruim' },
};

export default function OperacoesMobilePage() {
    return (
        <ProtectedRoute papeis={['admin', 'gerencia', 'supervisor']}>
            <ListaDeOperacoes />
        </ProtectedRoute>
    );
}

function ListaDeOperacoes() {
    const toast = useToast();
    const [operacoes, setOperacoes] = useState([]);
    const [carregando, setCarregando] = useState(true);
    const [filtro, setFiltro] = useState('');

    async function carregar(statusAtual) {
        setCarregando(true);
        try {
            setOperacoes(await api.listarOperacoesMobile(statusAtual ? { status: statusAtual } : {}));
        } catch (err) {
            toast.erro(`Não foi possível carregar as operações: ${err.message}`);
        } finally {
            setCarregando(false);
        }
    }

    useEffect(() => { carregar(filtro); }, [filtro]);

    return (
        <div>
            <div className="page-header">
                <div>
                    <h1>Operações do app</h1>
                    <p className="subtitle">Histórico de sincronizações do app mobile — conflitos, rejeições e auditoria</p>
                </div>
            </div>

            <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
                {FILTROS.map((f) => (
                    <button
                        key={f.valor}
                        className={`btn btn-sm ${filtro === f.valor ? 'btn-primary' : 'btn-secondary'}`}
                        onClick={() => setFiltro(f.valor)}
                    >
                        {f.rotulo}
                    </button>
                ))}
            </div>

            {carregando ? (
                <div className="loading-shell">Carregando...</div>
            ) : (
                <div className="table-wrap">
                    <table className="table-responsive-stack">
                        <thead>
                            <tr>
                                <th>Quando</th>
                                <th>Tipo</th>
                                <th>Item</th>
                                <th>Usuário</th>
                                <th>Status</th>
                                <th>Motivo</th>
                            </tr>
                        </thead>
                        <tbody>
                            {operacoes.map((o) => {
                                const rotulo = ROTULOS_STATUS[o.status] ?? { texto: o.status, classe: 'badge-neutro' };
                                return (
                                    <tr key={o.operationId}>
                                        <td data-label="Quando">{new Date(o.criadoEm).toLocaleString('pt-BR')}</td>
                                        <td data-label="Tipo">{o.tipo}</td>
                                        <td data-label="Item">{o.item?.descricao ?? '—'}</td>
                                        <td data-label="Usuário">{o.usuario?.nome ?? '—'}</td>
                                        <td data-label="Status">
                                            <span className={`badge ${rotulo.classe}`}>{rotulo.texto}</span>
                                        </td>
                                        <td data-label="Motivo" style={{ fontSize: 13, color: 'var(--color-text-muted, #777)' }}>
                                            {o.motivo ?? '—'}
                                        </td>
                                    </tr>
                                );
                            })}
                            {operacoes.length === 0 && (
                                <tr>
                                    <td colSpan={6} className="table-empty">Nenhuma operação encontrada</td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}
