'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '../contexts/AuthContext';

const ROTULOS_PAPEL = {
    admin: 'Admin',
    gerencia: 'Gerência',
    supervisor: 'Supervisor(a)',
    encarregado: 'Encarregado(a)',
    operador: 'Operador(a)',
};

// Ícones pequenos, desenhados à mão (sem depender de nenhuma
// biblioteca de ícones externa) — cada um recebe currentColor, então
// herda a cor do link que o envolve (inclusive no estado ativo).
const Icone = {
    itens: (p) => (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}>
            <path d="M21 8 12 3 3 8l9 5 9-5Z" />
            <path d="M3 8v8l9 5 9-5V8" />
            <path d="M12 13v8" />
        </svg>
    ),
    auditoria: (p) => (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}>
            <path d="M4 8h2l1.4-2.1A2 2 0 0 1 9 5h6a2 2 0 0 1 1.6.9L18 8h2a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" />
            <circle cx="12" cy="13" r="3.2" />
        </svg>
    ),
    departamentos: (p) => (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}>
            <rect x="3" y="3" width="7" height="7" rx="1" />
            <rect x="14" y="3" width="7" height="7" rx="1" />
            <rect x="3" y="14" width="7" height="7" rx="1" />
            <rect x="14" y="14" width="7" height="7" rx="1" />
        </svg>
    ),
    usuarios: (p) => (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}>
            <circle cx="9" cy="8" r="3.2" />
            <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
            <path d="M16 8.2a3 3 0 1 1 1.4 5.7" />
            <path d="M21 20c-.1-2.6-1.6-4.7-3.8-5.7" />
        </svg>
    ),
    logs: (p) => (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}>
            <path d="M3 12h4l2-7 4 14 2-7h6" />
        </svg>
    ),
    campanhas: (p) => (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}>
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d="M8 2v4M16 2v4M3 10h18" />
            <path d="m8.5 15 2 2 4-4" />
        </svg>
    ),
    dispositivos: (p) => (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}>
            <rect x="6" y="2" width="12" height="20" rx="2" />
            <path d="M11 18h2" />
        </svg>
    ),
    conflitos: (p) => (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}>
            <path d="M10.3 3.9 2.7 17.1a1.5 1.5 0 0 0 1.3 2.3h16a1.5 1.5 0 0 0 1.3-2.3L13.7 3.9a1.5 1.5 0 0 0-2.6 0Z" />
            <path d="M12 9v4M12 16.2v.1" />
        </svg>
    ),
    telemetria: (p) => (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}>
            <path d="M3 3v18h18" />
            <path d="M7 15l4-4 3 3 5-6" />
        </svg>
    ),
    sair: (p) => (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}>
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <path d="M16 17l5-5-5-5" />
            <path d="M21 12H9" />
        </svg>
    ),
    menu: (p) => (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" {...p}>
            <path d="M3 6h18M3 12h18M3 18h18" />
        </svg>
    ),
};

const LINKS_BASE = [
    { href: '/itens', label: 'Itens', icone: 'itens' },
    { href: '/auditoria', label: 'Auditoria', icone: 'auditoria' },
    // Fase 3 — ver docs/construcao_app_mobile.md §10. Toda função pode
    // consultar; criar/fechar/reabrir é restrito a admin/gerencia/
    // supervisor (ver campanhas.routes.js no backend, checado de novo
    // dentro da própria página).
    { href: '/campanhas', label: 'Campanhas', icone: 'campanhas' },
];

// Dispositivos/Operações mobile — gestão operacional (doc §8/§9),
// restrita a quem opera o dia a dia da sincronização mobile:
// admin/gerencia/supervisor (mesmo corte de campanhas.routes.js).
const PAPEIS_GESTAO = ['admin', 'gerencia', 'supervisor'];
const LINKS_GESTAO = [
    { href: '/dispositivos', label: 'Dispositivos', icone: 'dispositivos' },
    { href: '/operacoes-mobile', label: 'Operações do app', icone: 'conflitos' },
];

