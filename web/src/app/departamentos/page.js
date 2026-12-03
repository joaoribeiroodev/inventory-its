'use client';

import React, { useEffect, useState } from 'react';
import ProtectedRoute from '../../components/ProtectedRoute';
import Modal from '../../components/Modal';
import { useToast } from '../../contexts/ToastContext';
import { api } from '../../services/api';

// Reformulação 02/12/2026: Departamento substitui Setor como dono
// do controle de acesso (quem vê/opera o quê) — a localização física
// de um item agora é texto livre no próprio cadastro (ver
// itens/novo e itens/[id]). Criar/editar/excluir departamento é
// configuração de sistema — só admin (ver rota no backend).
export default function DepartamentosPage() {
    return (
        <ProtectedRoute papeis={['admin']}>
            <ListaDeDepartamentos />
        </ProtectedRoute>
    );
}

function ListaDeDepartamentos() {
    const toast = useToast();
    const [departamentos, setDepartamentos] = useState([]);
    const [carregando, setCarregando] = useState(true);

    const [modalCriar, setModalCriar] = useState(false);
    const [modalEditar, setModalEditar] = useState(null);
    const [excluindoId, setExcluindoId] = useState(null);

    async function carregar() {
        setCarregando(true);
        try {
            setDepartamentos(await api.listarDepartamentos());
        } catch (err) {
            toast.erro(`Não foi possível carregar os departamentos: ${err.message}`);
        } finally {
            setCarregando(false);
        }
    }

    useEffect(() => {
        carregar();
    }, []);

    async function handleExcluir(departamento) {
        const confirmou = window.confirm(
            `Excluir o departamento "${departamento.nome}"? Só é possível se não houver nenhum item cadastrado nele no momento. Essa ação não pode ser desfeita.`
        );
        if (!confirmou) return;

        setExcluindoId(departamento.id);
        try {
            await api.excluirDepartamento(departamento.id);
            await carregar();
            toast.sucesso(`Departamento "${departamento.nome}" excluído com sucesso.`);
        } catch (err) {
            toast.erro(`Não foi possível excluir o departamento: ${err.message}`);
        } finally {
            setExcluindoId(null);
        }
    }

    return (
        <div>
            <div className="page-header">
                <div>
                    <h1>Departamentos</h1>
                    <p className="subtitle">Controle de acesso por área — cada usuário vê/opera só os seus</p>
                </div>
                <div className="page-header-actions">
                    <button className="btn btn-accent" onClick={() => setModalCriar(true)}>
                        + Novo departamento
                    </button>
                </div>
            </div>

            {carregando ? (
                <div className="loading-shell">Carregando...</div>
            ) : (
                <div className="table-wrap">
                    <table className="table-responsive-stack">
                        <thead>
                            <tr>
                                <th>Departamento</th>
                                <th>Status</th>
                                <th></th>
                            </tr>
                        </thead>
                        <tbody>
                            {departamentos.map((d) => (
                                <tr key={d.id}>
                                    <td data-label="Departamento" style={{ fontWeight: 600 }}>{d.nome}</td>
                                    <td data-label="Status">
                                        <span className={`badge ${d.ativo ? 'badge-bom' : 'badge-neutro'}`}>
                                            {d.ativo ? 'Ativo' : 'Inativo'}
                                        </span>
                                    </td>
                                    <td>
                                        <div className="table-acoes-linha" style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                                            <button className="btn btn-secondary btn-sm" onClick={() => setModalEditar(d)}>
                                                Editar
                                            </button>
                                            <button
                                                className="btn btn-danger btn-sm"
                                                onClick={() => handleExcluir(d)}
                                                disabled={excluindoId === d.id}
                                            >
                                                {excluindoId === d.id ? 'Excluindo...' : 'Excluir'}
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                            {departamentos.length === 0 && (
                                <tr>
                                    <td colSpan={3} className="table-empty">Nenhum departamento cadastrado</td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            )}

            <ModalNovoDepartamento
                aberto={modalCriar}
                onFechar={() => setModalCriar(false)}
                onCriado={() => { setModalCriar(false); carregar(); toast.sucesso('Departamento cadastrado com sucesso.'); }}
            />
            <ModalEditarDepartamento
                departamento={modalEditar}
                onFechar={() => setModalEditar(null)}
                onSalvo={() => { setModalEditar(null); carregar(); toast.sucesso('Departamento atualizado com sucesso.'); }}
            />
        </div>
    );
}

function ModalNovoDepartamento({ aberto, onFechar, onCriado }) {
    const [nome, setNome] = useState('');
    const [erro, setErro] = useState(null);
    const [salvando, setSalvando] = useState(false);

    useEffect(() => {
        if (aberto) { setNome(''); setErro(null); }
    }, [aberto]);

    async function handleSubmit(e) {
        e.preventDefault();
        setErro(null);
        setSalvando(true);
        try {
            await api.criarDepartamento({ nome });
            onCriado();
        } catch (err) {
            setErro(err.message);
        } finally {
            setSalvando(false);
        }
    }

    return (
        <Modal titulo="Novo departamento" aberto={aberto} onFechar={onFechar}>
            <form onSubmit={handleSubmit}>
                <div className="form-group">
                    <label className="form-label">Nome</label>
                    <input
                        className="form-control"
                        value={nome}
                        onChange={(e) => setNome(e.target.value)}
                        placeholder="Ex: TI, Financeiro, CCO, Arrecadação..."
                        required
                        autoFocus
                    />
                </div>
                {erro && <p className="form-error">{erro}</p>}
                <div className="modal-actions">
                    <button className="btn btn-accent" disabled={salvando}>
                        {salvando ? 'Adicionando...' : 'Adicionar departamento'}
                    </button>
                    <button type="button" className="btn btn-secondary" onClick={onFechar} disabled={salvando}>
                        Cancelar
                    </button>
                </div>
            </form>
        </Modal>
    );
}

function ModalEditarDepartamento({ departamento, onFechar, onSalvo }) {
    const [nome, setNome] = useState('');
    const [ativo, setAtivo] = useState(true);
    const [erro, setErro] = useState(null);
    const [salvando, setSalvando] = useState(false);

    useEffect(() => {
        if (departamento) {
            setNome(departamento.nome);
            setAtivo(departamento.ativo);
            setErro(null);
        }
    }, [departamento]);

    async function handleSubmit(e) {
        e.preventDefault();
        setErro(null);
        setSalvando(true);
        try {
            await api.atualizarDepartamento(departamento.id, { nome, ativo });
            onSalvo();
        } catch (err) {
            setErro(err.message);
        } finally {
            setSalvando(false);
        }
    }

    return (
        <Modal titulo="Editar departamento" aberto={!!departamento} onFechar={onFechar}>
            <form onSubmit={handleSubmit}>
                <div className="form-group">
                    <label className="form-label">Nome</label>
                    <input className="form-control" value={nome} onChange={(e) => setNome(e.target.value)} required />
                </div>
                <div className="form-group">
                    <label className="form-label">Status</label>
                    <select className="form-control" value={ativo ? 'ativo' : 'inativo'} onChange={(e) => setAtivo(e.target.value === 'ativo')}>
                        <option value="ativo">Ativo</option>
                        <option value="inativo">Inativo</option>
                    </select>
                </div>
                {erro && <p className="form-error">{erro}</p>}
                <div className="modal-actions">
                    <button className="btn btn-primary" disabled={salvando}>
                        {salvando ? 'Salvando...' : 'Salvar'}
                    </button>
                    <button type="button" className="btn btn-secondary" onClick={onFechar} disabled={salvando}>
                        Cancelar
                    </button>
                </div>
            </form>
        </Modal>
    );
}
