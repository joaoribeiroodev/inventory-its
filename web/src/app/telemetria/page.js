'use client';

// Telemetria mobile (Fase 3, doc §8: "telemetria sem dados sensíveis")
// — leitura agregada do que mobile.controller.js#operations grava a
// cada sincronização (ver TelemetriaMobile no schema). Só contadores
// e metadados técnicos — nunca item, usuário ou conteúdo de operação
// (isso já tem o log de eventos, com retenção/acesso diferentes).
import React, { useEffect, useState } from 'react';
import ProtectedRoute from '../../components/ProtectedRoute';
import { useToast } from '../../contexts/ToastContext';
import { api } from '../../services/api';

export default function TelemetriaPage() {
    return (
        <ProtectedRoute papeis={['admin']}>
            <PainelTelemetria />
        </ProtectedRoute>
    );
}

function CardMetrica({ titulo, valor }) {
    return (
        <div className="card" style={{ flex: '1 1 160px', textAlign: 'center' }}>
            <p className="subtitle" style={{ marginBottom: 4 }}>{titulo}</p>
            <p style={{ fontSize: 24, fontWeight: 700, margin: 0 }}>{valor}</p>
        </div>
    );
}

function PainelTelemetria() {
    const toast = useToast();
    const [dados, setDados] = useState(null);
    const [carregando, setCarregando] = useState(true);

    useEffect(() => {
        api.listarTelemetria()
            .then(setDados)
            .catch((err) => toast.erro(`Não foi possível carregar a telemetria: ${err.message}`))
            .finally(() => setCarregando(false));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    if (carregando) return <div className="loading-shell">Carregando...</div>;
    if (!dados) return null;

    const { resumo, registros } = dados;

    return (
        <div>
            <div className="page-header">
                <div>
                    <h1>Telemetria do app mobile</h1>
                    <p className="subtitle">
                        Contadores agregados de sincronização — sem dados sensíveis (itens, usuários ou
                        conteúdo de operações ficam só no log de eventos).
                    </p>
                </div>
            </div>

            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 20 }}>
                <CardMetrica titulo="Sincronizações (últimas)" valor={resumo.totalSincronizacoes} />
                <CardMetrica titulo="Operações enviadas" valor={resumo.totalOperacoes} />
                <CardMetrica titulo="Operações aplicadas" valor={resumo.totalAplicadas} />
                <CardMetrica titulo="Taxa de sucesso" valor={resumo.taxaSucesso !== null ? `${resumo.taxaSucesso}%` : '—'} />
                <CardMetrica titulo="Duração média" valor={`${resumo.duracaoMediaMs} ms`} />
            </div>

            {resumo.versoesEmUso.length > 0 && (
                <p className="form-hint" style={{ marginBottom: 20 }}>
                    Versões do app em uso: {resumo.versoesEmUso.join(', ')}
                </p>
            )}

            <div className="table-wrap">
                <table className="table-responsive-stack">
                    <thead>
                        <tr>
                            <th>Quando</th>
                            <th>Versão do app</th>
                            <th>Operações</th>
                            <th>Aplicadas</th>
                            <th>Conflitos</th>
                            <th>Rejeitadas</th>
                            <th>Duração</th>
                        </tr>
                    </thead>
                    <tbody>
                        {registros.map((r) => (
                            <tr key={r.id}>
                                <td data-label="Quando">{new Date(r.criadoEm).toLocaleString('pt-BR')}</td>
                                <td data-label="Versão do app">{r.appVersion ?? '—'}</td>
                                <td data-label="Operações">{r.totalOperacoes}</td>
                                <td data-label="Aplicadas">{r.aplicadas}</td>
                                <td data-label="Conflitos">{r.conflitos}</td>
                                <td data-label="Rejeitadas">{r.rejeitadas}</td>
                                <td data-label="Duração">{r.duracaoMs} ms</td>
                            </tr>
                        ))}
                        {registros.length === 0 && (
                            <tr>
                                <td colSpan={7} className="table-empty">Nenhuma sincronização registrada ainda</td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>
        </div>
    );
}
