'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import CapturaFoto from '../../../components/CapturaFoto';
import ProtectedRoute from '../../../components/ProtectedRoute';
import SeletorBusca from '../../../components/SeletorBusca';
import { useAuth } from '../../../contexts/AuthContext';
import { useToast } from '../../../contexts/ToastContext';
import { api } from '../../../services/api';

// Mesmo enum Terminal do cadastro de usuário (ver backend/prisma/schema.prisma)
const ROTULOS_TERMINAL = {
    sao_joaquim: 'São Joaquim',
    bom_despacho: 'Bom Despacho',
    ferry_boat: 'Ferry Boat',
};

export default function NovoItemPage() {
    return (
        <ProtectedRoute>
            <FormularioNovoItem />
        </ProtectedRoute>
    );
}

function FormularioNovoItem() {
    const router = useRouter();
    const toast = useToast();
    const { usuario } = useAuth();

    const [descricao, setDescricao] = useState('');
    const [categoria, setCategoria] = useState('');
    const [observacoes, setObservacoes] = useState('');
    // Pré-preenchido com o terminal de onde o usuário logado foi
    // cadastrado — ele pode trocar se o item nascer em outro terminal.
    const [terminal, setTerminal] = useState(usuario?.terminal ?? 'sao_joaquim');
    const [localizacaoFisica, setLocalizacaoFisica] = useState('');
    const [departamentos, setDepartamentos] = useState([]);
    const [departamentoId, setDepartamentoId] = useState('');
    const [situacaoInicial, setSituacaoInicial] = useState('bom');
    const [quantidade, setQuantidade] = useState('1');
    const [foto, setFoto] = useState(null);
    const [previewFoto, setPreviewFoto] = useState(null);
    const [erro, setErro] = useState(null);
    const [salvando, setSalvando] = useState(false);
    const fileInputRef = useRef(null);

    useEffect(() => {
        // AuthContext carrega o usuário de forma assíncrona (localStorage);
        // assim que ele estiver disponível, pré-preenche o terminal com o
        // dele, caso o campo ainda esteja no valor padrão inicial.
        if (usuario?.terminal) setTerminal(usuario.terminal);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [usuario]);

    useEffect(() => {
        api.listarDepartamentos().then((lista) => {
            setDepartamentos(lista);
            // Se a pessoa só tem acesso a um departamento, não faz
            // sentido obrigar a escolher — já vem pré-selecionado.
            if (lista.length === 1) setDepartamentoId(String(lista[0].id));
        }).catch(() => {});
    }, []);

    function definirFoto(arquivo) {
        setPreviewFoto((atual) => {
            if (atual) URL.revokeObjectURL(atual);
            return arquivo ? URL.createObjectURL(arquivo) : null;
        });
        setFoto(arquivo);
    }

    function handleFotoChange(e) {
        definirFoto(e.target.files?.[0] ?? null);
    }

    function removerFoto() {
        definirFoto(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
    }

    async function handleSubmit(e) {
        e.preventDefault();
        setErro(null);

        if (!departamentoId) {
            setErro('Selecione um departamento');
            return;
        }

        setSalvando(true);
        try {
            const item = await api.criarItem({
                descricao,
                categoria: categoria || null,
                observacoes: observacoes.trim() || null,
                departamentoId,
                terminal: terminal || null,
                localizacaoFisica: localizacaoFisica.trim() || null,
                situacaoInicial,
                quantidade: Number.parseInt(quantidade, 10) || 1,
            });

            if (foto) {
                try {
                    await api.enviarFoto(item.id, foto, 'cadastro');
                } catch {
                    toast.aviso('Item cadastrado, mas não foi possível enviar a foto. Você pode adicionar depois na tela do item.');
                }
            }

            toast.sucesso('Item cadastrado com sucesso.');
            router.push(`/itens/${item.id}`);
        } catch (err) {
            setErro(err.message);
        } finally {
            setSalvando(false);
        }
    }

    return (
        <div>
            <div className="page-header">
                <div>
                    <h1>Novo item</h1>
                    <p className="subtitle">Cadastre um equipamento no inventário</p>
                </div>
            </div>

            <div className="card" style={{ maxWidth: 480 }}>
                <form onSubmit={handleSubmit}>
                    <div className="form-group">
                        <label className="form-label">Descrição</label>
                        <input
                            className="form-control"
                            value={descricao}
                            onChange={(e) => setDescricao(e.target.value)}
                            required
                        />
                    </div>

                    <div className="form-group">
                        <label className="form-label">Categoria (opcional)</label>
                        <input className="form-control" value={categoria} onChange={(e) => setCategoria(e.target.value)} />
                    </div>

                    <div className="form-group">
                        <label className="form-label">Departamento</label>
                        <SeletorBusca
                            opcoes={departamentos}
                            valorId={departamentoId}
                            onSelecionar={setDepartamentoId}
                            placeholder="Buscar departamento..."
                        />
                        <p className="form-hint">
                            É o departamento <strong>dono</strong> deste item — quem tem acesso para
                            vê-lo e operá-lo, de acordo com o papel de cada usuário. Só aparecem aqui
                            os departamentos aos quais você tem acesso.
                        </p>
                    </div>

                    <div className="form-group">
                        <label className="form-label">Terminal</label>
                        <select className="form-control" value={terminal} onChange={(e) => setTerminal(e.target.value)}>
                            {Object.entries(ROTULOS_TERMINAL).map(([valor, rotulo]) => (
                                <option key={valor} value={valor}>{rotulo}</option>
                            ))}
                        </select>
                        <p className="form-hint">Já vem com o terminal do seu usuário — troque se o item nascer em outro.</p>
                    </div>

                    <div className="form-group">
                        <label className="form-label">Localização física (opcional)</label>
                        <input
                            className="form-control"
                            value={localizacaoFisica}
                            onChange={(e) => setLocalizacaoFisica(e.target.value)}
                            placeholder="Ex: Bom Despacho — Sala CCO"
                        />
                        <p className="form-hint">Texto livre — não precisa ser uma lista fechada de setores.</p>
                    </div>

                    <div className="form-group">
                        <label className="form-label">Observações (opcional)</label>
                        <textarea
                            className="form-control"
                            rows={3}
                            value={observacoes}
                            onChange={(e) => setObservacoes(e.target.value)}
                            placeholder="Qualquer nota adicional sobre o item"
                        />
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
                            Quando você tem várias unidades idênticas (ex: 20 cadeiras iguais), cadastre
                            um único item com essa quantidade em vez de repetir o cadastro. Movimentação
                            e exclusão passam a agir sobre todas as unidades de uma vez.
                        </p>
                    </div>

                    <div className="form-group">
                        <label className="form-label">Situação</label>
                        <select className="form-control" value={situacaoInicial} onChange={(e) => setSituacaoInicial(e.target.value)}>
                            <option value="bom">Bom</option>
                            <option value="ruim">Ruim</option>
                        </select>
                    </div>

                    <div className="form-group">
                        <label className="form-label">Foto de cadastro (opcional)</label>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                            <input ref={fileInputRef} className="form-control" style={{ flex: '1 1 200px' }} type="file" accept="image/*" capture="environment" onChange={handleFotoChange} />
                            <CapturaFoto onCapturar={definirFoto} />
                        </div>
                        <p className="form-hint">
                            Referência visual do item — substitui a etiqueta de patrimônio como forma de
                            identificar o equipamento. Pode ser adicionada depois também. Em computadores,
                            use "Tirar foto" para acessar a webcam direto — o seletor de arquivo ao lado não
                            abre a câmera fora de celulares.
                        </p>
                        {previewFoto && (
                            <div className="foto-card" style={{ marginTop: 8, width: 160 }}>
                                <img src={previewFoto} alt="Pré-visualização" />
                                <button type="button" className="foto-card-excluir" onClick={removerFoto} aria-label="Remover foto">
                                    ×
                                </button>
                            </div>
                        )}
                    </div>

                    {erro && <p className="form-error">{erro}</p>}

                    <button className="btn btn-accent" style={{ marginTop: 8 }} disabled={salvando}>
                        {salvando ? 'Salvando...' : 'Salvar item'}
                    </button>
                </form>
            </div>
        </div>
    );
}
