'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import ProtectedRoute from '../../components/ProtectedRoute';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { api } from '../../services/api';

// Ícone de câmera — usado tanto como placeholder (item sem foto)
// quanto como fallback se a foto cadastrada não carregar (arquivo
// removido do disco, por exemplo; o registro no banco pode sobreviver
// mesmo que o arquivo suma).
function IconeCamera() {
    return (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 7h3l1.5-2h7L17 7h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z" />
            <circle cx="12" cy="13" r="3.3" />
        </svg>
    );
}

function MiniaturaFoto({ item }) {
    const [falhou, setFalhou] = useState(false);
    const fotos = item.fotos ?? [];
    const capa = fotos.find((f) => f.tipo === 'cadastro') ?? fotos[0];

    if (!capa || falhou) {
        return (
            <span className="foto-thumb foto-thumb-vazia" aria-hidden="true">
                <IconeCamera />
            </span>
        );
    }

    return (
        <span className="foto-thumb">
            <img src={api.urlFoto(capa.url)} alt="" loading="lazy" onError={() => setFalhou(true)} />
            {fotos.length > 1 && <span className="foto-thumb-contador">{fotos.length}</span>}
        </span>
    );
}

const ROTULOS_SITUACAO = {
    bom: 'Bom',
    ruim: 'Ruim',
};

export default function ItensPage() {
    return (
        <ProtectedRoute>
            <ListaDeItens />
        </ProtectedRoute>
    );
}

