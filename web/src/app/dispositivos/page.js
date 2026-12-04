'use client';

// Dispositivos mobile (Fase 3, doc §8: "permitir revogação de
// dispositivo no web"). Um dispositivo é criado implicitamente pelo
// próprio app na primeira sincronização — esta tela só lista e
// revoga, nunca cria.
import React, { useEffect, useState } from 'react';
import ProtectedRoute from '../../components/ProtectedRoute';
import { useToast } from '../../contexts/ToastContext';
import { api } from '../../services/api';

export default function DispositivosPage() {
    return (
        <ProtectedRoute papeis={['admin', 'gerencia', 'supervisor']}>
            <ListaDeDispositivos />
        </ProtectedRoute>
    );
}

function ListaDeDispositivos() {
    const toast = useToast();
    const [dispositivos, setDispositivos] = useState([]);
    const [carregando, setCarregando] = useState(true);
    const [revogandoId, setRevogandoId] = useState(null);

    async function carregar() {
        setCarregando(true);
        try {
            setDispositivos(await api.listarDispositivos());
        } catch (err) {
            toast.erro(`Não foi possível carregar os dispositivos: ${err.message}`);
        } finally {
            setCarregando(false);
        }
    }

    useEffect(() => { carregar(); }, []);

    async function handleRevogar(dispositivo) {
        const confirmou = window.confirm(
            `Revogar o dispositivo de "${dispositivo.usuario.nome}"? A próxima sincronização nesse aparelho será bloqueada até a pessoa fazer login novamente em um dispositivo autorizado.`
        );
        if (!confirmou) return;

        setRevogandoId(dispositivo.id);
        try {
            await api.revogarDispositivo(dispositivo.id);
            await carregar();
            toast.sucesso('Dispositivo revogado.');
        } catch (err) {
            toast.erro(`Não foi possível revogar: ${err.message}`);
        } finally {
            setRevogandoId(null);
        }
    }

    return (
        <div>
            <div className="page-header">
                <div>
                    <h1>Dispositivos</h1>
                    <p className="subtitle">Aparelhos que já sincronizaram com o app mobile</p>
                </div>
            </div>

            {carregando ? (
                <div className="loading-shell">Carregando...</div>
            ) : (
                <div className="table-wrap">
                    <table className="table-responsive-stack">
                        <thead>
                            <tr>
                                <th>Usuário</th>
                                <th>Identificador</th>
                                <th>Última sincronização</th>
                                <th>Status</th>
                                <th></th>
                            </tr>
                        </thead>
                        <tbody>
                            {dispositivos.map((d) => (
                                <tr key={d.id}>
                                    <td data-label="Usuário" style={{ fontWeight: 600 }}>{d.usuario.nome}</td>
                                    <td data-label="Identificador" style={{ fontFamily: 'monospace', fontSize: 12 }}>{d.identificador}</td>
                                    <td data-label="Última sincronização">
                                        {d.ultimaSincronizacaoEm ? new Date(d.ultimaSincronizacaoEm).toLocaleString('pt-BR') : 'Nunca'}
                                    </td>
                                    <td data-label="Status">
                                        <span className={`badge ${d.revogadoEm ? 'badge-ruim' : 'badge-bom'}`}>
                                            {d.revogadoEm ? 'Revogado' : 'Ativo'}
                                        </span>
                                    </td>
                                    <td>
                                        {!d.revogadoEm && (
                                            <button
                                                className="btn btn-danger btn-sm"
                                                onClick={() => handleRevogar(d)}
                                                disabled={revogandoId === d.id}
                                            >
                                                {revogandoId === d.id ? 'Revogando...' : 'Revogar'}
                                            </button>
                                        )}
                                    </td>
                                </tr>
                            ))}
                            {dispositivos.length === 0 && (
                                <tr>
                                    <td colSpan={5} className="table-empty">Nenhum dispositivo sincronizou ainda</td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}
