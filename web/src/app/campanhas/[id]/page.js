'use client';

// Detalhe de uma campanha de inventário (Fase 3 — ver
// docs/construcao_app_mobile.md §10 e campanhas/page.js pra lista).
import React, { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import ProtectedRoute from '../../../components/ProtectedRoute';
import { useAuth } from '../../../contexts/AuthContext';
import { useToast } from '../../../contexts/ToastContext';
import { api } from '../../../services/api';
import { BarraProgresso } from '../page';

const PAPEIS_GESTAO = ['admin', 'gerencia', 'supervisor'];

const ROTULOS_STATUS_ITEM = {
    pendente: { texto: 'Pendente', classe: 'badge-neutro' },
    conferido: { texto: 'Conferido', classe: 'badge-bom' },
    divergente: { texto: 'Divergente', classe: 'badge-aviso' },
    ausente: { texto: 'Ausente', classe: 'badge-ruim' },
};

export default function CampanhaDetalhePage() {
    return (
        <ProtectedRoute>
            <DetalheCampanha />
        </ProtectedRoute>
    );
}

function DetalheCampanha() {
    const { id } = useParams();
    const router = useRouter();
    const { usuario } = useAuth();
    const toast = useToast();
    const [campanha, setCampanha] = useState(null);
    const [carregando, setCarregando] = useState(true);
    const [processando, setProcessando] = useState(null);

    async function carregar() {
        setCarregando(true);
        try {
            setCampanha(await api.buscarCampanha(id));
        } catch (err) {
            toast.erro(`Não foi possível carregar a campanha: ${err.message}`);
        } finally {
            setCarregando(false);
        }
    }

    useEffect(() => { carregar(); }, [id]);

    const podeGerir = PAPEIS_GESTAO.includes(usuario?.papel);

    async function handleExportar() {
        try {
            await api.baixarXlsxCampanha(id);
        } catch (err) {
            toast.erro(err.message);
        }
    }

    async function handleFechar() {
        const confirmou = window.confirm(
            'Fechar esta campanha? O resultado atual é congelado — itens ainda pendentes ficam registrados como não conferidos, e nenhuma nova conferência poderá ser vinculada a ela depois disso.'
        );
        if (!confirmou) return;
        setProcessando('fechar');
        try {
            await api.fecharCampanha(id);
            await carregar();
            toast.sucesso('Campanha fechada.');
        } catch (err) {
            toast.erro(`Não foi possível fechar a campanha: ${err.message}`);
        } finally {
            setProcessando(null);
        }
    }

    async function handleReabrir(itemId) {
        setProcessando(`reabrir-${itemId}`);
        try {
            await api.reabrirItemCampanha(id, itemId);
            await carregar();
            toast.sucesso('Item reaberto — pode ser conferido de novo no app.');
        } catch (err) {
            toast.erro(`Não foi possível reabrir o item: ${err.message}`);
        } finally {
            setProcessando(null);
        }
    }

    if (carregando) return <div className="loading-shell">Carregando...</div>;
    if (!campanha) return null;

    return (
        <div>
            <div className="page-header">
                <div>
                    <button className="btn btn-secondary btn-sm" onClick={() => router.push('/campanhas')} style={{ marginBottom: 12 }}>
                        ← Campanhas
                    </button>
                    <h1>{campanha.titulo}</h1>
                    <p className="subtitle">{campanha.departamento.nome} — equipe: {campanha.equipe.map((e) => e.nome).join(', ')}</p>
                </div>
                <div className="page-header-actions">
                    <button className="btn btn-secondary" onClick={handleExportar}>
                        Exportar relatório (xlsx)
                    </button>
                    {podeGerir && campanha.status === 'aberta' && (
                        <button className="btn btn-danger" onClick={handleFechar} disabled={processando === 'fechar'}>
                            {processando === 'fechar' ? 'Fechando...' : 'Fechar campanha'}
                        </button>
                    )}
                </div>
            </div>

            <div style={{ marginBottom: 20 }}>
                <BarraProgresso progresso={campanha.progresso} />
            </div>

            <div className="table-wrap">
                <table className="table-responsive-stack">
                    <thead>
                        <tr>
                            <th>Item</th>
                            <th>Status</th>
                            <th>Última conferência</th>
                            {podeGerir && <th></th>}
                        </tr>
                    </thead>
                    <tbody>
                        {campanha.itens.map((item) => {
                            const rotulo = ROTULOS_STATUS_ITEM[item.status];
                            return (
                                <tr key={item.itemId}>
                                    <td data-label="Item" style={{ fontWeight: 600 }}>
                                        {item.descricao}
                                        {item.localizacaoFisica && <div style={{ fontSize: 12, color: 'var(--color-text-muted, #777)' }}>{item.localizacaoFisica}</div>}
                                    </td>
                                    <td data-label="Status">
                                        <span className={`badge ${rotulo.classe}`}>{rotulo.texto}</span>
                                    </td>
                                    <td data-label="Última conferência">
                                        {item.conferencia ? (
                                            <>
                                                {new Date(item.conferencia.timestampEvento).toLocaleString('pt-BR')}
                                                {item.conferencia.observacao && <div style={{ fontSize: 12 }}>{item.conferencia.observacao}</div>}
                                            </>
                                        ) : '—'}
                                    </td>
                                    {podeGerir && (
                                        <td>
                                            {item.status !== 'pendente' && campanha.status === 'aberta' && (
                                                <button
                                                    className="btn btn-secondary btn-sm"
                                                    onClick={() => handleReabrir(item.itemId)}
                                                    disabled={processando === `reabrir-${item.itemId}`}
                                                >
                                                    {processando === `reabrir-${item.itemId}` ? 'Reabrindo...' : 'Reabrir'}
                                                </button>
                                            )}
                                        </td>
                                    )}
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        </div>
    );
}
