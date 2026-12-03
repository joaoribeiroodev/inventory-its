'use client';

import React, { useEffect, useRef, useState } from 'react';
import Modal from './Modal';
import { useToast } from '../contexts/ToastContext';

function IconeCamera(p) {
    return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}>
            <path d="M4 7h3l1.5-2h7L17 7h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z" />
            <circle cx="12" cy="13" r="3.3" />
        </svg>
    );
}

// Botão que abre a câmera do dispositivo ao vivo (getUserMedia) e
// permite capturar uma foto na hora.
//
// O atributo `capture` do <input type="file"> só abre a câmera
// direto em navegadores mobile — em desktop (como no Chrome do
// Windows) ele apenas abre o seletor de arquivos comum, sem dar
// acesso nenhum à webcam. Este componente cobre esse caso: funciona
// em qualquer navegador com webcam, desktop ou mobile.
export default function CapturaFoto({ onCapturar, rotulo = 'Tirar foto', className = 'btn btn-secondary btn-sm', disabled = false }) {
    const [aberta, setAberta] = useState(false);
    const [carregando, setCarregando] = useState(false);
    const videoRef = useRef(null);
    const streamRef = useRef(null);
    const toast = useToast();

    function pararStream() {
        streamRef.current?.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
    }

    async function abrir() {
        if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
            toast.erro('Este navegador não oferece acesso à câmera.');
            return;
        }

        setAberta(true);
        setCarregando(true);
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: 'environment' },
                audio: false,
            });
            streamRef.current = stream;
            if (videoRef.current) {
                videoRef.current.srcObject = stream;
                await videoRef.current.play();
            }
        } catch (err) {
            setAberta(false);
            if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
                toast.erro('Permissão de câmera negada. Libere o acesso à câmera nas configurações do navegador para usar esta opção.');
            } else if (err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError') {
                toast.erro('Nenhuma câmera foi encontrada neste dispositivo.');
            } else {
                toast.erro('Não foi possível acessar a câmera.');
            }
        } finally {
            setCarregando(false);
        }
    }

    function fechar() {
        pararStream();
        setAberta(false);
    }

    function capturar() {
        const video = videoRef.current;
        if (!video || !video.videoWidth) return;

        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        canvas.getContext('2d').drawImage(video, 0, 0);
        canvas.toBlob(
            (blob) => {
                if (!blob) {
                    toast.erro('Não foi possível capturar a foto. Tente novamente.');
                    return;
                }
                const arquivo = new File([blob], `foto-${Date.now()}.jpg`, { type: 'image/jpeg' });
                onCapturar(arquivo);
                fechar();
            },
            'image/jpeg',
            0.9,
        );
    }

    // Garante que a webcam é liberada se o componente sair de tela
    // com a câmera ainda aberta (navegação, por exemplo).
    useEffect(() => () => pararStream(), []);

    return (
        <>
            <button type="button" className={className} onClick={abrir} disabled={disabled}>
                <IconeCamera style={{ marginRight: 6, verticalAlign: -2 }} />
                {rotulo}
            </button>

            <Modal titulo="Tirar foto" aberto={aberta} onFechar={fechar}>
                <div
                    style={{
                        borderRadius: 'var(--radius)',
                        overflow: 'hidden',
                        background: '#000',
                        position: 'relative',
                        aspectRatio: '4 / 3',
                    }}
                >
                    <video
                        ref={videoRef}
                        playsInline
                        muted
                        style={{ width: '100%', height: '100%', objectFit: 'cover', display: carregando ? 'none' : 'block' }}
                    />
                    {carregando && <p style={{ color: '#fff', textAlign: 'center', padding: '40px 0' }}>Abrindo câmera...</p>}
                </div>

                <div className="modal-actions">
                    <button type="button" className="btn btn-accent" onClick={capturar} disabled={carregando} style={{ flex: 1 }}>
                        Capturar
                    </button>
                    <button type="button" className="btn btn-secondary" onClick={fechar}>
                        Cancelar
                    </button>
                </div>
            </Modal>
        </>
    );
}
