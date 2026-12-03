'use client';

import React, { useEffect, useMemo, useState } from 'react';
import CapturaFoto from '../../components/CapturaFoto';
import ProtectedRoute from '../../components/ProtectedRoute';
import { useToast } from '../../contexts/ToastContext';
import { api } from '../../services/api';

// Modo Auditoria de Departamento (seção 6.1 da proposta de
// reformulação) — a conferência física de inventário. Sem bipagem,
// a confirmação de que um item foi visto é uma FOTO tirada na hora
// (ver fotos.controller.js no backend, tipo "confirmacao").
//
// Versão 1, com escopo deliberadamente reduzido: confirma item por
// item com foto, e ao final mostra quem foi confirmado nesta sessão
// e quem não foi. Não existe ainda um registro formal de "sessão de
// auditoria" no banco (isso é o relatório de divergência fechado
// oficialmente — ver seção 10 da proposta, ainda em aberto) — o que
// fica registrado de fato, permanentemente, são as próprias fotos de
// confirmação, uma por item, com data/hora/quem tirou.
export default function AuditoriaPage() {
    return (
        <ProtectedRoute>
            <ModoAuditoria />
        </ProtectedRoute>
    );
}

function ModoAuditoria() {
    const toast = useToast();
    const [departamentos, setDepartamentos] = useState([]);
    const [departamentoId, setDepartamentoId] = useState('');
    const [itens, setItens] = useState([]);
    const [busca, setBusca] = useState('');
    const [carregandoItens, setCarregandoItens] = useState(false);
    const [confirmadosNestaSessao, setConfirmadosNestaSessao] = useState(new Set());
    const [enviandoId, setEnviandoId] = useState(null);
    const [relatorioAberto, setRelatorioAberto] = useState(false);

    useEffect(() => {
        api.listarDepartamentos().then((lista) => {
            setDepartamentos(lista);
            if (lista.length === 1) setDepartamentoId(String(lista[0].id));
        }).catch(() => toast.erro('Não foi possível carregar os departamentos.'));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        if (!departamentoId) {
            setItens([]);
            return;
        }
        setCarregandoItens(true);
        setConfirmadosNestaSessao(new Set());
        api.listarItens({ departamentoId })
            .then(setItens)
            .catch(() => toast.erro('Não foi possível carregar os itens desse departamento.'))
            .finally(() => setCarregandoItens(false));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [departamentoId]);

    const itensFiltrados = useMemo(() => {
        const alvo = busca.trim().toLowerCase();
        if (!alvo) return itens;
        return itens.filter((i) =>
            i.descricao.toLowerCase().includes(alvo) ||
            (i.categoria ?? '').toLowerCase().includes(alvo) ||
            (i.localizacaoFisica ?? '').toLowerCase().includes(alvo)
        );
    }, [itens, busca]);

    async function handleConfirmarFoto(item, arquivo) {
        setEnviandoId(item.id);
        try {
            await api.enviarFoto(item.id, arquivo, 'confirmacao');
            setConfirmadosNestaSessao((atual) => new Set(atual).add(item.id));
            toast.sucesso(`"${item.descricao}" confirmado.`);
        } catch (err) {
            toast.erro(`Não foi possível registrar a confirmação: ${err.message}`);
        } finally {
            setEnviandoId(null);
        }
    }

    const departamentoAtual = departamentos.find((d) => String(d.id) === String(departamentoId));
    const naoConfirmados = itens.filter((i) => !confirmadosNestaSessao.has(i.id));

    return (
        <div>
            <div className="page-header">
                <div>
                    <h1>Auditoria de departamento</h1>
                    <p className="subtitle">Confira fisicamente os itens do departamento, um a um, com foto de confirmação</p>
                </div>
                {departamentoId && itens.length > 0 && (
                    <div className="page-header-actions">
                        <button className="btn btn-secondary" onClick={() => setRelatorioAberto(true)}>
                            Ver relatório ({confirmadosNestaSessao.size}/{itens.length})
                        </button>
                    </div>
                )}
            </div>

            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 20 }}>
                <div className="form-group" style={{ flex: '0 1 240px', minWidth: 200, marginBottom: 0 }}>
                    <label className="form-label">Departamento</label>
                    <select className="form-control" value={departamentoId} onChange={(e) => setDepartamentoId(e.target.value)}>
                        <option value="">Selecione...</option>
                        {departamentos.map((d) => (
                            <option key={d.id} value={d.id}>{d.nome}</option>
                        ))}
                    </select>
                </div>
                {departamentoId && (
                    <div className="form-group" style={{ flex: '1 1 260px', minWidth: 220, marginBottom: 0 }}>
                        <label className="form-label">Buscar item</label>
                        <input
                            className="form-control"
                            placeholder="Buscar por descrição, categoria ou localização..."
                            value={busca}
                            onChange={(e) => setBusca(e.target.value)}
                        />
                    </div>
                )}
            </div>

            {!departamentoId && (
                <div className="card" style={{ textAlign: 'center', padding: 40, color: 'var(--color-text-muted)' }}>
                    Selecione um departamento para começar a conferência.
                </div>
            )}

            {departamentoId && carregandoItens && <div className="loading-shell">Carregando itens...</div>}

            {departamentoId && !carregandoItens && (
                <div className="auditoria-grid">
                    {itensFiltrados.map((item) => {
                        const confirmado = confirmadosNestaSessao.has(item.id);
                        return (
                            <div key={item.id} className={`auditoria-card${confirmado ? ' confirmado' : ''}`}>
                                <div style={{ flex: 1 }}>
                                    <div style={{ fontWeight: 600 }}>{item.descricao}</div>
                                    {item.categoria && <div className="subtitle" style={{ fontSize: 12 }}>{item.categoria}</div>}
                                    {item.localizacaoFisica && <div className="subtitle" style={{ fontSize: 12 }}>{item.localizacaoFisica}</div>}
                                </div>
                                {confirmado ? (
                                    <span className="badge badge-bom">Confirmado</span>
                                ) : (
                                    <div className="auditoria-card-acoes">
                                        <CapturaFoto
                                            onCapturar={(arquivo) => handleConfirmarFoto(item, arquivo)}
                                            disabled={enviandoId === item.id}
                                            rotulo={enviandoId === item.id ? 'Enviando...' : 'Tirar foto'}
                                            className="btn btn-accent btn-sm"
                                        />
                                        <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                                            Enviar arquivo
                                            <input
                                                type="file"
                                                accept="image/*"
                                                hidden
                                                disabled={enviandoId === item.id}
                                                onChange={(e) => {
                                                    const arquivo = e.target.files?.[0];
                                                    e.target.value = '';
                                                    if (arquivo) handleConfirmarFoto(item, arquivo);
                                                }}
                                            />
                                        </label>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                    {itensFiltrados.length === 0 && (
                        <div className="card table-empty">Nenhum item encontrado nesse departamento.</div>
                    )}
                </div>
            )}

            {relatorioAberto && (
                <div className="modal-overlay" onClick={() => setRelatorioAberto(false)}>
                    <div className="modal-card" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-header">
                            <h2 style={{ margin: 0 }}>Relatório — {departamentoAtual?.nome}</h2>
                            <button type="button" className="modal-close" onClick={() => setRelatorioAberto(false)} aria-label="Fechar">×</button>
                        </div>
                        <p className="subtitle">
                            {confirmadosNestaSessao.size} confirmado(s) · {naoConfirmados.length} não confirmado(s) nesta sessão
                        </p>
                        {naoConfirmados.length > 0 && (
                            <>
                                <h3 style={{ fontSize: 14, marginTop: 12 }}>Não confirmados</h3>
                                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14 }}>
                                    {naoConfirmados.map((i) => <li key={i.id}>{i.descricao}</li>)}
                                </ul>
                            </>
                        )}
                        <p className="form-hint" style={{ marginTop: 12 }}>
                            Esta lista reflete só o que foi confirmado nesta sessão. Fechar essa auditoria formalmente
                            (com relatório de divergência persistido) ainda é uma funcionalidade em aberto na proposta.
                        </p>
                        <div className="modal-actions">
                            <button className="btn btn-primary" onClick={() => setRelatorioAberto(false)}>Fechar</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
