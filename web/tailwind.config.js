/** @type {import('tailwindcss').Config} */
module.exports = {
    content: ['./src/**/*.{js,jsx}'],
    corePlugins: {
        // O projeto já tem seu próprio design system em globals.css
        // (botões, cards, formulários, tabelas etc.) — o preflight do
        // Tailwind resetaria margens/tipografia que esse CSS já define
        // com cuidado. Usamos o Tailwind só pelas classes utilitárias
        // (flex, grid, espaçamento, breakpoints responsivos), não pelo
        // reset base nem por componentes prontos.
        preflight: false,
    },
    theme: {
        extend: {
            colors: {
                primary: {
                    DEFAULT: '#0b3b60',
                    dark: '#082a46',
                    light: '#14507f',
                },
                accent: {
                    DEFAULT: '#5fa82e',
                    light: '#7cc142',
                    bg: '#e8f5db',
                },
                ruim: {
                    DEFAULT: '#b5530a',
                    bg: '#fbeee0',
                },
            },
            fontFamily: {
                sans: ['var(--font-sans)'],
                display: ['var(--font-display)'],
            },
            borderRadius: {
                DEFAULT: '14px',
                lg: '20px',
            },
        },
    },
    plugins: [],
};
