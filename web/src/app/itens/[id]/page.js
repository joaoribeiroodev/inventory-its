'use client';

import React, { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import CapturaFoto from '../../../components/CapturaFoto';
import Modal from '../../../components/Modal';
import ProtectedRoute from '../../../components/ProtectedRoute';
import SeletorBusca from '../../../components/SeletorBusca';
import { useAuth } from '../../../contexts/AuthContext';
import { useToast } from '../../../contexts/ToastContext';
import { api } from '../../../services/api';

const ROTULOS_SITUACAO = {
    bom: 'Bom',
    ruim: 'Ruim',
};

// Mesmo enum Terminal do cadastro de usuário (ver backend/prisma/schema.prisma)
const ROTULOS_TERMINAL = {
    sao_joaquim: 'São Joaquim',
    bom_despacho: 'Bom Despacho',
    ferry_boat: 'Ferry Boat',
};

export default function ItemDetalhePage() {
    return (
        <ProtectedRoute>
            <DetalheDoItem />
        </ProtectedRoute>
    );
}

function DetalheDoItem() {
    const { id } = useParams();
    const router = useRouter();
    const { usuario } = useAuth();
    const toast = useToast();
    const [item, setItem] = useState(null);
    const [eventos, setEventos] = useState([]);
    const [departamentos, setDepartamentos] = useState([]);
    const [editando, setEditando] = useState(false);
    const [descricao, setDescricao] = useState('');
    const [categoria, setCategoria] = useState('');
    const [observacoes, setObservacoes] = useState('');
    const [terminal, setTerminal] = useState('');
    const [quantidade, setQuantidade] = useState('1');
    const [excluindo, setExcluindo] = useState(false);
    const [enviandoFoto, setEnviandoFoto] = useState(false);
    // Camada extra de proteção pra foto de evidência: ampliar é só
    // visualização (abre um modal com a imagem grande); excluir passa
    // por uma confirmação de verdade, mostrando a própria foto, em vez
    // de deletar na hora do clique no X — ver FotoCard mais abaixo.
    const [fotoAmpliada, setFotoAmpliada] = useState(null);
    const [fotoParaExcluir, setFotoParaExcluir] = useState(null);
    const [excluindoFoto, setExcluindoFoto] = useState(false);

    const [editandoMovimentacao, setEditandoMovimentacao] = useState(false);
    const [departamentoSelecionado, setDepartamentoSelecionado] = useState('');
    const [localizacaoSelecionada, setLocalizacaoSelecionada] = useState('');
    const [situacaoSelecionada, setSituacaoSelecionada] = useState('bom');
    const [salvandoMovimentacao, setSalvandoMovimentacao] = useState(false);

    const podeEditar = true; // escopo de departamento já é checado no backend
    const podeExcluir = usuario?.papel === 'admin' || usuario?.papel === 'gerencia';
    // Histórico de movimentação é visível só de encarregado(a) pra
    // cima — mesma trava aplicada no backend (ver itens.routes.js);
    // aqui só evita a chamada à API (que voltaria 403) e esconde a
    // seção pra quem não pode ver.
    const podeVerHistorico = ['admin', 'gerencia', 'supervisor', 'encarregado'].includes(usuario?.papel);

    async function carregar() {
        const itemAtual = await api.buscarItem(id);
        const historico = podeVerHistorico ? await api.buscarHistoricoItem(id) : [];
        setItem(itemAtual);
        setEventos(historico);
        setDescricao(itemAtual.descricao);
        setCategoria(itemAtual.categoria ?? '');
        setObservacoes(itemAtual.observacoes ?? '');
        setTerminal(itemAtual.terminal ?? '');
        setQuantidade(String(itemAtual.quantidade ?? 1));
        setDepartamentoSelecionado(itemAtual.departamentoId ? String(itemAtual.departamentoId) : '');
        setLocalizacaoSelecionada(itemAtual.localizacaoFisica ?? '');
        setSituacaoSelecionada(itemAtual.situacaoAtual ?? 'bom');
    }

    useEffect(() => {
        // AuthContext carrega o usuário de forma assíncrona
        // (localStorage) — precisa re-rodar quando ele chegar, senão
        // "podeVerHistorico" fica calculado com usuario ainda null e a
        // seção de histórico não aparece nem pra quem tem acesso.
        carregar();
        api.listarDepartamentos().then(setDepartamentos).catch(() => {});
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id, usuario?.papel]);

    async function salvarEdicao() {
        try {
            await api.atualizarItem(id, {
                descricao,
                categoria: categoria || null,
                observacoes: observacoes.trim() || null,
                terminal: terminal || null,
                quantidade: Number.parseInt(quantidade, 10) || 1,
            });
            setEditando(false);
            await carregar();
            toast.sucesso('Item atualizado com sucesso.');
        } catch (err) {
            toast.erro(`Não foi possível salvar as alterações: ${err.message}`);
        }
    }

    async function excluirItem() {
        const confirmou = window.confirm(
            `Excluir o item "${item.descricao}"? Isso apaga também todo o histórico de movimentação e as fotos dele. Essa ação não pode ser desfeita.`
        );
        if (!confirmou) return;

        setExcluindo(true);
        try {
            await api.excluirItem(id);
            toast.sucesso('Item excluído com sucesso.');
            router.push('/itens');
        } catch (err) {
            toast.erro(`Não foi possível excluir o item: ${err.message}`);
            setExcluindo(false);
        }
    }

    async function salvarMovimentacao() {
        setSalvandoMovimentacao(true);
        try {
            await api.registrarMovimentacao(id, {
                departamentoNovoId: departamentoSelecionado || null,
                situacaoNova: situacaoSelecionada,
                localizacaoNova: localizacaoSelecionada,
            });
            setEditandoMovimentacao(false);
            await carregar();
            toast.sucesso('Movimentação registrada com sucesso.');
        } catch (err) {
            toast.erro(`Não foi possível registrar a movimentação: ${err.message}`);
        } finally {
            setSalvandoMovimentacao(false);
        }
    }

    async function enviarArquivoFoto(arquivo) {
        if (!arquivo) return;

        setEnviandoFoto(true);
        try {
            await api.enviarFoto(id, arquivo, 'cadastro');
            await carregar();
            toast.sucesso('Foto adicionada com sucesso.');
        } catch (err) {
            toast.erro(`Não foi possível enviar a foto: ${err.message}`);
        } finally {
            setEnviandoFoto(false);
        }
    }

    function handleEnviarFoto(e) {
        const arquivo = e.target.files?.[0];
        e.target.value = ''; // permite escolher o mesmo arquivo de novo depois
        enviarArquivoFoto(arquivo);
    }

    // Só abre a confirmação — a exclusão de fato só acontece se a
    // pessoa confirmar no modal (ver confirmarExclusaoFoto), que mostra
    // a própria foto pra deixar claro o que está prestes a ser
    // apagado. Evita perder a única prova/evidência de um item por um
    // clique sem querer no X.
    function pedirExclusaoFoto(foto) {
        setFotoParaExcluir(foto);
    }

    async function confirmarExclusaoFoto() {
        if (!fotoParaExcluir) return;
        setExcluindoFoto(true);
        try {
            await api.excluirFoto(fotoParaExcluir.id);
            setFotoParaExcluir(null);
            await carregar();
            toast.sucesso('Foto excluída com sucesso.');
        } catch (err) {
            toast.erro(`Não foi possível excluir a foto: ${err.message}`);
        } finally {
            setExcluindoFoto(false);
        }
    }

    if (!item) return <div className="loading-shell">Carregando...</div>;

    const fotosCadastro = (item.fotos ?? []).filter((f) => f.tipo === 'cadastro');
    const fotosConfirmacao = (item.fotos ?? []).filter((f) => f.tipo === 'confirmacao');

    return (
        <div>
            <div className="page-header" style={{ marginTop: 4 }}>
                <div style={{ flex: 1, minWidth: 240 }}>
                    {editando ? (
                        <div className="card" style={{ maxWidth: 480 }}>
                            <div className="form-group">
                                <label className="form-label">Descrição</label>
                                <input className="form-control" value={descricao} onChange={(e) => setDescricao(e.target.value)} />
                            </div>
                            <div className="form-group">
                                <label className="form-label">Categoria</label>
                                <input className="form-control" value={categoria} onChange={(e) => setCategoria(e.target.value)} placeholder="Categoria" />
                            </div>
                            <div className="form-group">
                                <label className="form-label">Observações</label>
                                <textarea
                                    className="form-control"
                                    rows={3}
                                    value={observacoes}
                                    onChange={(e) => setObservacoes(e.target.value)}
                                    placeholder="Qualquer nota adicional sobre o item"
                                />
                            </div>
                            <div className="form-group">
                                <label className="form-label">Terminal</label>
                                <select className="form-control" value={terminal} onChange={(e) => setTerminal(e.target.value)}>
                                    <option value="">—</option>
                                    {Object.entries(ROTULOS_TERMINAL).map(([valor, rotulo]) => (
                                        <option key={valor} value={valor}>{rotulo}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="form-group">
                                <label className="form-label">Quantidade</label>
                                <input
                                    className="form-control"
                                    type="number"
                                    min="1"
                                    step="1"
                                    value={quantidade}
                                    onChange={(e) => setQuantidade(e.target.value)}
                                    style={{ maxWidth: 120 }}
                                />
                                <p className="form-hint">
                                    Unidades idênticas representadas por este registro. Movimentação e
                                    exclusão agem sobre todas de uma vez.
                                </p>
                            </div>
                            <div style={{ display: 'flex', gap: 8 }}>
                                <button className="btn btn-primary" onClick={salvarEdicao}>Salvar</button>
                                <button className="btn btn-secondary" onClick={() => setEditando(false)}>Cancelar</button>
                            </div>
                        </div>
                    ) : (
                        <>
                            <h1 style={{ marginTop: 4, marginBottom: 4 }}>
                                {item.descricao}
                                {item.quantidade > 1 && (
                                    <span className="badge" style={{ marginLeft: 8, verticalAlign: 'middle' }}>
                                        x{item.quantidade}
                                    </span>
                                )}
                            </h1>
                            {item.categoria && <p className="subtitle">{item.categoria}</p>}
                            {item.observacoes && (
                                <p className="form-hint" style={{ marginTop: 4, maxWidth: 560, whiteSpace: 'pre-wrap' }}>
                                    {item.observacoes}
                                </p>
                            )}
                            <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                                {podeEditar && (
                                    <button className="btn btn-secondary btn-sm" onClick={() => setEditando(true)}>
                                        Editar
                                    </button>
                                )}
                                {podeExcluir && (
                                    <button className="btn btn-danger btn-sm" onClick={excluirItem} disabled={excluindo}>
                                        {excluindo ? 'Excluindo...' : 'Excluir'}
                                    </button>
                                )}
                            </div>
                        </>
                    )}
                </div>
            </div>

            <div className="card info-list">
                {editandoMovimentacao ? (
                    <>
                        <div className="form-group">
                            <label className="form-label">Departamento</label>
                            <SeletorBusca
                                opcoes={departamentos}
                                valorId={departamentoSelecionado}
                                onSelecionar={setDepartamentoSelecionado}
                                placeholder="Buscar departamento..."
                            />
                            <p className="form-hint">
                                Mudar aqui transfere a posse do item: só quem tiver acesso ao
                                departamento novo vai conseguir vê-lo/operá-lo depois disso.
                            </p>
                        </div>
                        <div className="form-group">
                            <label className="form-label">Localização física</label>
                            <input
                                className="form-control"
                                value={localizacaoSelecionada}
                                onChange={(e) => setLocalizacaoSelecionada(e.target.value)}
                                placeholder="Ex: Bom Despacho — Sala CCO"
                            />
                        </div>
                        <div className="form-group">
                            <label className="form-label">Situação</label>
                            <select className="form-control" value={situacaoSelecionada} onChange={(e) => setSituacaoSelecionada(e.target.value)}>
                                {Object.entries(ROTULOS_SITUACAO).map(([valor, rotulo]) => (
                                    <option key={valor} value={valor}>{rotulo}</option>
                                ))}
                            </select>
                        </div>
                        <div style={{ display: 'flex', gap: 8 }}>
                            <button className="btn btn-primary" onClick={salvarMovimentacao} disabled={salvandoMovimentacao}>
                                {salvandoMovimentacao ? 'Salvando...' : 'Salvar'}
                            </button>
                            <button className="btn btn-secondary" onClick={() => setEditandoMovimentacao(false)} disabled={salvandoMovimentacao}>
                                Cancelar
                            </button>
                        </div>
                    </>
                ) : (
                    <>
                        <div className="info-row">
                            <div className="info-row-label">Departamento</div>
                            <div className="info-row-value">{item.departamento?.nome ?? '—'}</div>
                        </div>
                        <div className="info-row">
                            <div className="info-row-label">Terminal</div>
                            <div className="info-row-value">{ROTULOS_TERMINAL[item.terminal] ?? '—'}</div>
                        </div>
                        <div className="info-row">
                            <div className="info-row-label">Localização física</div>
                            <div className="info-row-value">{item.localizacaoFisica ?? '—'}</div>
                        </div>
                        <div className="info-row">
                            <div className="info-row-label">Situação</div>
                            <div className="info-row-value">
                                <span className={`badge badge-${item.situacaoAtual}`}>
                                    {ROTULOS_SITUACAO[item.situacaoAtual] ?? item.situacaoAtual}
                                </span>
                            </div>
                        </div>
                        <button className="btn btn-secondary btn-sm" style={{ marginTop: 12 }} onClick={() => setEditandoMovimentacao(true)}>
                            Alterar departamento / situação / localização
                        </button>
                    </>
                )}
            </div>

            <div className="section">
                <h2>Fotos</h2>
                <p className="subtitle">
                    Foto de cadastro: referência do item. Foto de confirmação: evidência registrada durante
                    uma auditoria de departamento.
                </p>
                <div className="fotos-grid" style={{ marginTop: 12 }}>
                    {fotosCadastro.map((f) => (
                        <FotoCard key={f.id} foto={f} urlBase={api.urlFoto} onAmpliar={setFotoAmpliada} onPedirExclusao={pedirExclusaoFoto} />
                    ))}
                    <label className="foto-upload-tile">
                        {enviandoFoto ? 'Enviando...' : '+ Adicionar foto'}
                        <input type="file" accept="image/*" capture="environment" onChange={handleEnviarFoto} disabled={enviandoFoto} hidden />
                    </label>
                </div>
                <CapturaFoto
                    onCapturar={enviarArquivoFoto}
                    disabled={enviandoFoto}
                    className="btn btn-secondary btn-sm"
                    rotulo="Tirar foto pela webcam"
                />
                <p className="form-hint" style={{ marginTop: 6 }}>
                    Em computadores, "+ Adicionar foto" só abre o seletor de arquivos — use "Tirar foto
                    pela webcam" para capturar direto da câmera.
                </p>

                {fotosConfirmacao.length > 0 && (
                    <>
                        <h2 style={{ marginTop: 24 }}>Fotos de confirmação (auditoria)</h2>
                        <div className="fotos-grid" style={{ marginTop: 12 }}>
                            {fotosConfirmacao.map((f) => (
                                <FotoCard key={f.id} foto={f} urlBase={api.urlFoto} onAmpliar={setFotoAmpliada} onPedirExclusao={pedirExclusaoFoto} />
                            ))}
                        </div>
                    </>
                )}
            </div>

            {podeVerHistorico && (
                <div className="section">
                    <h2>Histórico de movimentação</h2>
                    <div className="table-wrap" style={{ marginTop: 12 }}>
                        <table className="table-responsive-stack">
                            <thead>
                                <tr>
                                    <th>Data</th>
                                    <th>Departamento</th>
                                    <th>Localização</th>
                                    <th>Situação</th>
                                    <th>Usuário</th>
                                </tr>
                            </thead>
                            <tbody>
                                {eventos.map((ev) => (
                                    <tr key={ev.id}>
                                        <td data-label="Data">{new Date(ev.timestampEvento).toLocaleString('pt-BR')}</td>
                                        <td data-label="Departamento">{ev.departamentoNovo?.nome ?? '—'}</td>
                                        <td data-label="Localização">{ev.localizacaoNovaTexto ?? '—'}</td>
                                        <td data-label="Situação">{ev.situacaoNova ? (ROTULOS_SITUACAO[ev.situacaoNova] ?? ev.situacaoNova) : '—'}</td>
                                        <td data-label="Usuário">{ev.usuario?.nome}</td>
                                    </tr>
                                ))}
                                {eventos.length === 0 && (
                                    <tr>
                                        <td colSpan={5} className="table-empty">Nenhuma movimentação registrada ainda</td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            <Modal
                titulo="Visualizar foto"
                aberto={!!fotoAmpliada}
                onFechar={() => setFotoAmpliada(null)}
                className="modal-card-foto"
            >
                {fotoAmpliada && (
                    <img
                        src={api.urlFoto(fotoAmpliada.url)}
                        alt=""
                        style={{ width: '100%', maxHeight: '75vh', objectFit: 'contain', display: 'block', borderRadius: 8 }}
                    />
                )}
            </Modal>

            <Modal
                titulo="Excluir foto"
                aberto={!!fotoParaExcluir}
                onFechar={() => (excluindoFoto ? null : setFotoParaExcluir(null))}
            >
                {fotoParaExcluir && (
                    <>
                        <img
                            src={api.urlFoto(fotoParaExcluir.url)}
                            alt=""
                            style={{ width: '100%', maxHeight: 280, objectFit: 'contain', display: 'block', margin: '0 auto 16px', borderRadius: 8 }}
                        />
                        <p className="form-hint" style={{ marginBottom: 0 }}>
                            Tem certeza que quer excluir essa foto? Se for a única evidência desse item,
                            essa prova se perde — essa ação não pode ser desfeita.
                        </p>
                        <div className="modal-actions" style={{ justifyContent: 'flex-end' }}>
                            <button className="btn btn-secondary" onClick={() => setFotoParaExcluir(null)} disabled={excluindoFoto}>
                                Cancelar
                            </button>
                            <button className="btn btn-danger" onClick={confirmarExclusaoFoto} disabled={excluindoFoto}>
                                {excluindoFoto ? 'Excluindo...' : 'Excluir foto'}
                            </button>
                        </div>
                    </>
                )}
            </Modal>
        </div>
    );
}

function FotoCard({ foto, urlBase, onAmpliar, onPedirExclusao }) {
    return (
        <div className="foto-card">
            <button
                type="button"
                className="foto-card-ampliar"
                onClick={() => onAmpliar(foto)}
                aria-label="Ampliar foto"
            >
                <img src={urlBase(foto.url)} alt="" />
            </button>
            <button type="button" className="foto-card-excluir" onClick={() => onPedirExclusao(foto)} aria-label="Excluir foto">
                ×
            </button>
        </div>
    );
}
