'use client';

import React, { useEffect, useState } from 'react';
import ProtectedRoute from '../../components/ProtectedRoute';
import Modal from '../../components/Modal';
import { useToast } from '../../contexts/ToastContext';
import { api } from '../../services/api';

const ROTULOS_PAPEL = {
    admin: 'Admin (TI)',
    gerencia: 'Gerência',
    supervisor: 'Supervisor(a)',
    encarregado: 'Encarregado(a)',
    operador: 'Operador(a)',
};

const ROTULOS_TERMINAL = {
    sao_joaquim: 'São Joaquim',
    bom_despacho: 'Bom Despacho',
    ferry_boat: 'Ferry Boat',
};

// Papéis que precisam de pelo menos um departamento atribuído — só
// admin tem visão global pelo papel (ver escopoAcesso.js no
// backend). Gerência mudou em 03/12/2026: deixou de ter visão
// global e passou a precisar de departamento(s) atribuído(s).
const PAPEIS_COM_DEPARTAMENTO = ['gerencia', 'supervisor', 'encarregado', 'operador'];

export default function UsuariosPage() {
    return (
        <ProtectedRoute papeis={['admin']}>
            <ListaDeUsuarios />
        </ProtectedRoute>
    );
}

function ListaDeUsuarios() {
    const toast = useToast();
    const [usuarios, setUsuarios] = useState([]);
    const [departamentos, setDepartamentos] = useState([]);
    const [carregando, setCarregando] = useState(true);

    const [modalCriar, setModalCriar] = useState(false);
    const [modalEditar, setModalEditar] = useState(null);
    const [modalSenha, setModalSenha] = useState(null);

    async function carregar() {
        setCarregando(true);
        try {
            const [listaUsuarios, listaDepartamentos] = await Promise.all([
                api.listarUsuarios(),
                api.listarDepartamentos(),
            ]);
            setUsuarios(listaUsuarios);
            setDepartamentos(listaDepartamentos);
        } catch (err) {
            toast.erro(`Não foi possível carregar os usuários: ${err.message}`);
        } finally {
            setCarregando(false);
        }
    }

    useEffect(() => {
        carregar();
    }, []);

    async function handleAlterarStatus(usuario) {
        const acao = usuario.ativo ? 'desativar' : 'ativar';
        const confirmou = window.confirm(`Tem certeza que quer ${acao} o usuário "${usuario.nome}"?`);
        if (!confirmou) return;

        try {
            await api.atualizarUsuario(usuario.id, { ativo: !usuario.ativo });
            await carregar();
            toast.sucesso(`Usuário "${usuario.nome}" ${usuario.ativo ? 'desativado' : 'ativado'} com sucesso.`);
        } catch (err) {
            toast.erro(`Não foi possível alterar o status do usuário: ${err.message}`);
        }
    }

    function departamentosDoUsuario(u) {
        if (!u.departamentos || u.departamentos.length === 0) return '—';
        return u.departamentos.map((d) => d.nome).join(', ');
    }

    return (
        <div>
            <div className="page-header">
                <div>
                    <h1>Usuários</h1>
                    <p className="subtitle">Contas com acesso ao painel e ao app</p>
                </div>
                <div className="page-header-actions">
                    <button className="btn btn-accent" onClick={() => setModalCriar(true)}>
                        + Novo usuário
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
                                <th>Nome</th>
                                <th>Usuário</th>
                                <th>Matrícula</th>
                                <th>Papel</th>
                                <th>Terminal</th>
                                <th>Departamento(s)</th>
                                <th>Status</th>
                                <th>Último login</th>
                                <th></th>
                            </tr>
                        </thead>
                        <tbody>
                            {usuarios.map((u) => (
                                <tr key={u.id}>
                                    <td data-label="Nome" style={{ fontWeight: 600 }}>{u.nome}</td>
                                    <td data-label="Usuário">{u.usuario ?? <span className="subtitle">não definido</span>}</td>
                                    <td data-label="Matrícula">{u.matricula ?? <span className="subtitle">—</span>}</td>
                                    <td data-label="Papel"><span className="badge badge-neutro">{ROTULOS_PAPEL[u.papel] ?? u.papel}</span></td>
                                    <td data-label="Terminal">{ROTULOS_TERMINAL[u.terminal] ?? u.terminal}</td>
                                    <td data-label="Departamento(s)">{departamentosDoUsuario(u)}</td>
                                    <td data-label="Status">
                                        <span className={`badge ${u.ativo ? 'badge-bom' : 'badge-ruim'}`}>
                                            {u.ativo ? 'Ativo' : 'Inativo'}
                                        </span>
                                    </td>
                                    <td data-label="Último login">
                                        {u.ultimoLoginEm ? new Date(u.ultimoLoginEm).toLocaleString('pt-BR') : <span className="subtitle">Nunca</span>}
                                    </td>
                                    <td>
                                        <div className="table-acoes-linha" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                                            <button className="btn btn-secondary btn-sm" onClick={() => setModalEditar(u)}>
                                                Editar
                                            </button>
                                            <button className="btn btn-secondary btn-sm" onClick={() => setModalSenha(u)}>
                                                Alterar senha
                                            </button>
                                            <button className="btn btn-secondary btn-sm" onClick={() => handleAlterarStatus(u)}>
                                                {u.ativo ? 'Desativar' : 'Ativar'}
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                            {usuarios.length === 0 && (
                                <tr>
                                    <td colSpan={9} className="table-empty">Nenhum usuário cadastrado</td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            )}

            <ModalNovoUsuario
                aberto={modalCriar}
                departamentos={departamentos}
                onFechar={() => setModalCriar(false)}
                onCriado={() => { setModalCriar(false); carregar(); toast.sucesso('Usuário cadastrado com sucesso.'); }}
            />
            <ModalEditarUsuario
                usuario={modalEditar}
                departamentos={departamentos}
                onFechar={() => setModalEditar(null)}
                onSalvo={() => { setModalEditar(null); carregar(); toast.sucesso('Usuário atualizado com sucesso.'); }}
            />
            <ModalAlterarSenha
                usuario={modalSenha}
                onFechar={() => setModalSenha(null)}
                onSalvo={() => { setModalSenha(null); toast.sucesso('Senha alterada com sucesso.'); }}
            />
        </div>
    );
}

// Checkboxes de departamento — só aparece/é obrigatório pra papéis
// que precisam (ver PAPEIS_COM_DEPARTAMENTO acima).
function SeletorDepartamentos({ departamentos, selecionados, onMudar }) {
    function alternar(id) {
        const idStr = String(id);
        onMudar(
            selecionados.includes(idStr)
                ? selecionados.filter((d) => d !== idStr)
                : [...selecionados, idStr]
        );
    }

    return (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {departamentos.map((d) => (
                <label
                    key={d.id}
                    className={`chip-checkbox${selecionados.includes(String(d.id)) ? ' selecionado' : ''}`}
                >
                    <input
                        type="checkbox"
                        checked={selecionados.includes(String(d.id))}
                        onChange={() => alternar(d.id)}
                        style={{ marginRight: 6 }}
                    />
                    {d.nome}
                </label>
            ))}
            {departamentos.length === 0 && (
                <p className="subtitle">Nenhum departamento cadastrado ainda.</p>
            )}
        </div>
    );
}

function ModalNovoUsuario({ aberto, departamentos, onFechar, onCriado }) {
    const [nome, setNome] = useState('');
    const [usuario, setUsuario] = useState('');
    const [matricula, setMatricula] = useState('');
    const [email, setEmail] = useState('');
    const [senha, setSenha] = useState('');
    const [papel, setPapel] = useState('operador');
    const [terminal, setTerminal] = useState('sao_joaquim');
    const [departamentoIds, setDepartamentoIds] = useState([]);
    const [erro, setErro] = useState(null);
    const [salvando, setSalvando] = useState(false);

    useEffect(() => {
        if (aberto) {
            setNome(''); setUsuario(''); setMatricula(''); setEmail(''); setSenha('');
            setPapel('operador'); setTerminal('sao_joaquim'); setDepartamentoIds([]); setErro(null);
        }
    }, [aberto]);

    async function handleSubmit(e) {
        e.preventDefault();
        setErro(null);

        if (PAPEIS_COM_DEPARTAMENTO.includes(papel) && departamentoIds.length === 0) {
            setErro('Esse papel precisa de pelo menos um departamento');
            return;
        }

        setSalvando(true);
        try {
            await api.criarUsuario({ nome, usuario, matricula, email, senha, papel, terminal, departamentoIds });
            onCriado();
        } catch (err) {
            setErro(err.message);
        } finally {
            setSalvando(false);
        }
    }

    return (
        <Modal titulo="Novo usuário" aberto={aberto} onFechar={onFechar}>
            <form onSubmit={handleSubmit}>
                <div className="form-group">
                    <label className="form-label">Nome</label>
                    <input className="form-control" value={nome} onChange={(e) => setNome(e.target.value)} required />
                </div>
                <div className="form-group">
                    <label className="form-label">Usuário (login)</label>
                    <input
                        className="form-control"
                        placeholder="Ex: joao.ribeiro"
                        value={usuario}
                        onChange={(e) => setUsuario(e.target.value)}
                        required
                    />
                    <p className="form-hint">Usado pra entrar no painel/app, como alternativa ao email.</p>
                </div>
                <div className="form-group">
                    <label className="form-label">Matrícula (opcional)</label>
                    <input
                        className="form-control"
                        placeholder="Ex: 00123"
                        value={matricula}
                        onChange={(e) => setMatricula(e.target.value)}
                    />
                    <p className="form-hint">Identificação interna do funcionário na empresa.</p>
                </div>
                <div className="form-group">
                    <label className="form-label">Email</label>
                    <input className="form-control" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
                </div>
                <div className="form-group">
                    <label className="form-label">Senha provisória</label>
                    <input className="form-control" type="password" value={senha} onChange={(e) => setSenha(e.target.value)} required />
                </div>
                <div className="form-group">
                    <label className="form-label">Terminal</label>
                    <select className="form-control" value={terminal} onChange={(e) => setTerminal(e.target.value)} required>
                        {Object.entries(ROTULOS_TERMINAL).map(([valor, rotulo]) => (
                            <option key={valor} value={valor}>{rotulo}</option>
                        ))}
                    </select>
                </div>
                <div className="form-group">
                    <label className="form-label">Papel</label>
                    <select className="form-control" value={papel} onChange={(e) => setPapel(e.target.value)}>
                        {Object.entries(ROTULOS_PAPEL).map(([valor, rotulo]) => (
                            <option key={valor} value={valor}>{rotulo}</option>
                        ))}
                    </select>
                </div>
                {PAPEIS_COM_DEPARTAMENTO.includes(papel) && (
                    <div className="form-group">
                        <label className="form-label">Departamento(s)</label>
                        <SeletorDepartamentos departamentos={departamentos} selecionados={departamentoIds} onMudar={setDepartamentoIds} />
                        <p className="form-hint">
                            Define o que esse usuário vai conseguir ver e operar no sistema — só os
                            itens dos departamentos marcados aqui. Supervisor(a) pode ter mais de um.
                        </p>
                    </div>
                )}
                {erro && <p className="form-error">{erro}</p>}
                <div className="modal-actions">
                    <button className="btn btn-accent" disabled={salvando}>
                        {salvando ? 'Criando...' : 'Criar usuário'}
                    </button>
                    <button type="button" className="btn btn-secondary" onClick={onFechar} disabled={salvando}>
                        Cancelar
                    </button>
                </div>
            </form>
        </Modal>
    );
}

function ModalEditarUsuario({ usuario, departamentos, onFechar, onSalvo }) {
    const [nome, setNome] = useState('');
    const [nomeDeUsuario, setNomeDeUsuario] = useState('');
    const [matricula, setMatricula] = useState('');
    const [email, setEmail] = useState('');
    const [papel, setPapel] = useState('operador');
    const [terminal, setTerminal] = useState('sao_joaquim');
    const [departamentoIds, setDepartamentoIds] = useState([]);
    const [erro, setErro] = useState(null);
    const [salvando, setSalvando] = useState(false);

    useEffect(() => {
        if (usuario) {
            setNome(usuario.nome);
            setNomeDeUsuario(usuario.usuario ?? '');
            setMatricula(usuario.matricula ?? '');
            setEmail(usuario.email ?? '');
            setPapel(usuario.papel);
            setTerminal(usuario.terminal ?? 'sao_joaquim');
            setDepartamentoIds((usuario.departamentos ?? []).map((d) => String(d.id)));
            setErro(null);
        }
    }, [usuario]);

    async function handleSubmit(e) {
        e.preventDefault();
        setErro(null);

        if (PAPEIS_COM_DEPARTAMENTO.includes(papel) && departamentoIds.length === 0) {
            setErro('Esse papel precisa de pelo menos um departamento');
            return;
        }

        setSalvando(true);
        try {
            await api.atualizarUsuario(usuario.id, { nome, usuario: nomeDeUsuario, matricula, email, papel, terminal, departamentoIds });
            onSalvo();
        } catch (err) {
            setErro(err.message);
        } finally {
            setSalvando(false);
        }
    }

    return (
        <Modal titulo="Editar usuário" aberto={!!usuario} onFechar={onFechar}>
            <form onSubmit={handleSubmit}>
                <div className="form-group">
                    <label className="form-label">Nome</label>
                    <input className="form-control" value={nome} onChange={(e) => setNome(e.target.value)} required />
                </div>
                <div className="form-group">
                    <label className="form-label">Usuário (login)</label>
                    <input
                        className="form-control"
                        placeholder="Ex: joao.ribeiro"
                        value={nomeDeUsuario}
                        onChange={(e) => setNomeDeUsuario(e.target.value)}
                        required
                    />
                </div>
                <div className="form-group">
                    <label className="form-label">Matrícula (opcional)</label>
                    <input
                        className="form-control"
                        placeholder="Ex: 00123"
                        value={matricula}
                        onChange={(e) => setMatricula(e.target.value)}
                    />
                </div>
                <div className="form-group">
                    <label className="form-label">Email</label>
                    <input className="form-control" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
                </div>
                <div className="form-group">
                    <label className="form-label">Terminal</label>
                    <select className="form-control" value={terminal} onChange={(e) => setTerminal(e.target.value)}>
                        {Object.entries(ROTULOS_TERMINAL).map(([valor, rotulo]) => (
                            <option key={valor} value={valor}>{rotulo}</option>
                        ))}
                    </select>
                </div>
                <div className="form-group">
                    <label className="form-label">Papel</label>
                    <select className="form-control" value={papel} onChange={(e) => setPapel(e.target.value)}>
                        {Object.entries(ROTULOS_PAPEL).map(([valor, rotulo]) => (
                            <option key={valor} value={valor}>{rotulo}</option>
                        ))}
                    </select>
                </div>
                {PAPEIS_COM_DEPARTAMENTO.includes(papel) && (
                    <div className="form-group">
                        <label className="form-label">Departamento(s)</label>
                        <SeletorDepartamentos departamentos={departamentos} selecionados={departamentoIds} onMudar={setDepartamentoIds} />
                        <p className="form-hint">
                            Define o que esse usuário vai conseguir ver e operar no sistema — só os
                            itens dos departamentos marcados aqui.
                        </p>
                    </div>
                )}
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

function ModalAlterarSenha({ usuario, onFechar, onSalvo }) {
    const [senha, setSenha] = useState('');
    const [confirmacao, setConfirmacao] = useState('');
    const [erro, setErro] = useState(null);
    const [salvando, setSalvando] = useState(false);

    useEffect(() => {
        if (usuario) {
            setSenha(''); setConfirmacao(''); setErro(null);
        }
    }, [usuario]);

    async function handleSubmit(e) {
        e.preventDefault();
        setErro(null);

        if (senha.length < 6) {
            setErro('A senha precisa ter pelo menos 6 caracteres');
            return;
        }
        if (senha !== confirmacao) {
            setErro('As senhas não conferem');
            return;
        }

        setSalvando(true);
        try {
            await api.alterarSenhaUsuario(usuario.id, senha);
            onSalvo();
        } catch (err) {
            setErro(err.message);
        } finally {
            setSalvando(false);
        }
    }

    return (
        <Modal titulo={`Alterar senha — ${usuario?.nome ?? ''}`} aberto={!!usuario} onFechar={onFechar}>
            <form onSubmit={handleSubmit}>
                <div className="form-group">
                    <label className="form-label">Nova senha</label>
                    <input className="form-control" type="password" value={senha} onChange={(e) => setSenha(e.target.value)} required />
                </div>
                <div className="form-group">
                    <label className="form-label">Confirmar nova senha</label>
                    <input className="form-control" type="password" value={confirmacao} onChange={(e) => setConfirmacao(e.target.value)} required />
                </div>
                {erro && <p className="form-error">{erro}</p>}
                <div className="modal-actions">
                    <button className="btn btn-primary" disabled={salvando}>
                        {salvando ? 'Salvando...' : 'Alterar senha'}
                    </button>
                    <button type="button" className="btn btn-secondary" onClick={onFechar} disabled={salvando}>
                        Cancelar
                    </button>
                </div>
            </form>
        </Modal>
    );
}
