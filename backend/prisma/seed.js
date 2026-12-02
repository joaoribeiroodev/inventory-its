// Cria o primeiro usuário admin, caso ainda não exista nenhum.
// Necessário porque o endpoint POST /usuarios já nasce restrito
// a quem tem papel admin — sem isso, ninguém consegue criar o
// primeiro usuário do sistema.
//
// Uso:
//   node prisma/seed.js
//
// As credenciais podem ser customizadas por variáveis de ambiente:
//   SEED_ADMIN_EMAIL, SEED_ADMIN_USUARIO, SEED_ADMIN_SENHA, SEED_ADMIN_NOME

const bcrypt = require('bcryptjs');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

async function main() {
    const email = process.env.SEED_ADMIN_EMAIL || 'tisalvador';
    // Nome de usuário pra login (ver auth.controller.js — aceita
    // usuario OU email). Default separado do email porque o email
    // "tisalvador" acima já é, na prática, usado como nome de usuário
    // histórico — manter os dois evita quebrar quem já loga assim.
    const usuario = process.env.SEED_ADMIN_USUARIO || 'tisalvador';
    const senha = process.env.SEED_ADMIN_SENHA || 'tisalvador@26';
    const nome = process.env.SEED_ADMIN_NOME || 'Administrador';

    const existente = await prisma.usuario.findFirst({ where: { OR: [{ email }, { usuario }] } });
    if (existente) {
        console.log(`Usuário admin já existe (${email}), nada a fazer.`);
        return;
    }

    const senhaHash = await bcrypt.hash(senha, 10);

    // Usuario.terminal é obrigatório (ver schema.prisma) mas, pra um
    // admin (TI, visão global), é só um dado informativo de onde a
    // pessoa trabalha fisicamente — não limita nada do que ele acessa.
    // "sao_joaquim" como default só porque o enum Terminal exige um
    // valor; pode ser trocado depois pela tela de usuários.
    const terminal = process.env.SEED_ADMIN_TERMINAL || 'sao_joaquim';

    await prisma.usuario.create({
        data: { nome, usuario, email, senhaHash, papel: 'admin', terminal },
    });

    console.log(`Admin criado: usuário "${usuario}" (email: ${email}) / senha: ${senha}`);
    console.log('IMPORTANTE: troque essa senha assim que fizer o primeiro login.');
}

main()
    .catch((e) => {
        console.error(e);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