function ListaDeItens() {
    const { usuario } = useAuth();
    const toast = useToast();
    const [itens, setItens] = useState([]);
    const [departamentos, setDepartamentos] = useState([]);
    const [busca, setBusca] = useState('');
    const [departamentoId, setDepartamentoId] = useState('');
    const [situacao, setSituacao] = useState('');
    const [carregando, setCarregando] = useState(true);
    const [exportando, setExportando] = useState(false);
    const [selecionados, setSelecionados] = useState(new Set());
    const [excluindo, setExcluindo] = useState(false);

    // Qualquer papel operacional pode cadastrar (o escopo de
    // departamento já é checado no backend) — ver itens.routes.js.
    const podeCriar = true;
    const podeExcluir = usuario?.papel === 'admin' || usuario?.papel === 'gerencia';
    const temFiltroAtivo = !!(busca || departamentoId || situacao);

    function filtrosAtuais() {
        const filtros = {};
        if (busca.trim()) filtros.busca = busca.trim();
        if (departamentoId) filtros.departamentoId = departamentoId;
        if (situacao) filtros.situacao = situacao;
        return filtros;
    }

    async function carregar(filtros) {
        setCarregando(true);
        try {
            setItens(await api.listarItens(filtros));
            setSelecionados(new Set());
        } catch (err) {
            toast.erro(err.semConexao ? err.message : `Não foi possível carregar os itens: ${err.message}`);
        } finally {
            setCarregando(false);
        }
    }

    // Carrega a lista de departamentos uma vez, pro filtro — já vem
    // restrita ao que o usuário tem acesso (ver escopoAcesso.js).
    useEffect(() => {
        api.listarDepartamentos().then(setDepartamentos).catch(() => {});
    }, []);

    // Busca ao vivo: qualquer mudança nos filtros recarrega a lista
    // automaticamente, com um pequeno atraso pra não disparar uma
    // requisição a cada letra digitada.
    useEffect(() => {
        const timer = setTimeout(() => {
            carregar(filtrosAtuais());
        }, 300);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [busca, departamentoId, situacao]);

    function handleLimparFiltros() {
        setBusca('');
        setDepartamentoId('');
        setSituacao('');
    }

    function descricaoFiltro() {
        const partes = [];
        if (departamentoId) {
            const departamento = departamentos.find((d) => String(d.id) === String(departamentoId));
            if (departamento) partes.push(departamento.nome);
        }
        if (situacao) partes.push(ROTULOS_SITUACAO[situacao] ?? situacao);
        if (busca.trim()) partes.push(`"${busca.trim()}"`);
        return partes.join(' · ');
    }

    function slugify(texto) {
        return texto
            .normalize('NFD')
            .replace(/[̀-ͯ]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/(^-|-$)/g, '');
    }

    async function handleExportar() {
        setExportando(true);
        try {
            const descricao = descricaoFiltro();
            await api.baixarXlsxItens(filtrosAtuais(), descricao ? slugify(descricao) : '');
            toast.sucesso('Planilha exportada com sucesso.');
        } catch (err) {
            toast.erro(`Não foi possível exportar a planilha: ${err.message}`);
        } finally {
            setExportando(false);
        }
    }

    function alternarSelecao(id) {
        setSelecionados((atual) => {
            const novo = new Set(atual);
            if (novo.has(id)) novo.delete(id);
            else novo.add(id);
            return novo;
        });
    }

    function alternarSelecaoTodos() {
        setSelecionados((atual) =>
            atual.size === itens.length ? new Set() : new Set(itens.map((item) => item.id))
        );
    }

    async function handleExcluirSelecionados() {
        const confirmou = window.confirm(
            `Excluir ${selecionados.size} item(ns) selecionado(s)? Isso apaga também o histórico de movimentação e as fotos deles. Essa ação não pode ser desfeita.`
        );
        if (!confirmou) return;

        setExcluindo(true);
        try {
            const quantidade = selecionados.size;
            await api.excluirItensEmLote([...selecionados]);
            await carregar(filtrosAtuais());
            toast.sucesso(`${quantidade} item(ns) excluído(s) com sucesso.`);
        } catch (err) {
            toast.erro(`Não foi possível excluir os itens selecionados: ${err.message}`);
        } finally {
            setExcluindo(false);
        }
    }

    return (
        <div>
            <div className="page-header">
                <div>
                    <h1>Itens</h1>
                    <p className="subtitle">Equipamentos e itens cadastrados no inventário</p>
                </div>
                <div className="page-header-actions" style={{ alignItems: 'center' }}>
                    {temFiltroAtivo && (
                        <span className="subtitle" style={{ fontSize: 13 }}>
                            Exportando: {descricaoFiltro()}
                        </span>
                    )}
                    <button className="btn btn-secondary" onClick={handleExportar} disabled={exportando}>
                        {exportando ? 'Exportando...' : 'Exportar XLSX'}
                    </button>
                    {podeCriar && (
                        <Link href="/itens/novo" className="btn btn-accent">+ Novo item</Link>
                    )}
                </div>
            </div>

            {!carregando && itens.length > 0 && (
                <div className="stat-cards">
                    <div className="stat-card">
                        <span className="stat-card-icone">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M21 8 12 3 3 8l9 5 9-5Z" />
                                <path d="M3 8v8l9 5 9-5V8" />
                            </svg>
                        </span>
                        <span>
                            <div className="stat-card-valor">{itens.length}</div>
                            <div className="stat-card-rotulo">{temFiltroAtivo ? 'nesta busca' : 'itens cadastrados'}</div>
                        </span>
                    </div>
                    <div className="stat-card stat-bom">
                        <span className="stat-card-icone">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M20 6 9 17l-5-5" />
                            </svg>
                        </span>
                        <span>
                            <div className="stat-card-valor">{itens.filter((i) => i.situacaoAtual === 'bom').length}</div>
                            <div className="stat-card-rotulo">em bom estado</div>
                        </span>
                    </div>
                    <div className="stat-card stat-ruim">
                        <span className="stat-card-icone">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M12 9v4" />
                                <path d="M10.3 3.9 2.5 17a1.5 1.5 0 0 0 1.3 2.2h16.4a1.5 1.5 0 0 0 1.3-2.2L13.7 3.9a1.5 1.5 0 0 0-2.6 0Z" />
                                <path d="M12 16.2h.01" />
                            </svg>
                        </span>
                        <span>
                            <div className="stat-card-valor">{itens.filter((i) => i.situacaoAtual === 'ruim').length}</div>
                            <div className="stat-card-rotulo">em mau estado</div>
                        </span>
                    </div>
                </div>
            )}

            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 4 }}>
                <div className="form-group" style={{ flex: '1 1 260px', minWidth: 220, marginBottom: 0 }}>
                    <input
                        className="form-control"
                        placeholder="Buscar por descrição, categoria ou localização..."
                        value={busca}
                        onChange={(e) => setBusca(e.target.value)}
                    />
                </div>
                <div className="form-group" style={{ flex: '0 1 200px', minWidth: 170, marginBottom: 0 }}>
                    <select className="form-control" value={departamentoId} onChange={(e) => setDepartamentoId(e.target.value)}>
                        <option value="">Todos os departamentos</option>
                        {departamentos.map((d) => (
                            <option key={d.id} value={d.id}>{d.nome}</option>
                        ))}
                    </select>
                </div>
                <div className="form-group" style={{ flex: '0 1 160px', minWidth: 140, marginBottom: 0 }}>
                    <select className="form-control" value={situacao} onChange={(e) => setSituacao(e.target.value)}>
                        <option value="">Bom e ruim</option>
                        {Object.entries(ROTULOS_SITUACAO).map(([valor, rotulo]) => (
                            <option key={valor} value={valor}>{rotulo}</option>
                        ))}
                    </select>
                </div>
                {temFiltroAtivo && (
                    <button type="button" className="btn btn-secondary" onClick={handleLimparFiltros}>
                        Limpar filtros
                    </button>
                )}
            </div>

            {podeExcluir && selecionados.size > 0 && (
                <div
                    className="card"
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        marginBottom: 12,
                        padding: '10px 16px',
                    }}
                >
                    <span>{selecionados.size} item(ns) selecionado(s)</span>
                    <button className="btn btn-danger btn-sm" onClick={handleExcluirSelecionados} disabled={excluindo}>
                        {excluindo ? 'Excluindo...' : 'Excluir selecionados'}
                    </button>
                </div>
            )}

            {carregando ? (
                <div className="loading-shell">Carregando...</div>
            ) : (
                <div className="table-wrap">
                    <table className="table-responsive-stack">
                        <thead>
                            <tr>
                                {podeExcluir && (
                                    <th style={{ width: 32 }}>
                                        <input
                                            type="checkbox"
                                            checked={itens.length > 0 && selecionados.size === itens.length}
                                            onChange={alternarSelecaoTodos}
                                            aria-label="Selecionar todos"
                                        />
                                    </th>
                                )}
                                <th>Descrição</th>
                                <th>Departamento</th>
                                <th>Localização física</th>
                                <th>Situação</th>
                                <th>Fotos</th>
                            </tr>
                        </thead>
                        <tbody>
                            {itens.map((item) => (
                                <tr key={item.id}>
                                    {podeExcluir && (
                                        <td>
                                            <input
                                                type="checkbox"
                                                checked={selecionados.has(item.id)}
                                                onChange={() => alternarSelecao(item.id)}
                                                aria-label={`Selecionar item ${item.descricao}`}
                                            />
                                        </td>
                                    )}
                                    <td data-label="Descrição">
                                        <Link href={`/itens/${item.id}`} style={{ color: 'var(--color-primary)', fontWeight: 600, textDecoration: 'none' }}>
                                            {item.descricao}
                                        </Link>
                                        {item.quantidade > 1 && (
                                            <span className="badge" style={{ marginLeft: 6 }}>x{item.quantidade}</span>
                                        )}
                                        {item.categoria && <div className="subtitle" style={{ fontSize: 12 }}>{item.categoria}</div>}
                                    </td>
                                    <td data-label="Departamento">{item.departamento?.nome ?? '—'}</td>
                                    <td data-label="Localização física">{item.localizacaoFisica ?? '—'}</td>
                                    <td data-label="Situação">
                                        <span className={`badge badge-${item.situacaoAtual}`}>
                                            {ROTULOS_SITUACAO[item.situacaoAtual] ?? item.situacaoAtual}
                                        </span>
                                    </td>
                                    <td data-label="Fotos">
                                        <MiniaturaFoto item={item} />
                                    </td>
                                </tr>
                            ))}
                            {itens.length === 0 && (
                                <tr>
                                    <td colSpan={podeExcluir ? 6 : 5} className="table-empty">Nenhum item encontrado</td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}