// Departamentos/Usuários/Monitoramento são configuração de sistema —
// só admin (TI) tem acesso, mesmo gerência (que a partir de
// 03/12/2026 passou a ser restrita aos departamentos atribuídos,
// igual supervisor) não entra aqui (ver seção 2.4 da proposta de
// reformulação).
const LINKS_ADMIN = [
    { href: '/departamentos', label: 'Departamentos', icone: 'departamentos' },
    { href: '/usuarios', label: 'Usuários', icone: 'usuarios' },
    { href: '/logs', label: 'Monitoramento', icone: 'logs' },
    { href: '/telemetria', label: 'Telemetria mobile', icone: 'telemetria' },
];

function iniciais(nome) {
    const partes = (nome ?? '').trim().split(/\s+/).filter(Boolean);
    if (partes.length === 0) return '?';
    if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
    return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase();
}

export default function Nav() {
    const { usuario, logout } = useAuth();
    const pathname = usePathname();
    const [gavetaAberta, setGavetaAberta] = useState(false);

    // Fecha a gaveta a cada troca de rota — sem isso, navegar por um
    // link deixava o painel aberto por cima da tela seguinte.
    useEffect(() => {
        setGavetaAberta(false);
    }, [pathname]);

    if (!usuario) return null;



    function isAtivo(href) {
        return pathname === href || pathname.startsWith(`${href}/`);
    }

    return (
        <>
            <header className="topbar">
                <button className="topbar-menu-btn" aria-label="Abrir menu" onClick={() => setGavetaAberta(true)}>
                    <Icone.menu />
                    <span>Inventário ITS</span>
                </button>
                <span className="topbar-user-badge" title={usuario.nome}>{iniciais(usuario.nome)}</span>
            </header>

            {gavetaAberta && <div className="sidebar-overlay" onClick={() => setGavetaAberta(false)} />}

            <aside className={`sidebar${gavetaAberta ? ' aberta' : ''}`}>
                <Link href="/itens" className="sidebar-brand">
                    <img src="/logo.png" alt="" />
                    <span className="sidebar-brand-text">
                        <span className="sidebar-brand-title">Inventário ITS</span>
                        <span className="sidebar-brand-subtitle">Internacional Travessias</span>
                    </span>
                </Link>

                <nav className="sidebar-links">
                    {LINKS_BASE.map((link) => {
                        const IconeLink = Icone[link.icone];
                        return (
                            <Link key={link.href} href={link.href} className={`sidebar-link${isAtivo(link.href) ? ' active' : ''}`}>
                                <IconeLink />
                                {link.label}
                            </Link>
                        );
                    })}

                    {PAPEIS_GESTAO.includes(usuario.papel) && (
                        <>
                            <span className="sidebar-section-label">Gestão</span>
                            {LINKS_GESTAO.map((link) => {
                                const IconeLink = Icone[link.icone];
                                return (
                                    <Link key={link.href} href={link.href} className={`sidebar-link${isAtivo(link.href) ? ' active' : ''}`}>
                                        <IconeLink />
                                        {link.label}
                                    </Link>
                                );
                            })}
                        </>
                    )}

                    {usuario.papel === 'admin' && (
                        <>
                            <span className="sidebar-section-label">Sistema</span>
                            {LINKS_ADMIN.map((link) => {
                                const IconeLink = Icone[link.icone];
                                return (
                                    <Link key={link.href} href={link.href} className={`sidebar-link${isAtivo(link.href) ? ' active' : ''}`}>
                                        <IconeLink />
                                        {link.label}
                                    </Link>
                                );
                            })}
                        </>
                    )}
                </nav>

                <div className="sidebar-footer">
                    <div className="sidebar-user">
                        <span className="sidebar-user-avatar">{iniciais(usuario.nome)}</span>
                        <span className="sidebar-user-info">
                            <span className="sidebar-user-name">{usuario.nome}</span>
                            <br />
                            <span className="sidebar-user-papel">{ROTULOS_PAPEL[usuario.papel] ?? usuario.papel}</span>
                        </span>
                    </div>
                    <button className="sidebar-logout" onClick={logout}>
                        <Icone.sair />
                        Sair
                    </button>
                </div>
            </aside>
        </>
    );
}
