'use client';

// Fase 3 do app mobile (ver docs/construcao_app_mobile.md §10/§11):
// campanha de inventário — criada aqui (departamento, período,
// equipe, exigência de foto, itens atribuídos), conferida no app
// mobile. Toda função autenticada pode CONSULTAR; criar/fechar é
// restrito a admin/gerencia/supervisor (ver campanhas.routes.js no
// backend, replicado aqui só pra esconder o botão — a validação de
// verdade é sempre no servidor).
import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import ProtectedRoute from '../../components/ProtectedRoute';
import Modal from '../../components/Modal';
import SeletorBusca from '../../components/SeletorBusca';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { api } from '../../services/api';

const PAPEIS_PODEM_CRIAR = ['admin', 'gerencia', 'supervisor'];

export default function CampanhasPage() {
    return (
        <ProtectedRoute>
            <ListaDeCampanhas />
        </ProtectedRoute>
    );
}

function formatarData(valor) {
    return new Date(valor).toLocaleDateString('pt-BR');
}

function ListaDeCampanhas() {
    const { usuario } = useAuth();
    const toast = useToast();
    const [campanhas, setCampanhas] = useState([]);
    const [carregando, setCarregando] = useState(true);
    const [modalCriar, setModalCriar] = useState(false);

    async function carregar() {
        setCarregando(true);
        try {
            setCampanhas(await api.listarCampanhas());
        } catch (err) {
            toast.erro(`Não foi possível carregar as campanhas: ${err.message}`);
        } finally {
            setCarregando(false);
        }
    }

    useEffect(() => { carregar(); }, []);

    const podeCriar = PAPEIS_PODEM_CRIAR.includes(usuario?.papel);

    return (
        <div>
            <div className="page-header">
                <div>
                    <h1>Campanhas de inventário</h1>
                    <p className="subtitle">Conferência programada por departamento, com prazo e equipe</p>
                </div>
                {podeCriar && (
                    <div className="page-header-actions">
                        <button className="btn btn-accent" onClick={() => setModalCriar(true)}>
                            + Nova campanha
                        </button>
                    </div>
                )}
            </div>

            {carregando ? (
                <div className="loading-shell">Carregando...</div>
            ) : (
                <div className="table-wrap">
                    <table className="table-responsive-stack">
                        <thead>
                            <tr>
                                <th>Campanha</th>
                                <th>Departamento</th>
                                <th>Período</th>
                                <th>Progresso</th>
                                <th>Status</th>
                                <th></th>
                            </tr>
                        </thead>
                        <tbody>
                            {campanhas.map((c) => (
                                <tr key={c.id}>
                                    <td data-label="Campanha" style={{ fontWeight: 600 }}>{c.titulo}</td>
                                    <td data-label="Departamento">{c.departamento.nome}</td>
                                    <td data-label="Período">{formatarData(c.periodoInicio)} – {formatarData(c.periodoFim)}</td>
                                    <td data-label="Progresso">
                                        <BarraProgresso progresso={c.progresso} />
                                    </td>
                                    <td data-label="Status">
                                        <span className={`badge ${c.status === 'aberta' ? 'badge-bom' : 'badge-neutro'}`}>
                                            {c.status === 'aberta' ? 'Aberta' : 'Fechada'}
                                        </span>
                                    </td>
                                    <td>
                                        <Link className="btn btn-secondary btn-sm" href={`/campanhas/${c.id}`}>
                                            Ver detalhe
                                        </Link>
                                    </td>
                                </tr>
                            ))}
                            {campanhas.length === 0 && (
                                <tr>
                                    <td colSpan={6} className="table-empty">Nenhuma campanha cadastrada</td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            )}

            <ModalNovaCampanha
                aberto={modalCriar}
                onFechar={() => setModalCriar(false)}
                onCriada={() => { setModalCriar(false); carregar(); toast.sucesso('Campanha criada com sucesso.'); }}
            />
        </div>
    );
}

export function BarraProgresso({ progresso }) {
    const total = progresso.totalItens || 1;
    const pct = (n) => Math.round((n / total) * 100);
    return (
        <div style={{ minWidth: 160 }}>
            <div style={{ display: 'flex', height: 8, borderRadius: 4, overflow: 'hidden', background: 'var(--color-border)' }}>
                <div style={{ width: `${pct(progresso.conferido)}%`, background: '#5FA82E' }} title={`${progresso.conferido} conferidos`} />
                <div style={{ width: `${pct(progresso.divergente)}%`, background: '#C98A1F' }} title={`${progresso.divergente} divergentes`} />
                <div style={{ width: `${pct(progresso.ausente)}%`, background: '#D64545' }} title={`${progresso.ausente} ausentes`} />
            </div>
            <span style={{ fontSize: 12, color: 'var(--color-text-muted, #777)' }}>
                {progresso.conferido + progresso.divergente + progresso.ausente}/{progresso.totalItens} resolvidos
            </span>
        </div>
    );
}

function ModalNovaCampanha({ aberto, onFechar, onCriada }) {
    const [departamentos, setDepartamentos] = useState([]);
    const [itensDoDepartamento, setItensDoDepartamento] = useState([]);
    const [equipeDisponivel, setEquipeDisponivel] = useState([]);

    const [departamentoId, setDepartamentoId] = useState('');
    const [titulo, setTitulo] = useState('');
    const [periodoInicio, setPeriodoInicio] = useState('');
    const [periodoFim, setPeriodoFim] = useState('');
    const [exigeFoto, setExigeFoto] = useState(true);
    const [itemIds, setItemIds] = useState(new Set());
    const [usuarioIds, setUsuarioIds] = useState(new Set());
    const [buscaItem, setBuscaItem] = useState('');
    const [erro, setErro] = useState(null);
    const [salvando, setSalvando] = useState(false);

    useEffect(() => {
        if (!aberto) return;
        setTitulo(''); setDepartamentoId(''); setPeriodoInicio(''); setPeriodoFim('');
        setExigeFoto(true); setItemIds(new Set()); setUsuarioIds(new Set()); setBuscaItem(''); setErro(null);
        api.listarDepartamentos().then(setDepartamentos).catch(() => {});
    }, [aberto]);

    useEffect(() => {
        if (!departamentoId) { setItensDoDepartamento([]); setEquipeDisponivel([]); return; }
        api.listarItens({ departamentoId }).then(setItensDoDepartamento).catch(() => {});
        api.listarEquipe().then(setEquipeDisponivel).catch(() => {});
    }, [departamentoId]);

    const itensFiltrados = useMemo(() => {
        const alvo = buscaItem.trim().toLowerCase();
        if (!alvo) return itensDoDepartamento;
        return itensDoDepartamento.filter((i) => i.descricao.toLowerCase().includes(alvo));
    }, [itensDoDepartamento, buscaItem]);

    function alternar(set, setFn, id) {
        const novo = new Set(set);
        if (novo.has(id)) novo.delete(id); else novo.add(id);
        setFn(novo);
    }

    async function handleSubmit(e) {
        e.preventDefault();
        setErro(null);
        if (itemIds.size === 0) { setErro('Selecione ao menos um item.'); return; }
        if (usuarioIds.size === 0) { setErro('Selecione ao menos uma pessoa para a equipe.'); return; }

        setSalvando(true);
        try {
            await api.criarCampanha({
                departamentoId,
                titulo,
                periodoInicio: new Date(periodoInicio).toISOString(),
                periodoFim: new Date(periodoFim).toISOString(),
                exigeFoto,
                itemIds: [...itemIds],
                usuarioIds: [...usuarioIds],
            });
            onCriada();
        } catch (err) {
            setErro(err.message);
        } finally {
            setSalvando(false);
        }
    }

    return (
        <Modal titulo="Nova campanha de inventário" aberto={aberto} onFechar={onFechar}>
            <form onSubmit={handleSubmit}>
                <div className="form-group">
                    <label className="form-label">Título</label>
                    <input className="form-control" value={titulo} onChange={(e) => setTitulo(e.target.value)} required autoFocus />
                </div>
                <div className="form-group">
                    <label className="form-label">Departamento</label>
                    <SeletorBusca
                        opcoes={departamentos}
                        valorId={departamentoId}
                        onSelecionar={setDepartamentoId}
                        placeholder="Buscar departamento..."
                    />
                </div>
                <div className="form-group" style={{ display: 'flex', gap: 12 }}>
                    <div style={{ flex: 1 }}>
                        <label className="form-label">Início</label>
                        <input type="date" className="form-control" value={periodoInicio} onChange={(e) => setPeriodoInicio(e.target.value)} required />
                    </div>
                    <div style={{ flex: 1 }}>
                        <label className="form-label">Fim</label>
                        <input type="date" className="form-control" value={periodoFim} onChange={(e) => setPeriodoFim(e.target.value)} required />
                    </div>
                </div>
                <div className="form-group">
                    <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <input type="checkbox" checked={exigeFoto} onChange={(e) => setExigeFoto(e.target.checked)} />
                        Exigir foto de confirmação (recomendado)
                    </label>
                </div>

                {departamentoId && (
                    <>
                        <div className="form-group">
                            <label className="form-label">Equipe ({usuarioIds.size} selecionado(s))</label>
                            <div style={{ maxHeight: 140, overflowY: 'auto', border: '1px solid var(--color-border)', borderRadius: 8, padding: 8 }}>
                                {equipeDisponivel.map((u) => (
                                    <label key={u.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0' }}>
                                        <input type="checkbox" checked={usuarioIds.has(u.id)} onChange={() => alternar(usuarioIds, setUsuarioIds, u.id)} />
                                        {u.nome}
                                    </label>
                                ))}
                                {equipeDisponivel.length === 0 && <span style={{ color: 'var(--color-text-muted, #777)' }}>Nenhum usuário disponível nesse departamento</span>}
                            </div>
                        </div>

                        <div className="form-group">
                            <label className="form-label">Itens ({itemIds.size} selecionado(s))</label>
                            <input
                                className="form-control"
                                placeholder="Filtrar por descrição..."
                                value={buscaItem}
                                onChange={(e) => setBuscaItem(e.target.value)}
                                style={{ marginBottom: 6 }}
                            />
                            <div style={{ maxHeight: 200, overflowY: 'auto', border: '1px solid var(--color-border)', borderRadius: 8, padding: 8 }}>
                                {itensFiltrados.map((i) => (
                                    <label key={i.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0' }}>
                                        <input type="checkbox" checked={itemIds.has(i.id)} onChange={() => alternar(itemIds, setItemIds, i.id)} />
                                        {i.descricao}
                                    </label>
                                ))}
                                {itensFiltrados.length === 0 && <span style={{ color: 'var(--color-text-muted, #777)' }}>Nenhum item encontrado</span>}
                            </div>
                        </div>
                    </>
                )}

                {erro && <p className="form-error">{erro}</p>}
                <div className="modal-actions">
                    <button className="btn btn-accent" disabled={salvando}>
                        {salvando ? 'Criando...' : 'Criar campanha'}
                    </button>
                    <button type="button" className="btn btn-secondary" onClick={onFechar} disabled={salvando}>
                        Cancelar
                    </button>
                </div>
            </form>
        </Modal>
    );
}
